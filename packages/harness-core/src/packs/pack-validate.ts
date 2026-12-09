import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isValidPackId, readPackManifest } from './pack-store.js';

export type PackValidateIssue = {
  level: 'error' | 'warning';
  message: string;
};

export type PackValidateResult = {
  ok: boolean;
  issues: PackValidateIssue[];
  packId?: string;
};

/**
 * 校验 Pack 目录布局与 manifest（`ciro pack validate`）。
 */
export function validatePackDirectory(dir: string): PackValidateResult {
  const issues: PackValidateIssue[] = [];
  const manifest = readPackManifest(dir);
  if (!manifest) {
    issues.push({ level: 'error', message: 'missing or invalid ciro.pack.json' });
    return { ok: false, issues };
  }
  if (!isValidPackId(manifest.id)) {
    issues.push({
      level: 'error',
      message: `invalid pack id: ${manifest.id} (expected @scope/name)`,
    });
  }
  if (!manifest.version) {
    issues.push({ level: 'error', message: 'ciro.pack.json missing version' });
  }

  const contrib = manifest.contributions ?? {};
  if (contrib.extension) {
    const extJson = join(dir, 'extension', 'extension.json');
    if (!existsSync(extJson)) {
      issues.push({
        level: 'error',
        message: 'contributions.extension=true but extension/extension.json missing',
      });
    } else {
      try {
        const raw = JSON.parse(readFileSync(extJson, 'utf-8')) as {
          id?: string;
          main?: string;
        };
        if (!raw.id) {
          issues.push({ level: 'error', message: 'extension.json missing id' });
        }
        if (typeof raw.main !== 'string' || !raw.main.trim()) {
          issues.push({ level: 'error', message: 'extension.json missing main' });
        } else if (!existsSync(join(dir, 'extension', raw.main.trim()))) {
          issues.push({
            level: 'error',
            message: `extension main not found: ${raw.main}`,
          });
        }
      } catch {
        issues.push({ level: 'error', message: 'extension.json is not valid JSON' });
      }
    }
  }

  if (contrib.hooks) {
    const hooksPath = join(dir, 'hooks', 'hooks.json');
    if (!existsSync(hooksPath)) {
      issues.push({
        level: 'error',
        message: 'contributions.hooks=true but hooks/hooks.json missing',
      });
    } else {
      try {
        const raw = JSON.parse(readFileSync(hooksPath, 'utf-8')) as {
          hooks?: Record<string, unknown>;
        };
        const knownEvents = [
          'PreToolUse',
          'PostToolUse',
          'SessionStart',
          'SessionEnd',
          'Stop',
          'UserPromptSubmit',
          'SubagentStart',
          'SubagentStop',
        ];
        const hasAny =
          raw.hooks &&
          knownEvents.some((k) => {
            const v = raw.hooks?.[k];
            return Array.isArray(v) && v.length > 0;
          });
        if (!hasAny) {
          issues.push({
            level: 'warning',
            message:
              'hooks/hooks.json has no known hook entries (Pre/PostToolUse, Session*, Stop, UserPromptSubmit, Subagent*)',
          });
        }
      } catch {
        issues.push({ level: 'error', message: 'hooks/hooks.json is not valid JSON' });
      }
    }
  }

  if (!contrib.extension && !contrib.hooks && !(contrib.sidePanels?.length)) {
    issues.push({
      level: 'warning',
      message: 'pack declares no contributions (sidePanels/extension/hooks)',
    });
  }

  const ok = !issues.some((i) => i.level === 'error');
  return { ok, issues, packId: manifest.id };
}
