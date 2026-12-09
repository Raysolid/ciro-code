import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyShellConfigOverride,
  clearResolvedShellCache,
  ShellJobRegistry,
} from '@ciro-code/harness-core';
import { createAwaitShellTool, createSandboxedBashTool } from './bash-tool.js';

describe('createSandboxedBashTool description hot update', () => {
  const prevEnv = process.env.CIRO_SHELL_PATH;

  afterEach(() => {
    if (prevEnv === undefined) delete process.env.CIRO_SHELL_PATH;
    else process.env.CIRO_SHELL_PATH = prevEnv;
    applyShellConfigOverride(undefined);
    clearResolvedShellCache();
  });

  it('exposes description as a live getter', () => {
    const tool = createSandboxedBashTool('/tmp/ws');
    const desc = Object.getOwnPropertyDescriptor(tool, 'description');
    expect(desc?.get).toBeTypeOf('function');
    expect(tool.description).toMatch(/Current shell:/);
  });

  it('recomputes hint after CIRO_SHELL_PATH change + cache clear', () => {
    delete process.env.CIRO_SHELL_PATH;
    applyShellConfigOverride(undefined);
    clearResolvedShellCache();
    const tool = createSandboxedBashTool('/tmp/ws');
    const beforePath = /at `([^`]+)`/.exec(tool.description)?.[1];

    // Prefer a different fixed shell that exists on this OS
    const alt =
      process.platform === 'win32'
        ? process.env.SystemRoot
          ? `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
          : 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
        : '/bin/sh';

    process.env.CIRO_SHELL_PATH = alt;
    clearResolvedShellCache();
    const after = tool.description;
    expect(after).toMatch(/Current shell:/);
    if (beforePath && beforePath !== alt) {
      expect(after).toContain(alt);
      expect(after).not.toContain(`at \`${beforePath}\``);
    }
  });
});

describe('bash background block', () => {
  function registry() {
    const spawnImpl = () => {
      const stdout = new EventEmitter();
      const stderr = new EventEmitter();
      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter;
        stderr: EventEmitter;
        pid: number;
        kill: () => boolean;
      };
      child.stdout = stdout;
      child.stderr = stderr;
      child.pid = 41;
      child.kill = () => {
        queueMicrotask(() => child.emit('close', null));
        return true;
      };
      return child as unknown as ChildProcess;
    };
    return new ShellJobRegistry({
      backgroundMaxMs: 60_000,
      spawnImpl,
      killTree: () => undefined,
    });
  }

  it('maps timeoutMs to block_until_ms and returns running without killing', async () => {
    const jobs = registry();
    const noted: string[] = [];
    const tool = createSandboxedBashTool('/tmp/ws', undefined, {
      sessionId: 's1',
      jobs,
      onBackground: ({ shellId }) => noted.push(shellId),
    });
    const result = await tool.execute('call-1', { command: 'sleep 5', timeoutMs: 0 });
    expect(result.details).toMatchObject({ background: true, error: false });
    expect(noted).toHaveLength(1);
    const shellId = (result.details as { shellId: string }).shellId;
    expect(jobs.get(shellId)?.status).toBe('running');
    jobs.abortAllForSession('s1');
  });

  it('AwaitShell with block 0 snapshots a running job', async () => {
    const jobs = registry();
    const bash = createSandboxedBashTool('/tmp/ws', undefined, {
      sessionId: 's1',
      jobs,
    });
    const started = await bash.execute('call-1', { command: 'sleep 5', block_until_ms: 0 });
    const shellId = (started.details as { shellId: string }).shellId;
    const awaited = await createAwaitShellTool('s1', jobs).execute('call-2', {
      shell_id: shellId,
      block_until_ms: 0,
    });
    expect(awaited.details).toMatchObject({ background: true, shellId });
    jobs.abortAllForSession('s1');
  });
});
