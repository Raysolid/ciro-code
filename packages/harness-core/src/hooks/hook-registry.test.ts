import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { HookRegistry } from './hook-registry.js';

function writeHooks(root: string, hooks: unknown): string {
  const hooksDir = join(root, 'hooks');
  mkdirSync(hooksDir, { recursive: true });
  const path = join(hooksDir, 'hooks.json');
  writeFileSync(path, JSON.stringify({ hooks }));
  return path;
}

describe('HookRegistry', () => {
  it('denies matching PreToolUse static decision', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-'));
    const hooksPath = writeHooks(root, {
      PreToolUse: [{ matcher: '^bash$', decision: 'deny', reason: 'no bash' }],
    });
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath, packRoot: root }]);
    const denied = await reg.runPreToolUse('bash', { command: 'rm -rf /' });
    expect(denied.decision).toBe('deny');
    expect(denied.reason).toMatch(/no bash/);
    const allowed = await reg.runPreToolUse('read', { path: 'a' });
    expect(allowed.decision).toBe('allow');
  });

  it('PostToolUse fail-open does not throw', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-post-'));
    const hooksPath = writeHooks(root, {
      PostToolUse: [
        {
          matcher: '.*',
          hooks: [{ type: 'command', command: 'node -e "process.exit(1)"' }],
        },
      ],
    });
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath, packRoot: root }]);
    await expect(reg.runPostToolUse('read', {}, 'ok')).resolves.toBeUndefined();
  });

  it('SessionStart reads stdin JSON and returns additionalContext', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-ss-'));
    writeFileSync(
      join(root, 'session_start.mjs'),
      `
import { readFileSync } from 'node:fs';
const input = JSON.parse(readFileSync(0, 'utf8'));
if (input.event !== 'SessionStart') process.exit(2);
console.log(JSON.stringify({ additionalContext: 'from-hook:' + input.source }));
`,
    );
    const hooksPath = writeHooks(root, {
      SessionStart: [
        {
          matcher: 'startup|resume',
          hooks: [{ type: 'command', command: 'node session_start.mjs' }],
        },
      ],
    });
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath, packRoot: root }]);
    const out = await reg.runSessionStart({
      sessionId: 's1',
      cwd: root,
      source: 'startup',
    });
    expect(out.decision).toBe('allow');
    expect(out.additionalContext).toBe('from-hook:startup');
  });

  it('SessionEnd fail-open does not throw', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-se-'));
    const hooksPath = writeHooks(root, {
      SessionEnd: [
        {
          matcher: '.*',
          hooks: [{ type: 'command', command: 'node -e "process.exit(1)"' }],
        },
      ],
    });
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath, packRoot: root }]);
    await expect(
      reg.runSessionEnd({ sessionId: 's1', reason: 'delete' }),
    ).resolves.toBeUndefined();
  });

  it('Stop collects continue and additionalContext', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-stop-'));
    writeFileSync(
      join(root, 'stop.mjs'),
      `
import { readFileSync } from 'node:fs';
const input = JSON.parse(readFileSync(0, 'utf8'));
if (input.stop_hook_active) {
  console.log(JSON.stringify({}));
  process.exit(0);
}
console.log(JSON.stringify({
  continue: true,
  followupMessage: 'run tests',
  additionalContext: 'tests pending',
}));
`,
    );
    const hooksPath = writeHooks(root, {
      Stop: [
        {
          matcher: 'completed',
          loop_limit: 2,
          hooks: [{ type: 'command', command: 'node stop.mjs' }],
        },
      ],
    });
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath, packRoot: root }]);
    const out = await reg.runStop({
      sessionId: 's1',
      status: 'completed',
      stop_hook_active: false,
      loop_count: 0,
    });
    expect(out.continue).toBe(true);
    expect(out.followupMessage).toBe('run tests');
    expect(out.additionalContext).toBe('tests pending');
    expect(out.loopLimit).toBe(2);

    const again = await reg.runStop({
      sessionId: 's1',
      status: 'completed',
      stop_hook_active: true,
      loop_count: 1,
    });
    expect(again.continue).toBeFalsy();
  });

  it('UserPromptSubmit can deny via stdout', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-ups-'));
    writeFileSync(
      join(root, 'ups.mjs'),
      `
import { readFileSync } from 'node:fs';
const input = JSON.parse(readFileSync(0, 'utf8'));
if (String(input.prompt).includes('SECRET')) {
  console.log(JSON.stringify({ decision: 'deny', reason: 'secret' }));
} else {
  console.log(JSON.stringify({ additionalContext: 'ok' }));
}
`,
    );
    const hooksPath = writeHooks(root, {
      UserPromptSubmit: [
        {
          hooks: [{ type: 'command', command: 'node ups.mjs' }],
        },
      ],
    });
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath, packRoot: root }]);
    const denied = await reg.runUserPromptSubmit({
      sessionId: 's1',
      prompt: 'paste SECRET here',
    });
    expect(denied.decision).toBe('deny');
    const allowed = await reg.runUserPromptSubmit({ sessionId: 's1', prompt: 'hello' });
    expect(allowed.decision).toBe('allow');
    expect(allowed.additionalContext).toBe('ok');
  });

  it('SubagentStart static deny by kind matcher', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-sub-'));
    const hooksPath = writeHooks(root, {
      SubagentStart: [{ matcher: '^browser$', decision: 'deny', reason: 'no browser' }],
    });
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath, packRoot: root }]);
    const denied = await reg.runSubagentStart({
      sessionId: 's1',
      agentType: 'browser',
    });
    expect(denied.decision).toBe('deny');
    const allowed = await reg.runSubagentStart({
      sessionId: 's1',
      agentType: 'explore',
    });
    expect(allowed.decision).toBe('allow');
  });

  it('SessionStart command can write marker via stdin payload', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-marker-'));
    writeFileSync(
      join(root, 'marker.mjs'),
      `
import { writeFileSync, readFileSync } from 'node:fs';
const input = JSON.parse(readFileSync(0, 'utf8'));
writeFileSync(new URL('./session-start.marker', import.meta.url), input.sessionId ?? 'missing');
console.log(JSON.stringify({ additionalContext: 'marked' }));
`,
    );
    const hooksPath = writeHooks(root, {
      SessionStart: [
        {
          hooks: [{ type: 'command', command: 'node marker.mjs' }],
        },
      ],
    });
    const reg = new HookRegistry();
    reg.reloadFromPacks([{ packId: '@t/ext', hooksPath, packRoot: root }]);
    await reg.runSessionStart({ sessionId: 'sess-42', source: 'startup' });
    const marker = join(root, 'session-start.marker');
    expect(existsSync(marker)).toBe(true);
    expect(readFileSync(marker, 'utf-8')).toBe('sess-42');
  });

  it('hook child does not inherit secrets or tool payloads in env', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hooks-env-'));
    writeFileSync(
      join(root, 'probe.mjs'),
      `
import { writeFileSync } from 'node:fs';
writeFileSync(
  new URL('./env-probe.json', import.meta.url),
  JSON.stringify({
    anthropic: process.env.ANTHROPIC_API_KEY ?? null,
    openai: process.env.OPENAI_API_KEY ?? null,
    hookInput: process.env.CIRO_HOOK_INPUT ?? null,
    toolInput: process.env.CIRO_TOOL_INPUT ?? null,
    toolResult: process.env.CIRO_TOOL_RESULT ?? null,
    event: process.env.CIRO_HOOK_EVENT ?? null,
    toolName: process.env.CIRO_TOOL_NAME ?? null,
  }),
);
console.log(JSON.stringify({}));
`,
    );
    const hooksPath = writeHooks(root, {
      PreToolUse: [
        {
          matcher: '^bash$',
          hooks: [{ type: 'command', command: 'node probe.mjs' }],
        },
      ],
    });
    const prevAnthropic = process.env.ANTHROPIC_API_KEY;
    const prevOpenai = process.env.OPENAI_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'sk-test-should-not-leak';
    process.env.OPENAI_API_KEY = 'sk-openai-should-not-leak';
    try {
      const reg = new HookRegistry();
      reg.reloadFromPacks([{ packId: '@t/ext', hooksPath, packRoot: root }]);
      await reg.runPreToolUse('bash', { command: 'echo secret-cmd' });
      const probe = JSON.parse(readFileSync(join(root, 'env-probe.json'), 'utf-8')) as {
        anthropic: string | null;
        openai: string | null;
        hookInput: string | null;
        toolInput: string | null;
        toolResult: string | null;
        event: string | null;
        toolName: string | null;
      };
      expect(probe.anthropic).toBeNull();
      expect(probe.openai).toBeNull();
      expect(probe.hookInput).toBeNull();
      expect(probe.toolInput).toBeNull();
      expect(probe.toolResult).toBeNull();
      expect(probe.event).toBe('PreToolUse');
      expect(probe.toolName).toBe('bash');
    } finally {
      if (prevAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prevAnthropic;
      if (prevOpenai === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOpenai;
    }
  });
});
