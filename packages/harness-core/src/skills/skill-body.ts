import { readFileSync } from 'node:fs';
import { roughTokenEstimate } from '../context/token-estimate.js';
import type { SkillMeta } from './skill-registry.js';

/** 去掉 YAML frontmatter 后的 Skill 正文 */
export function readSkillBody(skill: Pick<SkillMeta, 'path'>): string {
  const body = readFileSync(skill.path, 'utf-8');
  return body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
}

export function formatSkillBodyBlock(skill: SkillMeta, maxTokens?: number): {
  text: string;
  truncated: boolean;
  tokenEstimate: number;
} {
  const content = readSkillBody(skill);
  let block = `## Skill: ${skill.name}\n\n${content}`;
  let truncated = false;
  if (maxTokens !== undefined && maxTokens > 0) {
    const tokens = roughTokenEstimate(block);
    if (tokens > maxTokens) {
      const remainChars = Math.max(80, maxTokens * 4);
      block = block.slice(0, remainChars) + '\n…';
      truncated = true;
    }
  }
  return {
    text: block,
    truncated,
    tokenEstimate: roughTokenEstimate(block),
  };
}
