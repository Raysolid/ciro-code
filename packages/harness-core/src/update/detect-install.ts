import { existsSync, realpathSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export type InstallMethod = 'npm' | 'pnpm' | 'yarn' | 'bun' | 'unknown';

export interface InstallDetection {
  method: InstallMethod;
  /** 可执行升级时的包管理器命令前缀说明 */
  canAutoUpgrade: boolean;
  detail: string;
}

function pathIncludes(hay: string, needle: string): boolean {
  const h = normalize(hay).toLowerCase().split(/[/\\]/);
  const n = needle.toLowerCase();
  return h.some((p) => p === n || p.includes(n));
}

/**
 * 根据 CLI 入口路径推断全局安装源。
 * 开发树 / link / 未知 → unknown（只打印手动命令）。
 */
export function detectInstallSource(opts?: {
  /** 一般为 apps/ciro-cli 的 import.meta.url 或 argv[1] */
  entryUrlOrPath?: string;
  env?: NodeJS.ProcessEnv;
}): InstallDetection {
  const env = opts?.env ?? process.env;
  let entry = opts?.entryUrlOrPath ?? process.argv[1] ?? '';
  if (entry.startsWith('file:')) {
    try {
      entry = fileURLToPath(entry);
    } catch {
      // keep
    }
  }
  let resolved = entry;
  try {
    if (entry && existsSync(entry)) resolved = realpathSync(entry);
  } catch {
    // keep entry
  }

  const lower = resolved.toLowerCase();

  // monorepo / workspace 开发
  if (
    pathIncludes(resolved, 'harness') &&
    (pathIncludes(resolved, 'apps') || pathIncludes(resolved, 'packages'))
  ) {
    return {
      method: 'unknown',
      canAutoUpgrade: false,
      detail: `dev tree: ${resolved}`,
    };
  }
  if (lower.includes(`${sep}.pnpm${sep}`) && lower.includes('ciro-code+cli')) {
    // pnpm 全局 store 布局仍算 pnpm
  }

  if (env.npm_config_user_agent?.includes('pnpm') || pathIncludes(resolved, 'pnpm')) {
    if (lower.includes('global') || lower.includes('pnpm-global') || env.PNPM_HOME) {
      return { method: 'pnpm', canAutoUpgrade: true, detail: resolved };
    }
  }
  if (pathIncludes(resolved, 'yarn') || env.npm_config_user_agent?.includes('yarn')) {
    return { method: 'yarn', canAutoUpgrade: true, detail: resolved };
  }
  if (pathIncludes(resolved, 'bun') || env.npm_config_user_agent?.includes('bun')) {
    return { method: 'bun', canAutoUpgrade: true, detail: resolved };
  }

  // npm 全局典型路径：…/node_modules/@ciro-code/cli/…
  if (lower.includes(`${sep}node_modules${sep}@ciro-code${sep}cli`)) {
    if (pathIncludes(resolved, 'pnpm')) {
      return { method: 'pnpm', canAutoUpgrade: true, detail: resolved };
    }
    return { method: 'npm', canAutoUpgrade: true, detail: resolved };
  }

  // Windows npm：…\npm\node_modules\@ciro-code\cli\
  if (lower.includes('node_modules') && lower.includes('@ciro-code') && lower.includes('cli')) {
    return { method: 'npm', canAutoUpgrade: true, detail: resolved };
  }

  return {
    method: 'unknown',
    canAutoUpgrade: false,
    detail: resolved || '(no entry path)',
  };
}

export const CLI_PACKAGE_NAME = '@ciro-code/cli';

export function upgradeCommandFor(
  method: InstallMethod,
  version: string,
  packageName = CLI_PACKAGE_NAME,
): string | null {
  const spec = `${packageName}@${version}`;
  switch (method) {
    case 'npm':
      return `npm install -g ${spec}`;
    case 'pnpm':
      return `pnpm add -g ${spec}`;
    case 'yarn':
      return `yarn global add ${spec}`;
    case 'bun':
      return `bun add -g ${spec}`;
    default:
      return null;
  }
}

export function manualUpgradeHints(packageName = CLI_PACKAGE_NAME): string[] {
  return [
    `npm install -g ${packageName}@latest`,
    `pnpm add -g ${packageName}@latest`,
    `yarn global add ${packageName}@latest`,
  ];
}

/** 测试辅助：从 node_modules 相对片段构造假路径 */
export function joinNodeModulesCli(...parts: string[]): string {
  return join(...parts, 'node_modules', '@ciro-code', 'cli', 'dist', 'cli.js');
}
