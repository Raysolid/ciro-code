import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  HARNESS_VERSION,
  type PackListItem,
  type PackManifest,
  type PacksListResponse,
} from '@ciro-code/harness-shared';
import {
  packsDir,
  packsModulesDir,
  packsTrustedPath,
} from '../paths/product-paths.js';
import { PackContributionRegistry } from './contribution-registry.js';

const OFFICIAL_PACK_RE = /^@ciro-code\/ext-[a-z][a-z0-9-]*$/;
/** 社区 Pack：@scope/name（建议 ext-*） */
const COMMUNITY_PACK_RE = /^@[a-z0-9][a-z0-9-]*\/[a-z][a-z0-9-]*$/;
/** npm dist-tag 或 semver；禁止 shell 元字符 */
const PACK_VERSION_RE = /^[a-zA-Z0-9][a-zA-Z0-9._+-]*$/;

export function isOfficialPackId(id: string): boolean {
  return OFFICIAL_PACK_RE.test(id);
}

export function isValidPackId(id: string): boolean {
  return OFFICIAL_PACK_RE.test(id) || COMMUNITY_PACK_RE.test(id);
}

export function assertOfficialPackId(id: string): void {
  if (!isOfficialPackId(id)) {
    throw new Error(
      `Only official packs matching @ciro-code/ext-* are allowed (got: ${id})`,
    );
  }
}

export function assertValidPackId(id: string): void {
  if (!isValidPackId(id)) {
    throw new Error(
      `Invalid pack id (expected @scope/name, got: ${id})`,
    );
  }
}

export function assertPackVersion(version: string): void {
  if (!version || !PACK_VERSION_RE.test(version)) {
    throw new Error(`Invalid pack version: ${version}`);
  }
}

/** `@ciro-code/ext-git` or `@ciro-code/ext-git@0.1.1` → id + version/tag */
export function parsePackSpec(spec: string): { id: string; version: string } {
  if (!spec.startsWith('@')) return { id: spec, version: 'latest' };
  const body = spec.slice(1);
  const at = body.lastIndexOf('@');
  if (at <= 0) return { id: spec, version: 'latest' };
  return { id: `@${body.slice(0, at)}`, version: body.slice(at + 1) };
}

type EnabledFile = { enabled: string[] };
type TrustedFile = { trustedIds: string[] };

function readEnabled(path: string): Set<string> {
  if (!existsSync(path)) return new Set();
  try {
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as EnabledFile;
    return new Set(Array.isArray(raw.enabled) ? raw.enabled.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeEnabled(path: string, enabled: Set<string>): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify({ enabled: [...enabled].sort() }, null, 2),
    'utf-8',
  );
}

function readTrusted(path: string): Set<string> {
  if (!existsSync(path)) return new Set();
  try {
    const raw = JSON.parse(readFileSync(path, 'utf-8')) as TrustedFile;
    return new Set(
      Array.isArray(raw.trustedIds)
        ? raw.trustedIds.filter((x) => typeof x === 'string' && x.length > 0)
        : [],
    );
  } catch {
    return new Set();
  }
}

function writeTrusted(path: string, trusted: Set<string>): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify({ trustedIds: [...trusted].sort() }, null, 2),
    'utf-8',
  );
}

function packModulePath(packId: string): string {
  return join(packsModulesDir(), ...packId.split('/'));
}

export function readPackManifest(installPath: string): PackManifest | null {
  const manifestPath = join(installPath, 'ciro.pack.json');
  if (!existsSync(manifestPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(manifestPath, 'utf-8')) as PackManifest;
    if (!raw?.id || !raw.version) return null;
    return raw;
  } catch {
    return null;
  }
}

function checkCompatible(manifest: PackManifest): { ok: boolean; reason?: string } {
  const range = manifest.engines?.ciro;
  if (!range) return { ok: true };
  if (range === '*' || range.startsWith('>=0')) return { ok: true };
  const currentMajor = HARNESS_VERSION.split('.')[0] ?? '0';
  if (range.includes(currentMajor)) return { ok: true };
  return {
    ok: false,
    reason: `engines.ciro=${range} incompatible with harness ${HARNESS_VERSION}`,
  };
}

export type PackStoreOptions = {
  packsRoot?: string;
  registry?: PackContributionRegistry;
  /** 启用/Trust/reload 后回调（同步可执行贡献） */
  onChange?: () => void | Promise<void>;
};

export class PackStore {
  readonly packsRoot: string;
  readonly modulesRoot: string;
  readonly enabledPath: string;
  readonly trustedPath: string;
  readonly registry: PackContributionRegistry;
  private onChange?: () => void | Promise<void>;

  constructor(opts: PackStoreOptions = {}) {
    this.packsRoot = opts.packsRoot ?? packsDir();
    this.modulesRoot = join(this.packsRoot, 'modules');
    this.enabledPath = join(this.packsRoot, 'enabled.json');
    this.trustedPath = opts.packsRoot
      ? join(opts.packsRoot, 'trusted.json')
      : packsTrustedPath();
    this.registry = opts.registry ?? new PackContributionRegistry();
    this.onChange = opts.onChange;
    this.reload();
  }

  setOnChange(fn: (() => void | Promise<void>) | undefined): void {
    this.onChange = fn;
  }

  private notifyChange(): void {
    void Promise.resolve(this.onChange?.()).catch((err) => {
      console.error('[packs] onChange failed:', err instanceof Error ? err.message : err);
    });
  }

  private installPathFor(packId: string): string {
    return join(this.modulesRoot, ...packId.split('/'));
  }

  /** 扫描 modules/@scope/name */
  listInstalledIds(): string[] {
    if (!existsSync(this.modulesRoot)) return [];
    const ids: string[] = [];
    let scopes: string[];
    try {
      scopes = readdirSync(this.modulesRoot);
    } catch {
      return [];
    }
    for (const scope of scopes) {
      if (!scope.startsWith('@')) continue;
      const scopeDir = join(this.modulesRoot, scope);
      let names: string[];
      try {
        if (!statSync(scopeDir).isDirectory()) continue;
        names = readdirSync(scopeDir);
      } catch {
        continue;
      }
      for (const name of names) {
        const id = `${scope}/${name}`;
        try {
          if (!statSync(this.installPathFor(id)).isDirectory()) continue;
        } catch {
          continue;
        }
        if (!isValidPackId(id)) continue;
        ids.push(id);
      }
    }
    return ids.sort();
  }

  isTrusted(packId: string): boolean {
    if (isOfficialPackId(packId)) return true;
    return readTrusted(this.trustedPath).has(packId);
  }

  private toListItem(
    id: string,
    installPath: string,
    manifest: PackManifest,
    enabled: Set<string>,
  ): PackListItem {
    const compat = checkCompatible(manifest);
    const trusted = this.isTrusted(id);
    const isEnabled = enabled.has(id) && compat.ok;
    return {
      id,
      displayName: manifest.displayName || id,
      version: manifest.version,
      enabled: isEnabled,
      trusted,
      official: isOfficialPackId(id),
      installPath,
      compatible: compat.ok,
      incompatibilityReason: compat.reason,
      contributions: {
        sidePanels: manifest.contributions?.sidePanels ?? [],
        extension: Boolean(manifest.contributions?.extension),
        hooks: Boolean(manifest.contributions?.hooks),
      },
    };
  }

  list(): PacksListResponse {
    const enabled = readEnabled(this.enabledPath);
    const packs: PackListItem[] = [];
    for (const id of this.listInstalledIds()) {
      const installPath = this.installPathFor(id);
      const manifest = readPackManifest(installPath);
      if (!manifest) continue;
      if (manifest.id !== id) continue;
      packs.push(this.toListItem(id, installPath, manifest, enabled));
    }
    packs.sort((a, b) => a.id.localeCompare(b.id));
    return {
      packs,
      contributions: {
        sidePanels: this.registry.listSidePanels(),
      },
    };
  }

  /** 扫描已装包并重建贡献表（仅 enabled + compatible） */
  reload(): PacksListResponse {
    this.registry.clear();
    const enabled = readEnabled(this.enabledPath);
    for (const id of this.listInstalledIds()) {
      if (!enabled.has(id)) continue;
      const manifest = readPackManifest(this.installPathFor(id));
      if (!manifest || !checkCompatible(manifest).ok) continue;
      for (const panel of manifest.contributions?.sidePanels ?? []) {
        this.registry.registerSidePanel(id, panel);
      }
    }
    return this.list();
  }

  setEnabled(packId: string, enabled: boolean): PackListItem {
    assertValidPackId(packId);
    const installPath = this.installPathFor(packId);
    if (!existsSync(installPath)) {
      throw new Error(`Pack not installed: ${packId}`);
    }
    const manifest = readPackManifest(installPath);
    if (!manifest) throw new Error(`Invalid pack manifest: ${packId}`);
    const compat = checkCompatible(manifest);
    if (enabled && !compat.ok) {
      throw new Error(compat.reason ?? 'Pack incompatible');
    }
    const needsCode =
      Boolean(manifest.contributions?.extension) ||
      Boolean(manifest.contributions?.hooks);
    if (enabled && needsCode && !this.isTrusted(packId)) {
      throw new Error(
        `Pack not trusted: ${packId}. Run: ciro pack trust ${packId}`,
      );
    }
    const set = readEnabled(this.enabledPath);
    if (enabled) set.add(packId);
    else set.delete(packId);
    writeEnabled(this.enabledPath, set);
    this.reload();
    this.notifyChange();
    const item = this.list().packs.find((p) => p.id === packId);
    if (!item) throw new Error(`Pack not found after enable toggle: ${packId}`);
    return item;
  }

  trust(packId: string): PackListItem {
    assertValidPackId(packId);
    const installPath = this.installPathFor(packId);
    if (!existsSync(installPath)) {
      throw new Error(`Pack not installed: ${packId}`);
    }
    if (!isOfficialPackId(packId)) {
      const set = readTrusted(this.trustedPath);
      set.add(packId);
      writeTrusted(this.trustedPath, set);
    }
    this.reload();
    this.notifyChange();
    const item = this.list().packs.find((p) => p.id === packId);
    if (!item) throw new Error(`Pack not found: ${packId}`);
    return item;
  }

  untrust(packId: string): PackListItem {
    assertValidPackId(packId);
    if (isOfficialPackId(packId)) {
      throw new Error('Official packs cannot be untrusted');
    }
    const set = readTrusted(this.trustedPath);
    set.delete(packId);
    writeTrusted(this.trustedPath, set);
    // 取消 Trust 时若已启用可执行贡献，一并禁用
    const enabled = readEnabled(this.enabledPath);
    if (enabled.has(packId)) {
      enabled.delete(packId);
      writeEnabled(this.enabledPath, enabled);
    }
    this.reload();
    this.notifyChange();
    const item = this.list().packs.find((p) => p.id === packId);
    if (!item) throw new Error(`Pack not found: ${packId}`);
    return item;
  }

  /**
   * 从本地目录安装 Pack（复制到 ~/.ciro/packs/modules）。
   * 要求目录内 package.json / ciro.pack.json 的 id 与 packId 一致。
   */
  addFromDirectory(packId: string, sourceDir: string): PackListItem {
    assertValidPackId(packId);
    if (!existsSync(sourceDir)) {
      throw new Error(`Source directory not found: ${sourceDir}`);
    }
    const pkgPath = join(sourceDir, 'package.json');
    const manifest = readPackManifest(sourceDir);
    if (!manifest) {
      throw new Error(`Missing or invalid ciro.pack.json in ${sourceDir}`);
    }
    if (manifest.id !== packId) {
      throw new Error(`Manifest id ${manifest.id} does not match ${packId}`);
    }
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { name?: string };
        if (pkg.name && pkg.name !== packId) {
          throw new Error(`package.json name ${pkg.name} does not match ${packId}`);
        }
      } catch (e) {
        if (e instanceof Error && e.message.includes('does not match')) throw e;
      }
    }
    const dest = this.installPathFor(packId);
    mkdirSync(dirname(dest), { recursive: true });
    if (existsSync(dest)) {
      rmSync(dest, { recursive: true, force: true });
    }
    cpSync(sourceDir, dest, { recursive: true });
    this.reload();
    this.notifyChange();
    const item = this.list().packs.find((p) => p.id === packId);
    if (!item) throw new Error(`Pack install failed: ${packId}`);
    return item;
  }

  /** 从 npm 安装（官方或已信任社区；安装本身不要求 Trust） */
  addFromNpm(packId: string, version = 'latest'): PackListItem {
    assertValidPackId(packId);
    assertPackVersion(version);
    const work = mkdtempSync(join(tmpdir(), 'ciro-pack-npm-'));
    const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    try {
      const spec = version === 'latest' ? packId : `${packId}@${version}`;
      execFileSync(npmBin, ['pack', spec, '--pack-destination', work], {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
        windowsHide: true,
      });
      const tgz = readdirSync(work).find((f) => f.endsWith('.tgz'));
      if (!tgz) throw new Error(`npm pack produced no tarball for ${spec}`);
      const extractRoot = join(work, 'extract');
      mkdirSync(extractRoot);
      execFileSync('tar', ['-xzf', join(work, tgz), '-C', extractRoot], {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
        windowsHide: true,
      });
      const pkgRoot = join(extractRoot, 'package');
      if (!existsSync(pkgRoot)) throw new Error(`Unexpected npm pack layout for ${spec}`);
      return this.addFromDirectory(packId, pkgRoot);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  /**
   * 从 git 仓库浅克隆并安装。
   * `subdir` 为仓内相对路径（默认 `.`）。
   */
  addFromGit(packId: string, gitUrl: string, subdir = '.'): PackListItem {
    assertValidPackId(packId);
    if (!/^https?:\/\//i.test(gitUrl) && !/^git@/i.test(gitUrl)) {
      throw new Error(`Invalid git URL: ${gitUrl}`);
    }
    const work = mkdtempSync(join(tmpdir(), 'ciro-pack-git-'));
    try {
      execFileSync('git', ['clone', '--depth', '1', gitUrl, work], {
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
        windowsHide: true,
      });
      const src = resolve(work, subdir);
      const rel = relative(work, src);
      if (rel.startsWith('..') || isAbsolute(rel)) {
        throw new Error(`Invalid git subdir (escapes clone root): ${subdir}`);
      }
      return this.addFromDirectory(packId, src);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  remove(packId: string): void {
    assertValidPackId(packId);
    const dest = this.installPathFor(packId);
    if (existsSync(dest)) {
      rmSync(dest, { recursive: true, force: true });
    }
    const set = readEnabled(this.enabledPath);
    set.delete(packId);
    writeEnabled(this.enabledPath, set);
    const trusted = readTrusted(this.trustedPath);
    trusted.delete(packId);
    writeTrusted(this.trustedPath, trusted);
    this.reload();
    this.notifyChange();
  }

  ensureLayout(): void {
    mkdirSync(this.modulesRoot, { recursive: true });
    if (!existsSync(this.enabledPath)) {
      writeEnabled(this.enabledPath, new Set());
    }
    if (!existsSync(this.trustedPath)) {
      writeTrusted(this.trustedPath, new Set());
    }
  }

  /** 已安装且已启用且兼容 */
  isEnabled(packId: string): boolean {
    return this.list().packs.some((p) => p.id === packId && p.enabled);
  }

  /** 已启用且 Trust、声明 extension 的 Pack 根路径列表 */
  listEnabledExtensionRoots(): Array<{
    packId: string;
    installPath: string;
    extensionPath: string;
  }> {
    const out: Array<{ packId: string; installPath: string; extensionPath: string }> = [];
    for (const p of this.list().packs) {
      if (!p.enabled || !p.trusted || !p.contributions.extension) continue;
      const extensionPath = join(p.installPath, 'extension');
      if (!existsSync(join(extensionPath, 'extension.json'))) continue;
      out.push({ packId: p.id, installPath: p.installPath, extensionPath });
    }
    return out;
  }

  listEnabledHookRoots(): Array<{ packId: string; hooksPath: string; packRoot: string }> {
    const out: Array<{ packId: string; hooksPath: string; packRoot: string }> = [];
    for (const p of this.list().packs) {
      if (!p.enabled || !p.trusted || !p.contributions.hooks) continue;
      const hooksPath = join(p.installPath, 'hooks', 'hooks.json');
      if (!existsSync(hooksPath)) continue;
      out.push({ packId: p.id, hooksPath, packRoot: p.installPath });
    }
    return out;
  }
}

export { packModulePath };
