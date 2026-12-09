import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validatePackDirectory } from './pack-validate.js';

describe('validatePackDirectory', () => {
  it('accepts smoke layout with extension + hooks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pack-val-'));
    writeFileSync(
      join(dir, 'ciro.pack.json'),
      JSON.stringify({
        id: '@ciro-code/ext-smoke',
        displayName: 'Smoke',
        version: '0.2.0',
        contributions: { extension: true, hooks: true },
      }),
    );
    mkdirSync(join(dir, 'extension'), { recursive: true });
    writeFileSync(
      join(dir, 'extension', 'extension.json'),
      JSON.stringify({ id: 'smoke', name: 'Smoke', version: '0.2.0', main: 'main.mjs' }),
    );
    writeFileSync(join(dir, 'extension', 'main.mjs'), 'export function activate() {}\n');
    mkdirSync(join(dir, 'hooks'), { recursive: true });
    writeFileSync(
      join(dir, 'hooks', 'hooks.json'),
      JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'bash', decision: 'deny' }] } }),
    );
    const result = validatePackDirectory(dir);
    expect(result.ok).toBe(true);
    expect(result.packId).toBe('@ciro-code/ext-smoke');
  });

  it('accepts SessionStart-only hooks contribution', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pack-val-hooks-'));
    writeFileSync(
      join(dir, 'ciro.pack.json'),
      JSON.stringify({
        id: '@ciro-code/ext-hooks-only',
        displayName: 'Hooks',
        version: '0.1.0',
        contributions: { hooks: true },
      }),
    );
    mkdirSync(join(dir, 'hooks'), { recursive: true });
    writeFileSync(
      join(dir, 'hooks', 'hooks.json'),
      JSON.stringify({
        hooks: {
          SessionStart: [
            { matcher: 'startup', hooks: [{ type: 'command', command: 'node -e "1"' }] },
          ],
        },
      }),
    );
    const result = validatePackDirectory(dir);
    expect(result.ok).toBe(true);
  });

  it('errors when extension contribution lacks main', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pack-val-bad-'));
    writeFileSync(
      join(dir, 'ciro.pack.json'),
      JSON.stringify({
        id: '@ciro-code/ext-x',
        displayName: 'X',
        version: '0.1.0',
        contributions: { extension: true },
      }),
    );
    mkdirSync(join(dir, 'extension'), { recursive: true });
    writeFileSync(
      join(dir, 'extension', 'extension.json'),
      JSON.stringify({ id: 'x', name: 'X', version: '0.1.0' }),
    );
    const result = validatePackDirectory(dir);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => /missing main/i.test(i.message))).toBe(true);
  });
});
