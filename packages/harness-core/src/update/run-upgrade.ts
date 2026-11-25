import { spawn } from 'node:child_process';
import {
  CLI_PACKAGE_NAME,
  detectInstallSource,
  manualUpgradeHints,
  upgradeCommandFor,
  type InstallMethod,
} from './detect-install.js';
import { checkForUpdate, type CheckUpdateResult } from './check-update.js';
import { sanitizeNpmVersion } from './semver.js';

export interface RunUpgradeOptions {
  currentVersion: string;
  channel?: string;
  yes?: boolean;
  packageName?: string;
  entryUrlOrPath?: string;
  env?: NodeJS.ProcessEnv;
  statePath?: string;
  /** 测试：跳过真实 spawn */
  runCommand?: (command: string, args: string[]) => Promise<{ code: number; stderr: string }>;
  fetchLatest?: (packageName: string, channel: string) => Promise<string | null>;
  /** 非 -y 时询问；返回 false 则取消 */
  confirm?: (message: string) => Promise<boolean>;
  log?: (line: string) => void;
}

export interface RunUpgradeResult {
  check: CheckUpdateResult;
  upgraded: boolean;
  skipped: boolean;
  command: string | null;
  message: string;
}

const WIN_PM_CMDS = new Set(['npm', 'pnpm', 'yarn', 'bun']);

/** Windows 包管理器多为 .cmd；始终 shell:false，避免版本字符串注入 */
function resolvePmBin(command: string): string {
  if (process.platform === 'win32' && WIN_PM_CMDS.has(command)) {
    return `${command}.cmd`;
  }
  return command;
}

function splitUpgradeCommand(method: InstallMethod, version: string, packageName: string): {
  command: string;
  args: string[];
  display: string;
} | null {
  if (!sanitizeNpmVersion(version)) return null;
  const display = upgradeCommandFor(method, version, packageName);
  if (!display) return null;
  const parts = display.split(/\s+/);
  return { command: parts[0]!, args: parts.slice(1), display };
}

async function defaultRunCommand(
  command: string,
  args: string[],
): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(resolvePmBin(command), args, {
      stdio: ['ignore', 'inherit', 'pipe'],
      shell: false,
      windowsHide: true,
      env: process.env,
    });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr += String(chunk);
      process.stderr.write(chunk);
    });
    child.on('error', (err) => {
      resolve({ code: 1, stderr: err.message });
    });
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stderr });
    });
  });
}

export async function runUpgrade(opts: RunUpgradeOptions): Promise<RunUpgradeResult> {
  const log = opts.log ?? ((line: string) => console.log(line));
  const packageName = opts.packageName ?? CLI_PACKAGE_NAME;
  const channel = opts.channel ?? 'latest';

  const check = await checkForUpdate({
    currentVersion: opts.currentVersion,
    channel,
    packageName,
    force: true,
    entryUrlOrPath: opts.entryUrlOrPath,
    env: opts.env,
    statePath: opts.statePath,
    fetchLatest: opts.fetchLatest,
  });

  if (check.error && !check.latestVersion) {
    return {
      check,
      upgraded: false,
      skipped: true,
      command: null,
      message: check.error,
    };
  }

  if (!check.updateAvailable || !check.latestVersion) {
    return {
      check,
      upgraded: false,
      skipped: true,
      command: null,
      message: `Already up to date (${check.currentVersion})`,
    };
  }

  const detection = detectInstallSource({
    entryUrlOrPath: opts.entryUrlOrPath,
    env: opts.env,
  });
  const parsed = splitUpgradeCommand(detection.method, check.latestVersion, packageName);

  if (!detection.canAutoUpgrade || !parsed) {
    const hints = manualUpgradeHints(packageName);
    log(`Update available: ${check.currentVersion} → ${check.latestVersion}`);
    log('Cannot auto-upgrade this install. Run one of:');
    for (const h of hints) log(`  ${h}`);
    return {
      check,
      upgraded: false,
      skipped: true,
      command: null,
      message: 'Manual upgrade required',
    };
  }

  log(`Update available: ${check.currentVersion} → ${check.latestVersion}`);
  log(`Install method: ${detection.method}`);
  log(`Will run: ${parsed.display}`);

  if (!opts.yes) {
    if (!opts.confirm) {
      log(`Re-run with -y to install: ${parsed.display}`);
      return {
        check,
        upgraded: false,
        skipped: true,
        command: parsed.display,
        message: 'Confirmation required (pass -y)',
      };
    }
    const ok = await opts.confirm('Install update now?');
    if (!ok) {
      return {
        check,
        upgraded: false,
        skipped: true,
        command: parsed.display,
        message: 'Cancelled',
      };
    }
  }

  const run = opts.runCommand ?? defaultRunCommand;
  const { code, stderr } = await run(parsed.command, parsed.args);
  if (code !== 0) {
    return {
      check,
      upgraded: false,
      skipped: false,
      command: parsed.display,
      message: `Upgrade failed (exit ${code})${stderr ? `: ${stderr.trim()}` : ''}`,
    };
  }

  return {
    check,
    upgraded: true,
    skipped: false,
    command: parsed.display,
    message: `Successfully updated to ${check.latestVersion}`,
  };
}
