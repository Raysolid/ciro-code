import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_INJECT_TOKENS } from '@ciro-code/harness-shared';
import {
  globalSkillsDir,
  legacyGlobalSkillsDir,
  legacyProjectSkillsDir,
  projectSkillsDir,
} from '../paths/product-paths.js';

export interface SkillMeta {
  name: string;
  description?: string;
  path: string;
  source: 'global' | 'project';
  triggers: string[];
  /** 注入前须全部在会话启用 MCP 集合中 */
  requiresMcp: string[];
  /** frontmatter `disable-model-invocation`；被 config.modelInvocation 覆盖 */
  disableModelInvocation: boolean;
}

export interface SkillRegistryOptions {
  workspace: string;
  maxInjectTokens?: number;
}

function tokenHit(message: string, needle: string): boolean {
  if (!needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[\\s])${escaped}(?=$|[\\s.,;:!?])`).test(message);
}

function parseYamlStringList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

function parseFrontmatterBool(raw: string | undefined): boolean | undefined {
  if (raw === undefined) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'true' || v === 'yes' || v === '1') return true;
  if (v === 'false' || v === 'no' || v === '0') return false;
  return undefined;
}

function parseFrontmatter(content: string): {
  name?: string;
  description?: string;
  triggers: string[];
  requiresMcp: string[];
  disableModelInvocation: boolean;
} {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    return { triggers: [], requiresMcp: [], disableModelInvocation: false };
  }
  const block = match[1]!;
  const name = block.match(/^name:\s*(.+)$/m)?.[1]?.trim();
  const description = block.match(/^description:\s*(.+)$/m)?.[1]?.trim();
  const triggersRaw = block.match(/^triggers:\s*\[([^\]]*)\]/m)?.[1];
  const requiresMcpRaw = block.match(/^requiresMcp:\s*\[([^\]]*)\]/m)?.[1];
  const disableRaw =
    block.match(/^disable-model-invocation:\s*(.+)$/m)?.[1] ??
    block.match(/^disableModelInvocation:\s*(.+)$/m)?.[1];
  return {
    name,
    description,
    triggers: parseYamlStringList(triggersRaw),
    requiresMcp: parseYamlStringList(requiresMcpRaw),
    disableModelInvocation: parseFrontmatterBool(disableRaw) ?? false,
  };
}

function scanDir(dir: string, source: 'global' | 'project', out: SkillMeta[]): void {
  if (!existsSync(dir)) return;
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const abs = join(dir, name);
    let st;
    try {
      st = statSync(abs);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      const skillMd = join(abs, 'SKILL.md');
      if (existsSync(skillMd)) {
        const content = readFileSync(skillMd, 'utf-8');
        const meta = parseFrontmatter(content);
        out.push({
          name: meta.name ?? name,
          description: meta.description,
          path: skillMd,
          source,
          triggers: meta.triggers,
          requiresMcp: meta.requiresMcp,
          disableModelInvocation: meta.disableModelInvocation,
        });
      }
    } else if (name.endsWith('.md')) {
      const content = readFileSync(abs, 'utf-8');
      const meta = parseFrontmatter(content);
      const skillName = meta.name ?? name.replace(/\.md$/, '');
      out.push({
        name: skillName,
        description: meta.description,
        path: abs,
        source,
        triggers: meta.triggers.length > 0 ? meta.triggers : [`@${skillName}`],
        requiresMcp: meta.requiresMcp,
        disableModelInvocation: meta.disableModelInvocation,
      });
    }
  }
}

export class SkillRegistry {
  readonly maxInjectTokens: number;
  private workspace: string;
  private skills: SkillMeta[] = [];

  constructor(options: SkillRegistryOptions) {
    this.maxInjectTokens = options.maxInjectTokens ?? MAX_INJECT_TOKENS;
    this.workspace = options.workspace;
    this.reload();
  }

  /** 重新扫描磁盘（设置页刷新 / 工作区切换） */
  reload(): SkillMeta[] {
    this.skills = [];
    const globalPrimary = globalSkillsDir();
    const globalLegacy = legacyGlobalSkillsDir();
    scanDir(existsSync(globalPrimary) ? globalPrimary : globalLegacy, 'global', this.skills);
    const projectPrimary = projectSkillsDir(this.workspace);
    const projectLegacy = legacyProjectSkillsDir(this.workspace);
    scanDir(
      existsSync(projectPrimary) ? projectPrimary : projectLegacy,
      'project',
      this.skills,
    );
    return this.list();
  }

  rebind(workspace: string): SkillMeta[] {
    this.workspace = workspace;
    return this.reload();
  }

  list(): SkillMeta[] {
    return [...this.skills];
  }

  /** 从用户消息中匹配 `/${name}` 或自定义 trigger（词边界） */
  matchTriggers(message: string): SkillMeta[] {
    const activated: SkillMeta[] = [];
    for (const skill of this.skills) {
      if (tokenHit(message, `/${skill.name}`)) {
        activated.push(skill);
        continue;
      }
      for (const trigger of skill.triggers) {
        if (tokenHit(message, trigger)) {
          activated.push(skill);
          break;
        }
      }
    }
    return activated;
  }

  findByName(name: string): SkillMeta | undefined {
    const needle = name.trim();
    if (!needle) return undefined;
    return this.skills.find((s) => s.name === needle);
  }

  /** 读取 SKILL.md 全文（含 frontmatter），供设置页编辑 */
  readRaw(name: string): { meta: SkillMeta; raw: string } | null {
    this.reload();
    const meta = this.findByName(name);
    if (!meta) return null;
    try {
      return { meta, raw: readFileSync(meta.path, 'utf-8') };
    } catch {
      return null;
    }
  }

  /** 写回 SKILL.md 全文后重扫；按 path 找回（frontmatter name 可能被改） */
  writeRaw(name: string, raw: string): SkillMeta {
    this.reload();
    const meta = this.findByName(name);
    if (!meta) throw new Error(`Skill not found: ${name}`);
    const path = meta.path;
    const text = raw.endsWith('\n') ? raw : `${raw}\n`;
    writeFileSync(path, text, 'utf-8');
    this.reload();
    const next = this.list().find((s) => s.path === path);
    if (!next) throw new Error(`Skill disappeared after write: ${name}`);
    return next;
  }

  /** 整行 `/name …` 的首段是否为已发现 skill（供 TUI unknown slash 分流） */
  matchesSlashName(raw: string): SkillMeta | undefined {
    const t = raw.trim();
    if (!t.startsWith('/')) return undefined;
    const token = t.slice(1).split(/\s+/)[0] ?? '';
    return this.findByName(token);
  }
}
