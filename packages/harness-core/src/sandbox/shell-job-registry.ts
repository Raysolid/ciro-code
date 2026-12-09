import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { SandboxError } from './path-sandbox.js';
import {
  resolveShell,
  shellSpawnArgs,
  type ResolvedShell,
} from './resolve-shell.js';
import {
  buildRestrictedEnv,
  decodeShellBuffer,
} from './sandboxed-executor.js';
import { windowsHideForSandboxedChild } from './win32-hidden-console.js';

const MAX_OUTPUT_CHARS = 100_000;

export type ShellJobStatus = 'running' | 'completed' | 'failed' | 'stopped';

export type ShellJobReason = 'exit' | 'background_deadline' | 'aborted' | 'output_limit';

export interface ShellJobSnapshot {
  shellId: string;
  sessionId: string;
  command: string;
  toolCallId?: string;
  status: ShellJobStatus;
  startedAt: number;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  reason?: ShellJobReason;
  /** 会话 abort 触发的结束，不注入模型 */
  skipInject?: boolean;
}

export interface ShellAwaitResult extends ShellJobSnapshot {
  timedOutWait: boolean;
}

export interface ShellJobStartOptions {
  sessionId: string;
  cwd: string;
  command: string;
  toolCallId?: string;
  env?: NodeJS.ProcessEnv;
  shell?: ResolvedShell;
}

export interface ShellJobRegistryOptions {
  backgroundMaxMs?: number;
  spawnImpl?: (
    command: string,
    args: readonly string[],
    options: {
      cwd: string;
      env: NodeJS.ProcessEnv;
      detached: boolean;
      windowsHide: boolean;
    },
  ) => ChildProcess;
  killTree?: (pid: number) => void;
}

type InternalJob = {
  shellId: string;
  sessionId: string;
  command: string;
  toolCallId?: string;
  startedAt: number;
  child: ChildProcess | null;
  stdoutChunks: Buffer[];
  stderrChunks: Buffer[];
  stdoutLen: number;
  stderrLen: number;
  settled: boolean;
  status: ShellJobStatus;
  exitCode: number | null;
  reason?: ShellJobReason;
  truncated: boolean;
  skipInject: boolean;
  deadline: ReturnType<typeof setTimeout> | null;
  waiters: Array<{
    pattern?: RegExp;
    fire: (snap: ShellJobSnapshot) => void;
  }>;
};

function tailBuffers(chunks: Buffer[], len: number): { chunks: Buffer[]; len: number; truncated: boolean } {
  if (len <= MAX_OUTPUT_CHARS) return { chunks, len, truncated: false };
  let drop = len - MAX_OUTPUT_CHARS;
  const next: Buffer[] = [];
  for (const chunk of chunks) {
    if (drop >= chunk.length) {
      drop -= chunk.length;
      continue;
    }
    next.push(drop > 0 ? chunk.subarray(drop) : chunk);
    drop = 0;
  }
  return { chunks: next, len: MAX_OUTPUT_CHARS, truncated: true };
}

function decodeChunks(chunks: Buffer[]): string {
  return decodeShellBuffer(Buffer.concat(chunks));
}

/** 杀进程树。POSIX 依赖 detached 后的进程组；Windows 用 taskkill /T。 */
export function killProcessTree(pid: number): void {
  if (!pid || pid <= 0) return;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    killer.unref();
    return;
  }
  const signal = (sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig);
    } catch {
      try {
        process.kill(pid, sig);
      } catch {
        /* already gone */
      }
    }
  };
  signal('SIGTERM');
  const timer = setTimeout(() => signal('SIGKILL'), 1000);
  timer.unref?.();
}

/**
 * 会话级后台 shell。block 窗口结束不杀进程；后台硬时限或 abort 才杀进程树。
 */
export class ShellJobRegistry {
  private readonly jobs = new Map<string, InternalJob>();
  private readonly backgroundMaxMs: number;
  private readonly spawnImpl: NonNullable<ShellJobRegistryOptions['spawnImpl']>;
  private readonly killTree: (pid: number) => void;
  private onSettled: ((job: ShellJobSnapshot) => void) | null = null;

  constructor(options: ShellJobRegistryOptions = {}) {
    this.backgroundMaxMs = options.backgroundMaxMs ?? 30 * 60 * 1000;
    this.spawnImpl =
      options.spawnImpl ??
      ((command, args, opts) =>
        spawn(command, args, {
          cwd: opts.cwd,
          env: opts.env,
          shell: false,
          detached: opts.detached,
          windowsHide: opts.windowsHide,
        }));
    this.killTree = options.killTree ?? killProcessTree;
  }

  setOnSettled(handler: ((job: ShellJobSnapshot) => void) | null): void {
    this.onSettled = handler;
  }

  start(options: ShellJobStartOptions): ShellJobSnapshot {
    if (!options.command.trim()) throw new SandboxError('Empty command');
    const shell = options.shell ?? resolveShell();
    const { command: exe, args } = shellSpawnArgs(shell, options.command);
    const cwd = resolve(options.cwd);
    const env = buildRestrictedEnv(options.env);
    const detached = process.platform !== 'win32';
    const child = this.spawnImpl(exe, args, {
      cwd,
      env,
      detached,
      windowsHide: windowsHideForSandboxedChild(env),
    });
    const job: InternalJob = {
      shellId: randomUUID(),
      sessionId: options.sessionId,
      command: options.command,
      toolCallId: options.toolCallId,
      startedAt: Date.now(),
      child,
      stdoutChunks: [],
      stderrChunks: [],
      stdoutLen: 0,
      stderrLen: 0,
      settled: false,
      status: 'running',
      exitCode: null,
      truncated: false,
      skipInject: false,
      deadline: null,
      waiters: [],
    };
    this.jobs.set(job.shellId, job);
    job.deadline = setTimeout(() => {
      if (job.settled) return;
      job.reason = 'background_deadline';
      this.killJob(job);
      this.finish(job, {
        status: 'stopped',
        exitCode: null,
        reason: 'background_deadline',
      });
    }, this.backgroundMaxMs);
    job.deadline.unref?.();

    child.stdout?.on('data', (chunk: Buffer | string) => {
      this.pushOutput(job, 'stdout', chunk);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      this.pushOutput(job, 'stderr', chunk);
    });
    child.on('error', () => {
      if (job.settled) return;
      this.finish(job, { status: 'failed', exitCode: null, reason: job.reason ?? 'exit' });
    });
    child.on('close', (code) => {
      if (job.settled) return;
      const reason = job.reason ?? 'exit';
      const status: ShellJobStatus =
        reason === 'aborted' || reason === 'background_deadline'
          ? 'stopped'
          : reason === 'output_limit'
            ? 'failed'
            : code === 0
              ? 'completed'
              : 'failed';
      this.finish(job, { status, exitCode: reason === 'exit' ? code : null, reason });
    });
    return this.snapshot(job);
  }

  awaitJob(
    shellId: string,
    opts: { sessionId: string; blockUntilMs: number; pattern?: string },
  ): Promise<ShellAwaitResult> {
    const job = this.jobs.get(shellId);
    if (!job || job.sessionId !== opts.sessionId) {
      return Promise.reject(new SandboxError('Unknown shell'));
    }
    let pattern: RegExp | undefined;
    if (opts.pattern) {
      try {
        pattern = new RegExp(opts.pattern);
      } catch {
        return Promise.reject(new SandboxError('Invalid pattern'));
      }
    }
    const matched = () => (pattern ? pattern.test(this.combined(job)) : false);
    if (job.settled || matched()) {
      return Promise.resolve({ ...this.snapshot(job), timedOutWait: false });
    }
    if (opts.blockUntilMs <= 0) {
      return Promise.resolve({ ...this.snapshot(job), timedOutWait: true });
    }
    return new Promise((resolvePromise) => {
      let timer: ReturnType<typeof setTimeout>;
      const waiter = {
        pattern,
        fire: (snap: ShellJobSnapshot) => {
          clearTimeout(timer);
          job.waiters = job.waiters.filter((w) => w !== waiter);
          resolvePromise({ ...snap, timedOutWait: false });
        },
      };
      job.waiters.push(waiter);
      timer = setTimeout(() => {
        job.waiters = job.waiters.filter((w) => w !== waiter);
        resolvePromise({
          ...this.snapshot(job),
          timedOutWait: job.status === 'running',
        });
      }, opts.blockUntilMs);
    });
  }

  get(shellId: string): ShellJobSnapshot | undefined {
    const job = this.jobs.get(shellId);
    return job ? this.snapshot(job) : undefined;
  }

  list(sessionId: string): ShellJobSnapshot[] {
    const out: ShellJobSnapshot[] = [];
    for (const job of this.jobs.values()) {
      if (job.sessionId === sessionId) out.push(this.snapshot(job));
    }
    return out;
  }

  abort(shellId: string, opts?: { parentAbort?: boolean }): boolean {
    const job = this.jobs.get(shellId);
    if (!job || job.settled) return false;
    job.reason = 'aborted';
    job.skipInject = opts?.parentAbort === true;
    this.killJob(job);
    // Windows taskkill 异步；先收口状态，避免 UI/HITL 一直看到 running。
    this.finish(job, { status: 'stopped', exitCode: null, reason: 'aborted' });
    return true;
  }

  abortAllForSession(sessionId: string): void {
    for (const job of this.jobs.values()) {
      if (job.sessionId === sessionId && !job.settled) {
        job.reason = 'aborted';
        job.skipInject = true;
        this.killJob(job);
        this.finish(job, { status: 'stopped', exitCode: null, reason: 'aborted' });
      }
    }
  }

  private combined(job: InternalJob): string {
    return `${decodeChunks(job.stdoutChunks)}\n${decodeChunks(job.stderrChunks)}`;
  }

  private pushOutput(job: InternalJob, which: 'stdout' | 'stderr', chunk: Buffer | string): void {
    if (job.settled) return;
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (which === 'stdout') {
      job.stdoutChunks.push(buf);
      job.stdoutLen += buf.length;
      const tailed = tailBuffers(job.stdoutChunks, job.stdoutLen);
      job.stdoutChunks = tailed.chunks;
      job.stdoutLen = tailed.len;
      if (tailed.truncated) job.truncated = true;
    } else {
      job.stderrChunks.push(buf);
      job.stderrLen += buf.length;
      const tailed = tailBuffers(job.stderrChunks, job.stderrLen);
      job.stderrChunks = tailed.chunks;
      job.stderrLen = tailed.len;
      if (tailed.truncated) job.truncated = true;
    }
    if (
      !job.reason &&
      (job.stdoutLen >= MAX_OUTPUT_CHARS || job.stderrLen >= MAX_OUTPUT_CHARS)
    ) {
      job.reason = 'output_limit';
      job.truncated = true;
      this.killJob(job);
      this.finish(job, { status: 'failed', exitCode: null, reason: 'output_limit' });
      return;
    }
    if (!job.waiters.some((w) => w.pattern)) return;
    const snap = this.snapshot(job);
    const text = `${snap.stdout}\n${snap.stderr}`;
    for (const waiter of [...job.waiters]) {
      if (waiter.pattern?.test(text)) waiter.fire(snap);
    }
  }

  private killJob(job: InternalJob): void {
    const pid = job.child?.pid;
    if (pid) this.killTree(pid);
    else job.child?.kill();
  }

  private finish(
    job: InternalJob,
    patch: { status: ShellJobStatus; exitCode: number | null; reason: ShellJobReason },
  ): void {
    if (job.settled) return;
    job.settled = true;
    if (job.deadline) clearTimeout(job.deadline);
    job.status = patch.status;
    job.exitCode = patch.exitCode;
    job.reason = patch.reason;
    const snap = this.snapshot(job);
    for (const waiter of job.waiters) waiter.fire(snap);
    job.waiters = [];
    this.onSettled?.(snap);
  }

  private snapshot(job: InternalJob): ShellJobSnapshot {
    return {
      shellId: job.shellId,
      sessionId: job.sessionId,
      command: job.command,
      toolCallId: job.toolCallId,
      status: job.status,
      startedAt: job.startedAt,
      exitCode: job.exitCode,
      stdout: decodeChunks(job.stdoutChunks),
      stderr: decodeChunks(job.stderrChunks),
      truncated: job.truncated,
      reason: job.reason,
      skipInject: job.skipInject || undefined,
    };
  }
}

export function formatShellJobText(job: Pick<
  ShellJobSnapshot,
  'status' | 'exitCode' | 'stdout' | 'stderr' | 'reason' | 'truncated'
>): string {
  const head =
    job.status === 'running'
      ? '[background]'
      : job.reason === 'background_deadline'
        ? '[background time limit]'
        : job.reason === 'aborted'
          ? '[stopped]'
          : `exit ${job.exitCode ?? '?'}`;
  const parts = [
    head,
    job.stdout ? `stdout:\n${job.stdout}` : '',
    job.stderr ? `stderr:\n${job.stderr}` : '',
    job.truncated ? '…[truncated]' : '',
  ].filter(Boolean);
  return parts.join('\n') || '(no output)';
}
