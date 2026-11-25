import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { CLI_PACKAGE_NAME, detectInstallSource, type InstallMethod } from './detect-install.js';
import { isNewerVersion, sanitizeNpmVersion } from './semver.js';
import {
  isUpdateCacheFresh,
  readUpdateState,
  writeUpdateState,
  type UpdateState,
} from './update-state.js';

const execFileAsync = promisify(execFile);

/** TUI 映射 `update.fetchFailed` */
export const UPDATE_FETCH_FAILED = 'Failed to fetch latest version from npm registry';

function npmBin(): string {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

export interface CheckUpdateOptions {
  currentVersion: string;
  channel?: string;
  packageName?: string;
  force?: boolean;
  /** 跳过网络；测试注入 */
  fetchLatest?: (packageName: string, channel: string) => Promise<string | null>;
  entryUrlOrPath?: string;
  env?: NodeJS.ProcessEnv;
  statePath?: string;
  now?: number;
}

export interface CheckUpdateResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  fromCache: boolean;
  channel: string;
  installMethod: InstallMethod;
  canAutoUpgrade: boolean;
  state: UpdateState;
  error?: string;
}

async function npmViewVersion(packageName: string, channel: string): Promise<string | null> {
  try {
    // Windows：npm.cmd + shell:false（禁止 shell:true 拼接版本造成注入）
    const { stdout } = await execFileAsync(
      npmBin(),
      ['view', `${packageName}@${channel}`, 'version'],
      {
        timeout: 20_000,
        windowsHide: true,
        shell: false,
        env: process.env,
      },
    );
    const v = stdout.trim().split(/\r?\n/).filter(Boolean).pop();
    return sanitizeNpmVersion(v ?? null);
  } catch {
    return null;
  }
}

export function shouldSkipStartupUpdateCheck(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = env.CIRO_NO_AUTO_UPDATE?.trim();
  return v === '1' || v?.toLowerCase() === 'true';
}

/**
 * 查 npm registry（或缓存）。不安装。
 */
export async function checkForUpdate(opts: CheckUpdateOptions): Promise<CheckUpdateResult> {
  const channel = opts.channel ?? 'latest';
  const packageName = opts.packageName ?? CLI_PACKAGE_NAME;
  const now = opts.now ?? Date.now();
  const detection = detectInstallSource({
    entryUrlOrPath: opts.entryUrlOrPath,
    env: opts.env,
  });

  let state = opts.statePath ? readUpdateState(opts.statePath) : readUpdateState();
  const cachedLatest = sanitizeNpmVersion(state.latestVersion);
  const fresh = !opts.force && isUpdateCacheFresh(state, now);

  if (fresh && cachedLatest) {
    return {
      currentVersion: opts.currentVersion,
      latestVersion: cachedLatest,
      updateAvailable: isNewerVersion(cachedLatest, opts.currentVersion),
      fromCache: true,
      channel: state.channel || channel,
      installMethod: detection.method,
      canAutoUpgrade: detection.canAutoUpgrade,
      state,
    };
  }

  const fetchLatest = opts.fetchLatest ?? npmViewVersion;
  const latest = sanitizeNpmVersion(await fetchLatest(packageName, channel));
  if (!latest) {
    return {
      currentVersion: opts.currentVersion,
      latestVersion: cachedLatest,
      updateAvailable: cachedLatest
        ? isNewerVersion(cachedLatest, opts.currentVersion)
        : false,
      fromCache: false,
      channel,
      installMethod: detection.method,
      canAutoUpgrade: detection.canAutoUpgrade,
      state,
      error: UPDATE_FETCH_FAILED,
    };
  }

  state = writeUpdateState(
    {
      lastCheckedAt: now,
      latestVersion: latest,
      channel,
      installMethod: detection.method,
    },
    opts.statePath,
  );

  return {
    currentVersion: opts.currentVersion,
    latestVersion: latest,
    updateAvailable: isNewerVersion(latest, opts.currentVersion),
    fromCache: false,
    channel,
    installMethod: detection.method,
    canAutoUpgrade: detection.canAutoUpgrade,
    state,
  };
}

/** 英文 tip（CLI/web 控制台）；TUI 用 `update.available` */
export function formatUpdateTip(result: CheckUpdateResult): string | null {
  if (!result.updateAvailable || !result.latestVersion) return null;
  return `Update available: v${result.currentVersion} → v${result.latestVersion}. Run: ciro update`;
}

export function markUpdateNotified(
  version: string,
  statePath?: string,
): UpdateState {
  return writeUpdateState({ notifiedVersion: version }, statePath);
}
