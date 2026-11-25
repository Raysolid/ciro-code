import { describe, it, expect } from 'vitest';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SkillRegistry } from '@ciro-code/harness-core';
import { DEFAULT_SKILL_CONFIG } from '@ciro-code/harness-shared';
import { createSkillTool } from './skill-tool.js';

function writeSkill(workspace: string, name: string, body: string): void {
  const dir = join(workspace, '.ciro', 'skills', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), body);
}

describe('createSkillTool', () => {
  it('loads body when allowModelInvoke', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'skill-tool-'));
    writeSkill(
      workspace,
      'review',
      `---\nname: review\ndescription: d\n---\n# Review body\n`,
    );
    const skills = new SkillRegistry({ workspace });
    const tool = createSkillTool({
      skills,
      getSkillConfig: () => ({ ...DEFAULT_SKILL_CONFIG, autoInvoke: true }),
      getManualActivatedNames: () => new Set(),
    });
    const result = await tool.execute('tc1', { name: 'review' });
    const text = result.content.map((c) => ('text' in c ? c.text : '')).join('');
    expect(text).toContain('Review body');
  });

  it('rejects manual-only unless manually activated this turn', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'skill-tool-manual-'));
    writeSkill(
      workspace,
      'secret',
      `---\nname: secret\ndescription: d\ndisable-model-invocation: true\n---\n# Secret\n`,
    );
    const skills = new SkillRegistry({ workspace });
    const tool = createSkillTool({
      skills,
      getSkillConfig: () => ({ ...DEFAULT_SKILL_CONFIG, autoInvoke: true }),
      getManualActivatedNames: () => new Set(),
    });
    const denied = await tool.execute('tc1', { name: 'secret' });
    expect(denied.details?.error).toBe(true);

    const allowed = createSkillTool({
      skills,
      getSkillConfig: () => ({ ...DEFAULT_SKILL_CONFIG, autoInvoke: true }),
      getManualActivatedNames: () => new Set(['secret']),
    });
    const ok = await allowed.execute('tc2', { name: 'secret' });
    expect(ok.details?.error).toBe(false);
  });
});
