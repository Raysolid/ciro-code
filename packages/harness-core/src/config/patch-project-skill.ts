import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseDocument } from 'yaml';
import { projectConfigPath } from '../paths/product-paths.js';

export type SkillConfigPatch = {
  autoInvoke?: boolean;
  catalogMaxTokens?: number;
  /** 合并进现有 map；设 `null` 可删除该键（恢复 frontmatter 默认） */
  modelInvocation?: Record<string, boolean | null>;
};

/** 窄写项目 `.ciro/config.yaml` 的 `skill.*`；禁止通用 YAML PATCH */
export function patchProjectSkillConfig(
  workspace: string,
  patch: SkillConfigPatch,
): { path: string; patch: SkillConfigPatch } {
  if (patch.autoInvoke !== undefined && typeof patch.autoInvoke !== 'boolean') {
    throw new Error('autoInvoke must be boolean');
  }
  if (patch.catalogMaxTokens !== undefined) {
    if (!Number.isFinite(patch.catalogMaxTokens) || patch.catalogMaxTokens <= 0) {
      throw new Error('catalogMaxTokens must be > 0');
    }
  }
  const path = projectConfigPath(workspace);
  mkdirSync(dirname(path), { recursive: true });
  const raw = existsSync(path) ? readFileSync(path, 'utf-8') : '';
  const doc = parseDocument(raw || '');

  if (patch.autoInvoke !== undefined) {
    doc.setIn(['skill', 'autoInvoke'], patch.autoInvoke);
  }
  if (patch.catalogMaxTokens !== undefined) {
    doc.setIn(['skill', 'catalogMaxTokens'], Math.floor(patch.catalogMaxTokens));
  }
  if (patch.modelInvocation) {
    for (const [name, value] of Object.entries(patch.modelInvocation)) {
      const key = name.trim();
      if (!key) continue;
      if (value === null) {
        doc.deleteIn(['skill', 'modelInvocation', key]);
      } else {
        doc.setIn(['skill', 'modelInvocation', key], value);
      }
    }
  }

  writeFileSync(path, String(doc), 'utf-8');
  return { path, patch };
}
