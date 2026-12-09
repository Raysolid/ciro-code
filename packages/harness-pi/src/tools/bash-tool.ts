import { Type } from 'typebox';
import { defineTool } from '@earendil-works/pi-coding-agent';
import {
  SandboxError,
  ShellJobRegistry,
  formatShellJobText,
  formatShellToolHint,
  isPolicyBlocked,
  policyBlockMessage,
  resolveShell,
  runSandboxed,
  type ToolPolicyGate,
} from '@ciro-code/harness-core';

export interface BashToolHost {
  sessionId: string;
  jobs: ShellJobRegistry;
  defaultBlockUntilMs?: number;
  onBackground?: (info: { shellId: string; toolCallId: string; command: string }) => void;
}

function bashToolDescription(): string {
  return (
    `Run a shell command in the workspace (cwd=workspace). ` +
    `Blocks for block_until_ms (default 30000; timeoutMs is the same value) then continues in the background instead of being killed. ` +
    `Use 0 to background immediately. Poll with AwaitShell. Do not sleep to wait on a background command. ` +
    formatShellToolHint(resolveShell())
  );
}

function resolveBlockUntil(
  params: { block_until_ms?: number; timeoutMs?: number },
  fallback: number,
): number {
  const raw = params.block_until_ms ?? params.timeoutMs ?? fallback;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(0, raw);
}

export function createSandboxedBashTool(
  workspace: string,
  gate?: ToolPolicyGate,
  host?: BashToolHost,
) {
  const tool = defineTool({
    name: 'bash',
    label: 'Bash',
    description: bashToolDescription(),
    parameters: Type.Object({
      command: Type.String({ description: 'Shell command to run' }),
      description: Type.Optional(
        Type.String({
          description: 'Short UI label for the command card (e.g. "List repo top-level structure")',
        }),
      ),
      block_until_ms: Type.Optional(
        Type.Number({
          description:
            'How long to block before moving the command to the background, in ms. Default 30000. 0 backgrounds immediately.',
        }),
      ),
      timeoutMs: Type.Optional(
        Type.Number({
          description: 'Alias of block_until_ms. The process is not killed when this elapses.',
        }),
      ),
    }),
    execute: async (toolCallId, params) => {
      const fail = (text: string) => ({
        content: [{ type: 'text' as const, text }],
        details: { error: true, exitCode: null as number | null },
      });
      try {
        if (gate) {
          const decision = await gate(
            'bash',
            params as unknown as Record<string, unknown>,
            { toolCallId },
          );
          if (isPolicyBlocked(decision)) {
            return fail(policyBlockMessage(decision));
          }
        }
        const blockUntilMs = resolveBlockUntil(
          params,
          host?.defaultBlockUntilMs ?? 30_000,
        );
        if (!host) {
          const result = await runSandboxed({
            cwd: workspace,
            command: params.command,
            timeoutMs: blockUntilMs || 30_000,
          });
          const parts = [
            result.timedOut ? '[timed out]' : `exit ${result.exitCode ?? '?'}`,
            result.stdout ? `stdout:\n${result.stdout}` : '',
            result.stderr ? `stderr:\n${result.stderr}` : '',
          ].filter(Boolean);
          const text = parts.join('\n') || '(no output)';
          return {
            content: [{ type: 'text' as const, text }],
            details: {
              error: Boolean(result.timedOut || (result.exitCode !== 0 && result.exitCode != null)),
              exitCode: result.exitCode,
              timedOut: result.timedOut,
            },
          };
        }
        const started = host.jobs.start({
          sessionId: host.sessionId,
          cwd: workspace,
          command: params.command,
          toolCallId,
        });
        const awaited = await host.jobs.awaitJob(started.shellId, {
          sessionId: host.sessionId,
          blockUntilMs,
        });
        if (awaited.status === 'running') {
          host.onBackground?.({
            shellId: awaited.shellId,
            toolCallId,
            command: params.command,
          });
          const text = [
            formatShellJobText(awaited),
            `shellId: ${awaited.shellId}`,
          ].join('\n');
          return {
            content: [{ type: 'text' as const, text }],
            details: {
              error: false,
              background: true,
              shellId: awaited.shellId,
              exitCode: null as number | null,
            },
          };
        }
        const text = formatShellJobText(awaited);
        return {
          content: [{ type: 'text' as const, text }],
          details: {
            error: awaited.status !== 'completed',
            exitCode: awaited.exitCode,
            shellId: awaited.shellId,
          },
        };
      } catch (err) {
        const msg = err instanceof SandboxError ? err.message : String(err);
        return fail(`Error: ${msg}`);
      }
    },
  });
  Object.defineProperty(tool, 'description', {
    enumerable: true,
    configurable: true,
    get: bashToolDescription,
  });
  return tool;
}

export function createAwaitShellTool(sessionId: string, jobs: ShellJobRegistry) {
  return defineTool({
    name: 'AwaitShell',
    label: 'Await shell',
    description:
      'Wait on a background bash command. shell_id is required. block_until_ms defaults to 30000; 0 returns the current status without waiting. pattern is a JavaScript regular expression matched against the combined output.',
    parameters: Type.Object({
      shell_id: Type.String({ description: 'shellId returned when bash moved to the background' }),
      block_until_ms: Type.Optional(
        Type.Number({ description: 'Max wait in ms. Default 30000. 0 polls once.' }),
      ),
      pattern: Type.Optional(
        Type.String({ description: 'Return early when this regex matches stdout or stderr' }),
      ),
    }),
    execute: async (_toolCallId, params) => {
      const block = resolveBlockUntil(
        { block_until_ms: params.block_until_ms },
        30_000,
      );
      try {
        const result = await jobs.awaitJob(params.shell_id, {
          sessionId,
          blockUntilMs: block,
          pattern: params.pattern,
        });
        const body = {
          status: result.status,
          shellId: result.shellId,
          exitCode: result.exitCode,
          reason: result.reason,
          timedOutWait: result.timedOutWait,
          output: formatShellJobText(result),
        };
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(body) }],
          details: {
            error: result.status === 'failed',
            background: result.status === 'running',
            shellId: result.shellId,
            exitCode: result.exitCode,
          },
        };
      } catch (err) {
        const msg = err instanceof SandboxError ? err.message : String(err);
        return {
          content: [{ type: 'text' as const, text: `Error: ${msg}` }],
          details: {
            error: true,
            background: false,
            shellId: params.shell_id,
            exitCode: null as number | null,
          },
        };
      }
    },
  });
}
