import type { SkillConfig } from '@ciro-code/harness-shared';
import type { SkillMeta } from './skill-registry.js';

/**
 * 是否允许模型自动选用（进 L1 catalog / Skill 工具加载）。
 * config.modelInvocation[name] 覆盖 frontmatter.disableModelInvocation；缺省允许。
 * 手动 `/${name}` / triggers 不受此限制。
 */
export function allowModelInvoke(
  skill: Pick<SkillMeta, 'name' | 'disableModelInvocation'>,
  modelInvocation: SkillConfig['modelInvocation'] | undefined,
): boolean {
  const override = modelInvocation?.[skill.name];
  if (typeof override === 'boolean') return override;
  return !skill.disableModelInvocation;
}
