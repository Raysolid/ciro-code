import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildRestrictedEnv } from '../sandbox/sandboxed-executor.js';

export type HookDecision = 'allow' | 'deny';

export type HookEventName =
  | 'PreToolUse'
  | 'PostToolUse'
  | 'SessionStart'
  | 'SessionEnd'
  | 'Stop'
  | 'UserPromptSubmit'
  | 'SubagentStart'
  | 'SubagentStop';

export type PreToolUseResult = {
  decision: HookDecision;
  reason?: string;
  packId?: string;
};

export type LifecycleHookResult = {
  decision: HookDecision;
  reason?: string;
  packId?: string;
  additionalContext?: string;
  continue?: boolean;
  followupMessage?: string;
  /** 实际生效的 loop_limit（Stop） */
  loopLimit?: number;
};

export type SessionStartSource = 'startup' | 'resume';
export type SessionEndReason = 'delete' | 'shutdown';
export type StopStatus = 'completed' | 'aborted' | 'error';

type HookCommand = {
  type: 'command';
  command: string;
  /** Windows 覆盖命令（可选） */
  commandWindows?: string;
  /** 超时毫秒；缺省按事件能力表 */
  timeoutMs?: number;
};

type MatcherRule = {
  matcher?: string;
  /** 静态否决（Pre / SubagentStart / UserPromptSubmit） */
  decision?: HookDecision;
  reason?: string;
  /** 命令失败时是否阻断（默认按事件：Pre fail-closed，其余 fail-open） */
  failClosed?: boolean;
  /** Stop 续跑上限（默认 3，硬顶 5） */
  loop_limit?: number;
  hooks?: HookCommand[];
};

type HooksFile = {
  hooks?: Partial<Record<HookEventName, MatcherRule[]>>;
};

type RegisteredPackHooks = {
  packId: string;
  packRoot: string;
  events: Partial<Record<HookEventName, MatcherRule[]>>;
};

const CONTEXT_PER_HOOK_MAX = 4_000;
const CONTEXT_EVENT_MAX = 8_000;
const STOP_LOOP_DEFAULT = 3;
const STOP_LOOP_HARD_MAX = 5;

const EVENT_TIMEOUT_MS: Record<HookEventName, number> = {
  PreToolUse: 10_000,
  PostToolUse: 10_000,
  SessionStart: 10_000,
  SessionEnd: 3_000,
  Stop: 10_000,
  UserPromptSubmit: 10_000,
  SubagentStart: 10_000,
  SubagentStop: 10_000,
};

function matchesTool(matcher: string | undefined, value: string): boolean {
  if (!matcher || matcher === '*') return true;
  try {
    return new RegExp(matcher).test(value);
  } catch {
    return matcher === value;
  }
}

function expandCommand(cmd: string, packRoot: string): string {
  return cmd.replaceAll('${CIRO_PACK_ROOT}', packRoot).replaceAll('$CIRO_PACK_ROOT', packRoot);
}

function truncateContext(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max);
}

function joinContexts(parts: string[]): string | undefined {
  const joined = parts
    .map((p) => truncateContext(p.trim(), CONTEXT_PER_HOOK_MAX))
    .filter(Boolean)
    .join('\n\n');
  if (!joined) return undefined;
  return truncateContext(joined, CONTEXT_EVENT_MAX);
}

function parseHookStdout(stdout: string): {
  decision?: HookDecision;
  reason?: string;
  additionalContext?: string;
  continue?: boolean;
  followupMessage?: string;
} | null {
  const text = stdout.trim();
  if (!text) return null;
  try {
    const json = JSON.parse(text) as {
      decision?: string;
      reason?: string;
      additionalContext?: string;
      continue?: boolean;
      followupMessage?: string;
    };
    const decision =
      json.decision === 'deny' || json.decision === 'allow' ? json.decision : undefined;
    return {
      decision,
      reason: typeof json.reason === 'string' ? json.reason : undefined,
      additionalContext:
        typeof json.additionalContext === 'string' ? json.additionalContext : undefined,
      continue: json.continue === true ? true : undefined,
      followupMessage:
        typeof json.followupMessage === 'string' ? json.followupMessage : undefined,
    };
  } catch {
    return null;
  }
}

function runCommandHook(
  cmd: HookCommand,
  packRoot: string,
  env: Record<string, string>,
  stdinPayload: Record<string, unknown>,
  timeoutMs: number,
): { ok: boolean; stdout: string; stderr: string } {
  const raw =
    process.platform === 'win32' && cmd.commandWindows?.trim()
      ? cmd.commandWindows
      : cmd.command;
  const expanded = expandCommand(raw, packRoot);
  const payloadJson = JSON.stringify(stdinPayload);
  try {
    // shell:true：避免 Windows `cmd /c` + 嵌套引号把脚本路径拼坏
    // 载荷只走 stdin；env 为受限基线 + 非敏感 CIRO_* 元数据
    const result = spawnSync(expanded, {
      shell: true,
      cwd: packRoot,
      encoding: 'utf-8',
      timeout: timeoutMs,
      windowsHide: true,
      env: buildRestrictedEnv({
        ...env,
        CIRO_PACK_ROOT: packRoot,
      }),
      input: payloadJson,
    });
    const stdout = String(result.stdout ?? '');
    const stderr = String(result.stderr ?? '');
    if (result.error || result.status !== 0) {
      return {
        ok: false,
        stdout,
        stderr: stderr || result.error?.message || `exit ${result.status ?? 'null'}`,
      };
    }
    return { ok: true, stdout, stderr };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: String(e.stdout ?? ''),
      stderr: String(e.stderr ?? e.message ?? ''),
    };
  }
}

function clampLoopLimit(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return STOP_LOOP_DEFAULT;
  return Math.max(0, Math.min(STOP_LOOP_HARD_MAX, Math.floor(raw)));
}

/**
 * Pack Hooks 注册表（§9.4.1）：工具闸门 + 生命周期事件。
 */
export class HookRegistry {
  private packs: RegisteredPackHooks[] = [];

  clear(): void {
    this.packs = [];
  }

  /** 用当前已启用 Pack 的 hooks.json 重建 */
  reloadFromPacks(
    entries: Array<{ packId: string; hooksPath: string; packRoot: string }>,
  ): void {
    this.packs = [];
    for (const e of entries) {
      if (!existsSync(e.hooksPath)) continue;
      try {
        const raw = JSON.parse(readFileSync(e.hooksPath, 'utf-8')) as HooksFile;
        this.packs.push({
          packId: e.packId,
          packRoot: e.packRoot,
          events: {
            PreToolUse: raw.hooks?.PreToolUse ?? [],
            PostToolUse: raw.hooks?.PostToolUse ?? [],
            SessionStart: raw.hooks?.SessionStart ?? [],
            SessionEnd: raw.hooks?.SessionEnd ?? [],
            Stop: raw.hooks?.Stop ?? [],
            UserPromptSubmit: raw.hooks?.UserPromptSubmit ?? [],
            SubagentStart: raw.hooks?.SubagentStart ?? [],
            SubagentStop: raw.hooks?.SubagentStop ?? [],
          },
        });
      } catch (err) {
        console.error(
          `[hooks] failed to load ${e.hooksPath}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  async runPreToolUse(
    toolName: string,
    toolInput?: Record<string, unknown>,
    base?: { sessionId?: string; cwd?: string },
  ): Promise<PreToolUseResult> {
    const out = await this.runDecisionEvent('PreToolUse', toolName, {
      sessionId: base?.sessionId,
      cwd: base?.cwd,
      toolName,
      toolInput: toolInput ?? {},
    }, { failClosedDefault: true });
    return { decision: out.decision, reason: out.reason, packId: out.packId };
  }

  /** PostToolUse：失败吞掉，不阻断会话 */
  async runPostToolUse(
    toolName: string,
    toolInput?: Record<string, unknown>,
    resultSummary?: string,
    base?: { sessionId?: string; cwd?: string },
  ): Promise<void> {
    await this.runObservationalEvent('PostToolUse', toolName, {
      sessionId: base?.sessionId,
      cwd: base?.cwd,
      toolName,
      toolInput: toolInput ?? {},
      toolResult: (resultSummary ?? '').slice(0, 4000),
    });
  }

  async runSessionStart(opts: {
    sessionId: string;
    cwd?: string;
    source: SessionStartSource;
  }): Promise<LifecycleHookResult> {
    return this.runObservationalEvent('SessionStart', opts.source, {
      sessionId: opts.sessionId,
      cwd: opts.cwd,
      source: opts.source,
    });
  }

  async runSessionEnd(opts: {
    sessionId: string;
    cwd?: string;
    reason: SessionEndReason;
  }): Promise<void> {
    await this.runObservationalEvent('SessionEnd', opts.reason, {
      sessionId: opts.sessionId,
      cwd: opts.cwd,
      reason: opts.reason,
    });
  }

  async runStop(opts: {
    sessionId: string;
    cwd?: string;
    status: StopStatus;
    stop_hook_active?: boolean;
    loop_count?: number;
  }): Promise<LifecycleHookResult> {
    return this.runObservationalEvent(
      'Stop',
      opts.status,
      {
        sessionId: opts.sessionId,
        cwd: opts.cwd,
        status: opts.status,
        stop_hook_active: opts.stop_hook_active === true,
        loop_count: opts.loop_count ?? 0,
      },
      { collectContinue: true },
    );
  }

  async runUserPromptSubmit(opts: {
    sessionId: string;
    cwd?: string;
    prompt: string;
  }): Promise<LifecycleHookResult> {
    return this.runDecisionEvent(
      'UserPromptSubmit',
      '*',
      {
        sessionId: opts.sessionId,
        cwd: opts.cwd,
        prompt: opts.prompt,
      },
      { failClosedDefault: false },
    );
  }

  async runSubagentStart(opts: {
    sessionId: string;
    cwd?: string;
    agentType: string;
    taskId?: string;
  }): Promise<LifecycleHookResult> {
    return this.runDecisionEvent(
      'SubagentStart',
      opts.agentType,
      {
        sessionId: opts.sessionId,
        cwd: opts.cwd,
        agentType: opts.agentType,
        taskId: opts.taskId,
      },
      { failClosedDefault: true },
    );
  }

  async runSubagentStop(opts: {
    sessionId: string;
    cwd?: string;
    agentType: string;
    taskId?: string;
    status?: string;
  }): Promise<LifecycleHookResult> {
    return this.runObservationalEvent('SubagentStop', opts.agentType, {
      sessionId: opts.sessionId,
      cwd: opts.cwd,
      agentType: opts.agentType,
      taskId: opts.taskId,
      status: opts.status,
    });
  }

  /** 测试/诊断 */
  listPackIds(): string[] {
    return this.packs.map((p) => p.packId);
  }

  private async runDecisionEvent(
    event: HookEventName,
    matcherValue: string,
    payloadExtra: Record<string, unknown>,
    opts: { failClosedDefault: boolean },
  ): Promise<LifecycleHookResult> {
    const contexts: string[] = [];

    for (const pack of this.packs) {
      for (const rule of pack.events[event] ?? []) {
        if (!matchesTool(rule.matcher, matcherValue)) continue;
        if (rule.decision === 'deny') {
          return {
            decision: 'deny',
            reason: rule.reason ?? `Denied by pack hook (${pack.packId})`,
            packId: pack.packId,
            additionalContext: joinContexts(contexts),
          };
        }
        if (rule.decision === 'allow') continue;

        const failClosed = rule.failClosed ?? opts.failClosedDefault;
        for (const h of rule.hooks ?? []) {
          if (h.type !== 'command') continue;
          const ran = this.execRuleCommand(event, h, pack, payloadExtra, matcherValue);
          const parsed = parseHookStdout(ran.stdout);
          if (parsed?.additionalContext) contexts.push(parsed.additionalContext);
          if (parsed?.decision === 'deny') {
            return {
              decision: 'deny',
              reason: parsed.reason ?? `Denied by pack hook (${pack.packId})`,
              packId: pack.packId,
              additionalContext: joinContexts(contexts),
            };
          }
          if (!ran.ok && failClosed && !parsed?.decision) {
            return {
              decision: 'deny',
              reason: ran.stderr || `Hook command failed (${pack.packId})`,
              packId: pack.packId,
              additionalContext: joinContexts(contexts),
            };
          }
        }
      }
    }
    return {
      decision: 'allow',
      additionalContext: joinContexts(contexts),
    };
  }

  private async runObservationalEvent(
    event: HookEventName,
    matcherValue: string,
    payloadExtra: Record<string, unknown>,
    opts?: { collectContinue?: boolean },
  ): Promise<LifecycleHookResult> {
    const contexts: string[] = [];
    let wantContinue = false;
    let followupMessage: string | undefined;
    /** loop_limit 仅 Stop（collectContinue）生效 */
    let loopLimit = opts?.collectContinue ? STOP_LOOP_DEFAULT : undefined;

    for (const pack of this.packs) {
      for (const rule of pack.events[event] ?? []) {
        if (!matchesTool(rule.matcher, matcherValue)) continue;
        if (opts?.collectContinue && typeof rule.loop_limit === 'number') {
          loopLimit = clampLoopLimit(rule.loop_limit);
        }
        for (const h of rule.hooks ?? []) {
          if (h.type !== 'command') continue;
          try {
            const ran = this.execRuleCommand(event, h, pack, payloadExtra, matcherValue);
            const parsed = parseHookStdout(ran.stdout);
            if (parsed?.additionalContext) contexts.push(parsed.additionalContext);
            if (opts?.collectContinue) {
              if (parsed?.continue || parsed?.followupMessage?.trim()) {
                wantContinue = true;
              }
              if (parsed?.followupMessage?.trim()) {
                followupMessage = parsed.followupMessage.trim();
              }
            }
          } catch {
            // fail-open
          }
        }
      }
    }

    return {
      decision: 'allow',
      additionalContext: joinContexts(contexts),
      continue: opts?.collectContinue ? wantContinue : undefined,
      followupMessage,
      ...(loopLimit != null ? { loopLimit } : {}),
    };
  }

  private execRuleCommand(
    event: HookEventName,
    h: HookCommand,
    pack: RegisteredPackHooks,
    payloadExtra: Record<string, unknown>,
    matcherValue: string,
  ): { ok: boolean; stdout: string; stderr: string } {
    const timeoutMs = h.timeoutMs ?? EVENT_TIMEOUT_MS[event];
    const payload = {
      event,
      packId: pack.packId,
      timestamp: Date.now(),
      matcher: matcherValue,
      ...payloadExtra,
    };
    return runCommandHook(
      h,
      pack.packRoot,
      {
        CIRO_HOOK_EVENT: event,
        CIRO_TOOL_NAME:
          typeof payloadExtra.toolName === 'string' ? payloadExtra.toolName : matcherValue,
        CIRO_SESSION_ID:
          typeof payloadExtra.sessionId === 'string' ? payloadExtra.sessionId : '',
      },
      payload,
      timeoutMs,
    );
  }
}

export function hooksJsonPath(packRoot: string): string {
  return join(dirname(join(packRoot, 'hooks')), 'hooks', 'hooks.json');
}

export const HOOK_STOP_LOOP_DEFAULT = STOP_LOOP_DEFAULT;
export const HOOK_STOP_LOOP_HARD_MAX = STOP_LOOP_HARD_MAX;
