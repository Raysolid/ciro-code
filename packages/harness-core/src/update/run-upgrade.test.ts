import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { joinNodeModulesCli } from './detect-install.js';
import { runUpgrade } from './run-upgrade.js';

describe('runUpgrade', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('prints manual hints for unknown install', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ciro-upg-'));
    dirs.push(dir);
    const lines: string[] = [];
    const result = await runUpgrade({
      currentVersion: '0.2.0',
      yes: true,
      statePath: join(dir, 'update-state.json'),
      entryUrlOrPath: join(dir, 'harness', 'apps', 'ciro-cli', 'dist', 'cli.js'),
      fetchLatest: async () => '0.2.1',
      runCommand: async () => {
        throw new Error('should not run');
      },
      log: (l) => lines.push(l),
    });
    expect(result.upgraded).toBe(false);
    expect(result.message).toMatch(/Manual/i);
    expect(lines.some((l) => l.includes('npm install'))).toBe(true);
  });

  it('runs install for npm global', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ciro-upg-'));
    dirs.push(dir);
    let ran: string[] | null = null;
    const result = await runUpgrade({
      currentVersion: '0.2.0',
      yes: true,
      statePath: join(dir, 'update-state.json'),
      entryUrlOrPath: joinNodeModulesCli(dir, 'lib'),
      fetchLatest: async () => '0.2.1',
      runCommand: async (cmd, args) => {
        ran = [cmd, ...args];
        return { code: 0, stderr: '' };
      },
      log: () => undefined,
    });
    expect(result.upgraded).toBe(true);
    expect(ran?.[0]).toBe('npm');
    expect(ran?.join(' ')).toContain('@ciro-code/cli@0.2.1');
  });

  it('rejects poisoned latest version (no spawn)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ciro-upg-'));
    dirs.push(dir);
    let ran = false;
    const result = await runUpgrade({
      currentVersion: '0.2.0',
      yes: true,
      statePath: join(dir, 'update-state.json'),
      entryUrlOrPath: joinNodeModulesCli(dir, 'lib'),
      fetchLatest: async () => '0.2.1&calc',
      runCommand: async () => {
        ran = true;
        return { code: 0, stderr: '' };
      },
      log: () => undefined,
    });
    expect(ran).toBe(false);
    expect(result.upgraded).toBe(false);
    expect(result.check.error).toBeTruthy();
  });
});
