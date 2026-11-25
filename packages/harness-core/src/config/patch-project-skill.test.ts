import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { patchProjectSkillConfig } from './patch-project-skill.js';
import { projectConfigPath } from '../paths/product-paths.js';

describe('patchProjectSkillConfig', () => {
  let workspace: string;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'harness-skill-cfg-'));
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  it('writes autoInvoke and modelInvocation into project config', () => {
    const { path } = patchProjectSkillConfig(workspace, {
      autoInvoke: true,
      catalogMaxTokens: 1500,
      modelInvocation: { review: false },
    });
    expect(path).toBe(projectConfigPath(workspace));
    const raw = readFileSync(path, 'utf-8');
    expect(raw).toContain('autoInvoke: true');
    expect(raw).toContain('catalogMaxTokens: 1500');
    expect(raw).toContain('review: false');
  });

  it('deletes modelInvocation key when null', () => {
    patchProjectSkillConfig(workspace, { modelInvocation: { review: false } });
    patchProjectSkillConfig(workspace, { modelInvocation: { review: null } });
    const raw = readFileSync(projectConfigPath(workspace), 'utf-8');
    expect(raw).not.toMatch(/review:\s*false/);
  });
});
