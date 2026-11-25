import { describe, it, expect } from 'vitest';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SkillRegistry } from './skill-registry.js';
import { assembleSkillCatalogInjection } from './skill-catalog.js';
import { allowModelInvoke } from './skill-allow.js';

function writeSkill(
  workspace: string,
  name: string,
  frontmatter: string,
): void {
  const skillDir = join(workspace, '.ciro', 'skills', name);
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(join(skillDir, 'SKILL.md'), frontmatter);
}

describe('allowModelInvoke', () => {
  it('prefers config override over frontmatter', () => {
    expect(
      allowModelInvoke(
        { name: 'a', disableModelInvocation: true },
        { a: true },
      ),
    ).toBe(true);
    expect(
      allowModelInvoke(
        { name: 'a', disableModelInvocation: false },
        { a: false },
      ),
    ).toBe(false);
    expect(
      allowModelInvoke({ name: 'a', disableModelInvocation: true }, {}),
    ).toBe(false);
  });
});

describe('assembleSkillCatalogInjection', () => {
  it('includes only allowModelInvoke skills and respects budget', () => {
    const workspace = mkdtempSync(join(tmpdir(), 'harness-catalog-'));
    writeSkill(
      workspace,
      'review',
      `---\nname: review\ndescription: code review helper\n---\n# Review\n`,
    );
    writeSkill(
      workspace,
      'secret',
      `---\nname: secret\ndescription: hush\ndisable-model-invocation: true\n---\n# Secret\n`,
    );
    const registry = new SkillRegistry({ workspace });
    const cat = assembleSkillCatalogInjection(registry, {
      catalogMaxTokens: 2000,
      modelInvocation: {},
    });
    expect(cat.injection).toContain('/review');
    expect(cat.injection).not.toContain('/secret');
    expect(cat.included.map((s) => s.name)).toEqual(['review']);
  });

  it('honors modelInvocation false override', () => {
    const workspace = mkdtempSync(join(tmpdir(), 'harness-catalog-ov-'));
    writeSkill(
      workspace,
      'review',
      `---\nname: review\ndescription: code review\n---\n# Review\n`,
    );
    const registry = new SkillRegistry({ workspace });
    const cat = assembleSkillCatalogInjection(registry, {
      catalogMaxTokens: 2000,
      modelInvocation: { review: false },
    });
    expect(cat.injection).toBe('');
  });
});

describe('SkillRegistry frontmatter disable-model-invocation', () => {
  it('parses disable-model-invocation', () => {
    const workspace = mkdtempSync(join(tmpdir(), 'harness-skill-dmi-'));
    writeSkill(
      workspace,
      'manual',
      `---\nname: manual\ndescription: only slash\ndisable-model-invocation: true\n---\n# Manual\n`,
    );
    const registry = new SkillRegistry({ workspace });
    expect(registry.findByName('manual')?.disableModelInvocation).toBe(true);
    expect(registry.matchesSlashName('/manual please')?.name).toBe('manual');
  });
});
