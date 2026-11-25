import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkForUpdate, shouldSkipStartupUpdateCheck } from './check-update.js';
import { detectInstallSource, joinNodeModulesCli } from './detect-install.js';

describe('detectInstallSource', () => {
  it('detects npm global layout', () => {
    const p = joinNodeModulesCli('/usr/local', 'lib');
    const d = detectInstallSource({ entryUrlOrPath: p });
    expect(d.method).toBe('npm');
    expect(d.canAutoUpgrade).toBe(true);
  });

  it('marks harness apps as unknown', () => {
    const d = detectInstallSource({
      entryUrlOrPath: join('/repo', 'harness', 'apps', 'ciro-cli', 'dist', 'cli.js'),
    });
    expect(d.method).toBe('unknown');
    expect(d.canAutoUpgrade).toBe(false);
  });
});

describe('checkForUpdate', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('uses cache when fresh', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ciro-upd-'));
    dirs.push(dir);
    const statePath = join(dir, 'update-state.json');
    const first = await checkForUpdate({
      currentVersion: '0.2.0',
      statePath,
      fetchLatest: async () => '0.2.1',
      entryUrlOrPath: joinNodeModulesCli(dir),
      now: 1_000_000,
    });
    expect(first.updateAvailable).toBe(true);
    expect(first.fromCache).toBe(false);

    const second = await checkForUpdate({
      currentVersion: '0.2.0',
      statePath,
      fetchLatest: async () => {
        throw new Error('should not fetch');
      },
      entryUrlOrPath: joinNodeModulesCli(dir),
      now: 1_000_000 + 60_000,
    });
    expect(second.fromCache).toBe(true);
    expect(second.latestVersion).toBe('0.2.1');
  });

  it('force refreshes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ciro-upd-'));
    dirs.push(dir);
    const statePath = join(dir, 'update-state.json');
    await checkForUpdate({
      currentVersion: '0.2.0',
      statePath,
      fetchLatest: async () => '0.2.1',
      now: 1_000_000,
    });
    const next = await checkForUpdate({
      currentVersion: '0.2.0',
      statePath,
      force: true,
      fetchLatest: async () => '0.3.0',
      now: 1_000_100,
    });
    expect(next.latestVersion).toBe('0.3.0');
    expect(next.fromCache).toBe(false);
  });

  it('rejects unsafe registry version strings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ciro-upd-'));
    dirs.push(dir);
    const result = await checkForUpdate({
      currentVersion: '0.2.0',
      statePath: join(dir, 'update-state.json'),
      force: true,
      fetchLatest: async () => '0.3.0&whoami',
      now: 1_000_000,
    });
    expect(result.latestVersion).toBeNull();
    expect(result.updateAvailable).toBe(false);
    expect(result.error).toBeTruthy();
  });
});

describe('shouldSkipStartupUpdateCheck', () => {
  it('reads CIRO_NO_AUTO_UPDATE', () => {
    expect(shouldSkipStartupUpdateCheck({ CIRO_NO_AUTO_UPDATE: '1' })).toBe(true);
    expect(shouldSkipStartupUpdateCheck({})).toBe(false);
  });
});
