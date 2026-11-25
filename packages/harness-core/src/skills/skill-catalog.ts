import type { SkillConfig } from '@ciro-code/harness-shared';
import { roughTokenEstimate } from '../context/token-estimate.js';
import { allowModelInvoke } from './skill-allow.js';
import type { SkillMeta, SkillRegistry } from './skill-registry.js';

export interface SkillCatalogResult {
  injection: string;
  included: SkillMeta[];
  tokenEstimate: number;
  truncated: boolean;
}

/**
 * L1 渐进披露：仅 name + description，受 catalogMaxTokens 与 allowModelInvoke 过滤。
 */
export function assembleSkillCatalogInjection(
  registry: SkillRegistry,
  opts: {
    catalogMaxTokens: number;
    modelInvocation?: SkillConfig['modelInvocation'];
  },
): SkillCatalogResult {
  const budget = Math.max(1, Math.floor(opts.catalogMaxTokens));
  const candidates = registry
    .list()
    .filter((s) => allowModelInvoke(s, opts.modelInvocation));

  const lines: string[] = [];
  const included: SkillMeta[] = [];
  let used = 0;
  let truncated = false;

  for (const skill of candidates) {
    const desc = skill.description?.trim() || '(no description)';
    const line = `- /${skill.name}: ${desc}`;
    const tokens = roughTokenEstimate(line);
    if (used + tokens > budget) {
      truncated = true;
      break;
    }
    lines.push(line);
    included.push(skill);
    used += tokens;
  }

  const injection =
    lines.length > 0
      ? [
          '# Available skills',
          'Use the Skill tool with the skill name to load full instructions when relevant.',
          'Users may also activate a skill by typing /name in the message.',
          '',
          ...lines,
        ].join('\n')
      : '';

  return {
    injection,
    included,
    tokenEstimate: roughTokenEstimate(injection),
    truncated,
  };
}
