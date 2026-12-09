import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const CODE_MAX = 32_000;
const OUTPUT_MAX = 64_000;
const TIMEOUT_MS = 30_000;

/** 与 harness-core `buildRestrictedEnv` 对齐：剥离常见代理/云凭证 */
function buildRestrictedEnv() {
  const base = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    windir: process.env.windir,
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    LANG: process.env.LANG,
    ComSpec: process.env.ComSpec,
  };
  for (const key of [
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'http_proxy',
    'https_proxy',
    'all_proxy',
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'DEEPSEEK_API_KEY',
  ]) {
    delete base[key];
  }
  return base;
}

function probePython() {
  const isWin = process.platform === 'win32';
  const candidates = isWin
    ? [
        { command: 'py', args: ['-3', '-c', 'print(1)'] },
        { command: 'python', args: ['-c', 'print(1)'] },
      ]
    : [
        { command: 'python3', args: ['-c', 'print(1)'] },
        { command: 'python', args: ['-c', 'print(1)'] },
      ];
  for (const c of candidates) {
    const ran = spawnSync(c.command, c.args, {
      encoding: 'utf-8',
      timeout: 5_000,
      windowsHide: true,
      shell: false,
    });
    if (!ran.error && ran.status === 0) {
      return { command: c.command, prefixArgs: isWin && c.command === 'py' ? ['-3'] : [] };
    }
  }
  return null;
}

function resolveScriptTarget(workspace, params) {
  if (!workspace || typeof workspace !== 'string' || !workspace.trim()) {
    return { error: 'error: workspace is not set; cannot run interpreters' };
  }
  const code = typeof params?.code === 'string' ? params.code : '';
  const pathRel = typeof params?.path === 'string' ? params.path.trim() : '';
  if (code && pathRel) {
    return { error: 'error: provide either code or path, not both' };
  }
  if (!code && !pathRel) {
    return { error: 'error: provide code or path' };
  }
  if (code) {
    if (code.length > CODE_MAX) {
      return { error: `error: code too long (max ${CODE_MAX})` };
    }
    return { workspace, mode: 'code', code };
  }
  if (isAbsolute(pathRel)) {
    return { error: 'error: path must be workspace-relative (no absolute paths)' };
  }
  const abs = resolve(workspace, pathRel);
  const rel = relative(workspace, abs);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return { error: 'error: path escapes workspace' };
  }
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    return { error: `error: file not found: ${rel}` };
  }
  return { workspace, mode: 'path', abs, rel };
}

function truncateOutput(stdout, stderr) {
  const out = String(stdout ?? '');
  const err = String(stderr ?? '');
  const combined = err ? `${out}${out ? '\n' : ''}[stderr]\n${err}` : out;
  if (combined.length <= OUTPUT_MAX) return combined || '(empty)';
  return `${combined.slice(0, OUTPUT_MAX)}\n…[truncated]`;
}

function runSpawn(command, args, cwd) {
  const ran = spawnSync(command, args, {
    cwd,
    env: buildRestrictedEnv(),
    encoding: 'utf-8',
    timeout: TIMEOUT_MS,
    windowsHide: true,
    shell: false,
    maxBuffer: OUTPUT_MAX + 4096,
  });
  if (ran.error) {
    return `error: ${ran.error.message}`;
  }
  const body = truncateOutput(ran.stdout, ran.stderr);
  if (ran.status !== 0) {
    return `error: exit ${ran.status}\n${body}`;
  }
  return body;
}

function makeRunner(buildArgs) {
  return async (params) => {
    const target = resolveScriptTarget(params.__workspace, params);
    if (target.error) return target.error;
    const args = buildArgs(target);
    if (args.error) return args.error;
    return runSpawn(args.command, args.args, target.workspace);
  };
}

/**
 * Official interpreters Pack: host Node/Python only; not kernel tools.
 * Registration = user config (ctx.interpreters) ∧ runtime available.
 */
export function activate(ctx) {
  const workspace = typeof ctx.workspace === 'string' ? ctx.workspace : '';
  const flags = ctx.interpreters ?? { javascript: true, python: true };

  const wrap =
    (fn) =>
    async (params) =>
      fn({ ...(params ?? {}), __workspace: workspace });

  if (flags.javascript) {
    const nodeBin = process.execPath;
    ctx.registerTool({
      name: 'run_javascript',
      displayName: 'Run JavaScript',
      description:
        'Run JavaScript via the host Node (process.execPath). Params: { code?: string, path?: string } — provide exactly one; path is workspace-relative. cwd=workspace. Not available in Ask/Plan.',
      readOnlyHint: false,
      execute: wrap(
        makeRunner((target) => {
          if (target.mode === 'code') {
            return { command: nodeBin, args: ['-e', target.code] };
          }
          return { command: nodeBin, args: [target.abs] };
        }),
      ),
    });
  }

  if (flags.python) {
    const py = probePython();
    if (!py) {
      ctx.ui?.notify?.(
        'info',
        'Python not found on PATH; ext:interpreters:run_python was not registered',
      );
    } else {
      ctx.registerTool({
        name: 'run_python',
        displayName: 'Run Python',
        description:
          'Run Python via the host interpreter. Params: { code?: string, path?: string } — provide exactly one; path is workspace-relative. cwd=workspace. Not available in Ask/Plan.',
        readOnlyHint: false,
        execute: wrap(
          makeRunner((target) => {
            if (target.mode === 'code') {
              return {
                command: py.command,
                args: [...py.prefixArgs, '-c', target.code],
              };
            }
            return {
              command: py.command,
              args: [...py.prefixArgs, target.abs],
            };
          }),
        ),
      });
    }
  }
}
