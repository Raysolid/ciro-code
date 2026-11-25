#!/usr/bin/env node
/**
 * 发布前审计：pnpm pack 产物，拦截 source map / 密钥 / 测试产物，
 * 并断言 package.json 依赖无残留 workspace:*（pnpm 应已改写为 semver）。
 *
 *   node ./scripts/audit-npm-pack.mjs
 *   node ./scripts/audit-npm-pack.mjs apps/ciro-cli
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const BLOCK = [
  { re: /\.map$/i, label: 'source map' },
  { re: /(^|\/)\.env(\.|$)/i, label: 'env file' },
  { re: /\.(pem|key)$/i, label: 'private key/cert' },
  { re: /(^|\/)(secrets?|credentials)(\.|\/|$)/i, label: 'secrets path' },
  { re: /\.tsbuildinfo$/i, label: 'tsbuildinfo' },
  { re: /\.(e2e\.)?test\.(js|d\.ts)$/i, label: 'test artifact' },
  // 允许 dist 内 *.d.ts；拦源码 .ts / .tsx（files 白名单放宽时兜底）
  { re: /\.tsx$/i, label: 'tsx source' },
  { re: /(?<!\.d)\.ts$/i, label: 'ts source' },
];

function listPublicPackages() {
  const out = [];
  for (const dir of ['apps', 'packages']) {
    const base = join(root, dir);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) {
      const pkgPath = join(base, name, 'package.json');
      if (!existsSync(pkgPath)) continue;
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      if (pkg.publishConfig?.access === 'public') out.push(join(base, name));
    }
  }
  return out;
}

function blocked(files) {
  const hits = [];
  for (const file of files) {
    for (const rule of BLOCK) {
      if (rule.re.test(file)) hits.push({ file, label: rule.label });
    }
  }
  return hits;
}

function workspaceProtocolHits(pkg) {
  const hits = [];
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    const deps = pkg[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const [name, range] of Object.entries(deps)) {
      if (typeof range === 'string' && range.startsWith('workspace:')) {
        hits.push({
          file: `package.json#${field}.${name}`,
          label: `workspace protocol (${range})`,
        });
      }
    }
  }
  return hits;
}

/** 真实 pnpm pack → 列文件 + 读改写后的 package.json */
function inspectPack(pkgDir) {
  const dest = mkdtempSync(join(tmpdir(), 'ciro-pack-audit-'));
  try {
    const r = spawnSync('pnpm', ['pack', '--pack-destination', dest], {
      cwd: pkgDir,
      encoding: 'utf8',
      shell: process.platform === 'win32',
      windowsHide: true,
    });
    const combined = `${r.stdout || ''}\n${r.stderr || ''}`;
    if (r.status !== 0) {
      throw new Error(`pnpm pack failed in ${pkgDir}:\n${combined}`);
    }
    const tgz = readdirSync(dest).find((f) => f.endsWith('.tgz'));
    if (!tgz) throw new Error(`pnpm pack produced no tarball in ${pkgDir}`);
    const tgzPath = join(dest, tgz);

    const listed = spawnSync('tar', ['-tzf', tgzPath], {
      encoding: 'utf8',
      shell: false,
      windowsHide: true,
    });
    if (listed.status !== 0) {
      throw new Error(`tar -tzf failed: ${listed.stderr || listed.stdout}`);
    }
    const files = listed.stdout
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^package\//, ''))
      .filter(Boolean);

    const extract = spawnSync('tar', ['-xzf', tgzPath, '-C', dest, 'package/package.json'], {
      encoding: 'utf8',
      shell: false,
      windowsHide: true,
    });
    if (extract.status !== 0) {
      throw new Error(`tar extract package.json failed: ${extract.stderr || extract.stdout}`);
    }
    const packedPkg = JSON.parse(readFileSync(join(dest, 'package', 'package.json'), 'utf8'));
    return { files, packedPkg };
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

const args = process.argv.slice(2);
const targets = args.length ? args.map((p) => resolve(p)) : listPublicPackages();

let failed = false;
for (const pkgDir of targets) {
  const rel = relative(root, pkgDir) || '.';
  try {
    const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
    const { files, packedPkg } = inspectPack(pkgDir);
    const hits = [...blocked(files), ...workspaceProtocolHits(packedPkg)];
    if (hits.length) {
      failed = true;
      console.error(`❌ ${pkg.name} (${rel}): ${hits.length} blocked issue(s)`);
      for (const h of hits) console.error(`   - [${h.label}] ${h.file}`);
    } else {
      console.log(`✅ ${pkg.name} (${rel}): ${files.length} files, audit passed`);
    }
  } catch (e) {
    failed = true;
    console.error(`❌ ${rel}: ${e instanceof Error ? e.message : e}`);
  }
}

if (failed) process.exit(1);
