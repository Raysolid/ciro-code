import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type HookDecision = 'allow' | 'deny';

export type PreToolUseResult = {
  decision: HookDecision;
  reason?: string;
  packId?: string;
};

type HookCommand = {
  type: 'command';
  command: string;
};

type PreToolUseRule = {
  matcher: string;
  /** 静态否决（狗食 / 简单策略） */
  decision?: HookDecision;
  reason?: string;
  hooks?: HookCommand[];
};

type PostToolUseRule = {
  matcher: string;
  hooks?: HookCommand[];
};

type HooksFile = {
  hooks?: {
    PreToolUse?: PreToolUseRule[];
    PostToolUse?: PostToolUseRule[];
  };
};

type RegisteredPackHooks = {
  packId: string;
  packRoot: string;
  pre: PreToolUseRule[];
  post: PostToolUseRule[];
};

function matchesTool(matcher: string, toolName: string): boolean {
  try {
    return new RegExp(matcher).test(toolName);
  } catch {
    return matcher === toolName;
  }
}

function expandCommand(cmd: string, packRoot: string): string {
  return cmd.replaceAll('${CIRO_PACK_ROOT}', packRoot).replaceAll('$CIRO_PACK_ROOT', packRoot);
}

function runCommandHook(
  command: string,
  packRoot: string,
  env: Record<string, string>,
): { ok: boolean; stdout: string; stderr: string } {
  const expanded = expandCommand(command, packRoot);
  try {
    const stdout = execFileSync(
      process.platform === 'win32' ? 'cmd.exe' : 'sh',
      process.platform === 'win32' ? ['/c', expanded] : ['-c', expanded],
      {
        cwd: packRoot,
        encoding: 'utf-8',
        timeout: 10_000,
        shell: false,
        windowsHide: true,
        env: { ...process.env, ...env, CIRO_PACK_ROOT: packRoot },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    return { ok: true, stdout: String(stdout ?? ''), stderr: '' };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: String(e.stdout ?? ''),
      stderr: String(e.stderr ?? e.message ?? ''),
    };
  }
}

function parseDecisionStdout(stdout: string): PreToolUseResult | null {
  const text = stdout.trim();
  if (!text) return null;
  try {
    const json = JSON.parse(text) as { decision?: string; reason?: string };
    if (json.decision === 'deny' || json.decision === 'allow') {
      return { decision: json.decision, reason: json.reason };
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Pack Hooks 注册表（§9.4.1）：PreToolUse allow/deny；PostToolUse fail-open。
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
          pre: raw.hooks?.PreToolUse ?? [],
          post: raw.hooks?.PostToolUse ?? [],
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
  ): Promise<PreToolUseResult> {
    for (const pack of this.packs) {
      for (const rule of pack.pre) {
        if (!matchesTool(rule.matcher, toolName)) continue;
        if (rule.decision === 'deny') {
          return {
            decision: 'deny',
            reason: rule.reason ?? `Denied by pack hook (${pack.packId})`,
            packId: pack.packId,
          };
        }
        if (rule.decision === 'allow') continue;
        for (const h of rule.hooks ?? []) {
          if (h.type !== 'command') continue;
          const ran = runCommandHook(h.command, pack.packRoot, {
            CIRO_HOOK_EVENT: 'PreToolUse',
            CIRO_TOOL_NAME: toolName,
            CIRO_TOOL_INPUT: JSON.stringify(toolInput ?? {}),
          });
          const parsed = parseDecisionStdout(ran.stdout);
          if (parsed?.decision === 'deny') {
            return {
              decision: 'deny',
              reason: parsed.reason ?? `Denied by pack hook (${pack.packId})`,
              packId: pack.packId,
            };
          }
          // 命令非 0：Pre 视为 deny（安全默认）
          if (!ran.ok && !parsed) {
            return {
              decision: 'deny',
              reason: ran.stderr || `Hook command failed (${pack.packId})`,
              packId: pack.packId,
            };
          }
        }
      }
    }
    return { decision: 'allow' };
  }

  /** PostToolUse：失败吞掉，不阻断会话 */
  async runPostToolUse(
    toolName: string,
    toolInput?: Record<string, unknown>,
    resultSummary?: string,
  ): Promise<void> {
    for (const pack of this.packs) {
      for (const rule of pack.post) {
        if (!matchesTool(rule.matcher, toolName)) continue;
        for (const h of rule.hooks ?? []) {
          if (h.type !== 'command') continue;
          try {
            runCommandHook(h.command, pack.packRoot, {
              CIRO_HOOK_EVENT: 'PostToolUse',
              CIRO_TOOL_NAME: toolName,
              CIRO_TOOL_INPUT: JSON.stringify(toolInput ?? {}),
              CIRO_TOOL_RESULT: (resultSummary ?? '').slice(0, 4000),
            });
          } catch {
            // fail-open
          }
        }
      }
    }
  }

  /** 测试/诊断 */
  listPackIds(): string[] {
    return this.packs.map((p) => p.packId);
  }
}

export function hooksJsonPath(packRoot: string): string {
  return join(dirname(join(packRoot, 'hooks')), 'hooks', 'hooks.json');
}
