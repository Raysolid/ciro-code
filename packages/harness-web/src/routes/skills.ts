import type { Hono } from 'hono';
import {
  allowModelInvoke,
  loadEffectiveConfig,
  patchProjectSkillConfig,
} from '@ciro-code/harness-core';
import type { AppContext } from '../app-context.js';

function skillListItem(
  s: {
    name: string;
    description?: string;
    path: string;
    source: 'global' | 'project';
    triggers: string[];
    requiresMcp: string[];
    disableModelInvocation: boolean;
  },
  modelInvocation: Record<string, boolean>,
) {
  return {
    name: s.name,
    description: s.description,
    path: s.path,
    source: s.source,
    triggers: s.triggers,
    requiresMcp: s.requiresMcp,
    disableModelInvocation: s.disableModelInvocation,
    allowModelInvoke: allowModelInvoke(s, modelInvocation),
  };
}

export function registerSkillsRoutes(app: Hono, ctx: AppContext): void {
  const { config, runtime, services } = ctx;

  app.get('/api/v1/skills', (c) => {
    const skillCfg = config.skill;
    return c.json({
      items: services.skillRegistry.reload().map((s) =>
        skillListItem(s, skillCfg.modelInvocation),
      ),
      maxInjectTokens: skillCfg.maxInjectTokens,
      autoInvoke: skillCfg.autoInvoke,
      catalogMaxTokens: skillCfg.catalogMaxTokens,
      modelInvocation: skillCfg.modelInvocation,
    });
  });

  app.get('/api/v1/skills/:name', (c) => {
    const name = decodeURIComponent(c.req.param('name'));
    const item = services.skillRegistry.readRaw(name);
    if (!item) return c.json({ error: 'Skill not found' }, 404);
    const skillCfg = config.skill;
    return c.json({
      ...skillListItem(item.meta, skillCfg.modelInvocation),
      body: item.raw,
    });
  });

  app.put('/api/v1/skills/:name', async (c) => {
    const name = decodeURIComponent(c.req.param('name'));
    const body = (await c.req.json().catch(() => ({}))) as { body?: string };
    if (typeof body.body !== 'string') {
      return c.json({ error: 'body must be a string' }, 400);
    }
    try {
      const meta = services.skillRegistry.writeRaw(name, body.body);
      return c.json(skillListItem(meta, config.skill.modelInvocation));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const status = msg.includes('not found') ? 404 : 400;
      return c.json({ error: msg }, status);
    }
  });

  /** 窄写：skill.autoInvoke / catalogMaxTokens / modelInvocation → 项目 `.ciro/config.yaml` */
  app.put('/api/v1/config/skill', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      autoInvoke?: boolean;
      catalogMaxTokens?: number;
      modelInvocation?: Record<string, boolean | null>;
    };
    if (body.autoInvoke !== undefined && typeof body.autoInvoke !== 'boolean') {
      return c.json({ error: 'autoInvoke must be boolean' }, 400);
    }
    if (
      body.catalogMaxTokens !== undefined &&
      (!Number.isFinite(body.catalogMaxTokens) || body.catalogMaxTokens <= 0)
    ) {
      return c.json({ error: 'catalogMaxTokens must be > 0' }, 400);
    }
    try {
      const patched = patchProjectSkillConfig(config.workspace, {
        autoInvoke: body.autoInvoke,
        catalogMaxTokens: body.catalogMaxTokens,
        modelInvocation: body.modelInvocation,
      });
      const nextInvocation = { ...config.skill.modelInvocation };
      if (body.modelInvocation) {
        for (const [k, v] of Object.entries(body.modelInvocation)) {
          if (v === null) delete nextInvocation[k];
          else nextInvocation[k] = v;
        }
      }
      const nextSkill = {
        ...config.skill,
        ...(body.autoInvoke !== undefined ? { autoInvoke: body.autoInvoke } : {}),
        ...(body.catalogMaxTokens !== undefined
          ? { catalogMaxTokens: Math.floor(body.catalogMaxTokens) }
          : {}),
        modelInvocation: nextInvocation,
      };
      config.skill = nextSkill;
      runtime.applySkillConfig?.(nextSkill);
      const effective = loadEffectiveConfig({ workspace: config.workspace });
      return c.json({
        ok: true,
        autoInvoke: nextSkill.autoInvoke,
        catalogMaxTokens: nextSkill.catalogMaxTokens,
        modelInvocation: nextSkill.modelInvocation,
        path: patched.path,
        source: effective.sources.skill,
        appliesOn: 'next_send',
      });
    } catch (e) {
      return c.json(
        { error: e instanceof Error ? e.message : 'Failed to patch skill config' },
        500,
      );
    }
  });
}
