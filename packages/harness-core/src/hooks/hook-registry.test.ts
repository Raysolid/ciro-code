import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { HookRegistry } from './hook-registry.js';

describe('HookRegistry', () => {
  it('denies matching PreToolUse static decision', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-'));
    const hooksDir = join(root, 'hooks');
    mkdirSync(hooksDir, { recursive: true });
    writeFileSync(
      join(hooksDir, 'hooks.json'),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            { matcher: '^bash$', decision: 'deny', reason: 'no bash' },
          ],
        },
      }),
    );
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath: join(hooksDir, 'hooks.json'), packRoot: root }]);
    const denied = await reg.runPreToolUse('bash', { command: 'rm -rf /' });
    expect(denied.decision).toBe('deny');
    expect(denied.reason).toMatch(/no bash/);
    const allowed = await reg.runPreToolUse('read', { path: 'a' });
    expect(allowed.decision).toBe('allow');
  });

  it('PostToolUse fail-open does not throw', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-post-'));
    const hooksDir = join(root, 'hooks');
    mkdirSync(hooksDir, { recursive: true });
    writeFileSync(
      join(hooksDir, 'hooks.json'),
      JSON.stringify({
        hooks: {
          PostToolUse: [
            {
              matcher: '.*',
              hooks: [{ type: 'command', command: 'node -e "process.exit(1)"' }],
            },
          ],
        },
      }),
    );
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath: join(hooksDir, 'hooks.json'), packRoot: root }]);
    await expect(reg.runPostToolUse('read', {}, 'ok')).resolves.toBeUndefined();
  });
});
