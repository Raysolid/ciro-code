import { Type } from 'typebox';
import { defineTool } from '@earendil-works/pi-coding-agent';
import {
  allowModelInvoke,
  formatSkillBodyBlock,
  isPolicyBlocked,
  policyBlockMessage,
  type SkillRegistry,
  type ToolPolicyGate,
} from '@ciro-code/harness-core';
import type { SkillConfig } from '@ciro-code/harness-shared';

export interface SkillToolContext {
  skills: SkillRegistry;
  getSkillConfig: () => SkillConfig;
  /** 本轮用户消息已手动触发的 skill 名（可加载即使 allowModelInvoke=false） */
  getManualActivatedNames: () => ReadonlySet<string>;
  gate?: ToolPolicyGate;
}

function fail(text: string) {
  return {
    content: [{ type: 'text' as const, text }],
    details: { error: true },
  };
}

export function createSkillTool(ctx: SkillToolContext) {
  return defineTool({
    name: 'Skill',
    label: 'Skill',
    description:
      'Load full instructions for an available skill by name. Prefer skills listed in the Available skills catalog when they match the task. Users may also activate skills with /name in their message.',
    parameters: Type.Object({
      name: Type.String({ description: 'Skill name (without leading slash)' }),
    }),
    execute: async (_toolCallId, params) => {
      try {
        if (ctx.gate) {
          const decision = await ctx.gate(
            'Skill',
            params as unknown as Record<string, unknown>,
          );
          if (isPolicyBlocked(decision)) return fail(policyBlockMessage(decision));
        }
        const name = String(params.name ?? '').trim().replace(/^\//, '');
        if (!name) return fail('Error: skill name is required');
        const skill = ctx.skills.findByName(name);
        if (!skill) {
          const known = ctx.skills
            .list()
            .map((s) => s.name)
            .slice(0, 20)
            .join(', ');
          return fail(
            `Error: unknown skill "${name}".${known ? ` Known: ${known}` : ''}`,
          );
        }
        const cfg = ctx.getSkillConfig();
        const manual = ctx.getManualActivatedNames().has(skill.name);
        if (!manual && !allowModelInvoke(skill, cfg.modelInvocation)) {
          return fail(
            `Error: skill "${skill.name}" is manual-only (disable-model-invocation). Ask the user to type /${skill.name}.`,
          );
        }
        const { text, truncated } = formatSkillBodyBlock(skill, cfg.maxInjectTokens);
        return {
          content: [{ type: 'text' as const, text }],
          details: { error: false, skill: skill.name, truncated },
        };
      } catch (err) {
        return fail(`Error: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  });
}
