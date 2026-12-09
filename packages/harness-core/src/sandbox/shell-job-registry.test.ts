import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { ShellJobRegistry } from './shell-job-registry.js';

function fakeFactory() {
  const children = new Map<number, EventEmitter & { stdout: EventEmitter; stderr: EventEmitter }>();
  let n = 1;
  const spawnImpl = () => {
    const pid = n++;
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
    child.pid = pid;
    child.kill = () => {
      queueMicrotask(() => child.emit('close', null));
      return true;
    };
    children.set(pid, child);
    return child as unknown as ChildProcess;
  };
  const killTree = (pid: number) => {
    children.get(pid)?.kill();
  };
  return { spawnImpl, killTree, children };
}

describe('ShellJobRegistry', () => {
  it('returns completed output when the process exits inside the block', async () => {
    const fake = fakeFactory();
    const reg = new ShellJobRegistry({ backgroundMaxMs: 5_000, ...fake });
    const started = reg.start({
      sessionId: 's1',
      cwd: process.cwd(),
      command: 'echo hi',
    });
    const child = fake.children.get(1)!;
    setTimeout(() => {
      child.stdout.emit('data', Buffer.from('hi\n'));
      child.emit('close', 0);
    }, 20);
    const result = await reg.awaitJob(started.shellId, {
      sessionId: 's1',
      blockUntilMs: 1000,
    });
    expect(result.status).toBe('completed');
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('hi');
    expect(result.timedOutWait).toBe(false);
  });

  it('keeps the process running when the block window elapses', async () => {
    const fake = fakeFactory();
    const reg = new ShellJobRegistry({ backgroundMaxMs: 5_000, ...fake });
    const started = reg.start({
      sessionId: 's1',
      cwd: process.cwd(),
      command: 'sleep 5',
    });
    const result = await reg.awaitJob(started.shellId, {
      sessionId: 's1',
      blockUntilMs: 40,
    });
    expect(result.status).toBe('running');
    expect(result.timedOutWait).toBe(true);
    expect(fake.children.get(1)!.listenerCount('close')).toBeGreaterThan(0);
    reg.abort(started.shellId);
  });

  it('kills on the background deadline and reports the reason', async () => {
    const fake = fakeFactory();
    const settled: string[] = [];
    const reg = new ShellJobRegistry({ backgroundMaxMs: 30, ...fake });
    reg.setOnSettled((job) => settled.push(job.reason ?? ''));
    const started = reg.start({
      sessionId: 's1',
      cwd: process.cwd(),
      command: 'sleep 9',
    });
    const result = await reg.awaitJob(started.shellId, {
      sessionId: 's1',
      blockUntilMs: 1000,
    });
    expect(result.status).toBe('stopped');
    expect(result.reason).toBe('background_deadline');
    expect(result.skipInject).toBeFalsy();
    expect(settled).toEqual(['background_deadline']);
  });

  it('session abort skips model inject', async () => {
    const fake = fakeFactory();
    const reg = new ShellJobRegistry({ backgroundMaxMs: 5_000, ...fake });
    const seen: boolean[] = [];
    reg.setOnSettled((job) => seen.push(Boolean(job.skipInject)));
    const started = reg.start({
      sessionId: 's1',
      cwd: process.cwd(),
      command: 'sleep 9',
    });
    reg.abortAllForSession('s1');
    await reg.awaitJob(started.shellId, { sessionId: 's1', blockUntilMs: 1000 });
    expect(seen).toEqual([true]);
  });

  it('truncates oversized output and stops the process', async () => {
    const fake = fakeFactory();
    const reg = new ShellJobRegistry({ backgroundMaxMs: 5_000, ...fake });
    const started = reg.start({
      sessionId: 's1',
      cwd: process.cwd(),
      command: 'yes',
    });
    const child = fake.children.get(1)!;
    child.stdout.emit('data', Buffer.alloc(100_001, 0x61));
    const result = await reg.awaitJob(started.shellId, {
      sessionId: 's1',
      blockUntilMs: 1000,
    });
    expect(result.truncated).toBe(true);
    expect(result.reason).toBe('output_limit');
    expect(result.stdout.length).toBeLessThanOrEqual(100_000);
  });

  it('resolves when the output matches a pattern', async () => {
    const fake = fakeFactory();
    const reg = new ShellJobRegistry({ backgroundMaxMs: 5_000, ...fake });
    const started = reg.start({
      sessionId: 's1',
      cwd: process.cwd(),
      command: 'serve',
    });
    const child = fake.children.get(1)!;
    setTimeout(() => child.stdout.emit('data', Buffer.from('ready\n')), 15);
    const result = await reg.awaitJob(started.shellId, {
      sessionId: 's1',
      blockUntilMs: 1000,
      pattern: 'ready',
    });
    expect(result.status).toBe('running');
    expect(result.timedOutWait).toBe(false);
    expect(result.stdout).toContain('ready');
    reg.abort(started.shellId);
  });
});
