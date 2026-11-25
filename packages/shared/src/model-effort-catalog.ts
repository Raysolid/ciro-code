import {
  DEFAULT_THINKING_LEVEL,
  DISPLAY_EFFORT_LEVELS,
  type ThinkingLevel,
  type MenuThinkingLevel,
  clampEffort,
  toMenuThinkingLevel,
} from './types/primitives.js';

export interface ModelEffortProfile {
  supportsThinking: boolean;
  supportEfforts: readonly ThinkingLevel[];
  defaultEffort: ThinkingLevel;
}

const FOUR: readonly ThinkingLevel[] = ['low', 'medium', 'high', 'max'];
const OPENAI_REASONING: readonly ThinkingLevel[] = ['low', 'medium', 'high'];
const CLAUDE_FULL: readonly ThinkingLevel[] = [
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];
const KIMI_STYLE: readonly ThinkingLevel[] = ['low', 'high', 'max'];

interface Rule {
  test: (modelId: string) => boolean;
  profile: ModelEffortProfile;
}

function profile(
  supportEfforts: readonly ThinkingLevel[],
  defaultEffort: ThinkingLevel = DEFAULT_THINKING_LEVEL,
): ModelEffortProfile {
  return {
    supportsThinking: true,
    supportEfforts,
    defaultEffort: clampEffort(defaultEffort, supportEfforts),
  };
}

const RULES: Rule[] = [
  {
    test: (id) => /^(o1|o3|o4)/i.test(id) || /^gpt-5/i.test(id) || /^gpt-6/i.test(id),
    profile: profile(OPENAI_REASONING, 'medium'),
  },
  {
    test: (id) => /claude/i.test(id),
    profile: profile(CLAUDE_FULL, 'medium'),
  },
  {
    test: (id) => /deepseek.*reasoner|reasoner/i.test(id),
    profile: profile(FOUR, 'medium'),
  },
  {
    test: (id) => /kimi|moonshot/i.test(id),
    profile: profile(KIMI_STYLE, 'high'),
  },
  {
    test: (id) => /qwen|qwq/i.test(id),
    profile: profile(FOUR, 'medium'),
  },
  {
    test: (id) => /glm|zhipu/i.test(id),
    profile: profile(FOUR, 'medium'),
  },
  {
    test: (id) => /grok/i.test(id),
    profile: profile(FOUR, 'medium'),
  },
];

/** 按 model id 启发式匹配；未命中返回 null（由调用方决定是否按 supportsThinking 回落四档） */
export function lookupModelEffortProfile(modelId: string): ModelEffortProfile | null {
  const id = modelId.trim();
  if (!id) return null;
  for (const rule of RULES) {
    if (rule.test(id)) return rule.profile;
  }
  return null;
}

/**
 * 解析模型努力画像。
 * - catalog 命中优先
 * - 否则若 supportsThinking → 默认四档
 * - 否则无思考
 */
export function resolveModelEffortProfile(input: {
  modelId: string;
  supportsThinking?: boolean;
  supportEfforts?: readonly ThinkingLevel[];
  defaultEffort?: ThinkingLevel;
}): ModelEffortProfile | null {
  if (input.supportEfforts?.length) {
    const efforts = input.supportEfforts.filter((e) => e !== 'off');
    if (efforts.length === 0) return null;
    return {
      supportsThinking: true,
      supportEfforts: efforts,
      defaultEffort: clampEffort(
        input.defaultEffort ?? DEFAULT_THINKING_LEVEL,
        efforts,
      ),
    };
  }

  const hit = lookupModelEffortProfile(input.modelId);
  if (hit) return hit;

  if (input.supportsThinking) {
    return profile(FOUR, input.defaultEffort ?? DEFAULT_THINKING_LEVEL);
  }
  return null;
}

/** 菜单可展示档：profile ∩ DISPLAY_EFFORT_LEVELS */
export function menuEffortsForModel(input: {
  modelId: string;
  supportsThinking?: boolean;
  supportEfforts?: readonly ThinkingLevel[];
  defaultEffort?: ThinkingLevel;
}): MenuThinkingLevel[] {
  const p = resolveModelEffortProfile(input);
  if (!p) return [];
  return DISPLAY_EFFORT_LEVELS.filter((l) =>
    p.supportEfforts.includes(l),
  ) as MenuThinkingLevel[];
}

/** 换模时：旧档若仍支持则保留，否则落到新模型 default（不做 clamp） */
export function resolveEffortOnModelChange(
  previous: ThinkingLevel | undefined,
  nextModel: {
    modelId: string;
    supportsThinking?: boolean;
    supportEfforts?: readonly ThinkingLevel[];
    defaultEffort?: ThinkingLevel;
  },
): ThinkingLevel | undefined {
  const p = resolveModelEffortProfile(nextModel);
  if (!p) return undefined;
  if (previous && previous !== 'off' && p.supportEfforts.includes(previous)) {
    return previous;
  }
  return p.defaultEffort;
}

/** 仅填充缺失字段；不覆盖用户已存值 */
export function applyEffortCatalogToModel<
  T extends {
    id: string;
    supportsThinking?: boolean;
    supportEfforts?: ThinkingLevel[];
    defaultEffort?: ThinkingLevel;
  },
>(model: T): T {
  const hit = lookupModelEffortProfile(model.id);
  if (!hit && !model.supportsThinking) return model;

  const next = { ...model };
  if (hit) {
    if (next.supportsThinking === undefined) next.supportsThinking = true;
    if (!next.supportEfforts?.length) next.supportEfforts = [...hit.supportEfforts];
    if (next.defaultEffort === undefined) next.defaultEffort = hit.defaultEffort;
  } else if (next.supportsThinking) {
    if (!next.supportEfforts?.length) next.supportEfforts = [...FOUR];
    if (next.defaultEffort === undefined) {
      next.defaultEffort = toMenuThinkingLevel(DEFAULT_THINKING_LEVEL);
    }
  }
  return next;
}
