/** SSE 信封（流式事件统一外壳） */
export interface SseEnvelope<T = unknown> {
  type: string;
  ts: number;
  conversationId?: string;
  messageId?: string;
  payload: T;
  /** O3：TurnHub 缓冲下标；缺省兼容旧客户端 */
  seq?: number;
}

export type HarnessMode = 'ask' | 'plan' | 'agent' | 'debug';

const HARNESS_MODE_SET: ReadonlySet<HarnessMode> = new Set([
  'ask',
  'plan',
  'agent',
  'debug',
]);

export function isHarnessMode(value: unknown): value is HarnessMode {
  return typeof value === 'string' && HARNESS_MODE_SET.has(value as HarnessMode);
}

/** 无 fallback：非法值 → undefined；有 fallback：非法值 → fallback */
export function asHarnessMode(value: unknown): HarnessMode | undefined;
export function asHarnessMode(value: unknown, fallback: HarnessMode): HarnessMode;
export function asHarnessMode(
  value: unknown,
  fallback?: HarnessMode,
): HarnessMode | undefined {
  return isHarnessMode(value) ? value : fallback;
}

export type AgentBackend = 'pi' | 'mock';

export type PermissionPreset =
  | 'workspace-readonly'
  | 'workspace-write'
  | 'plan-readonly'
  | 'debug-instrument';

export type CompactionMode = 'auto' | 'ask' | 'manual';

export type ContextBucketId =
  | 'system'
  | 'tools'
  | 'memory'
  | 'rules'
  | 'skills'
  | 'conversation'
  | 'summarized'
  | 'mcp'
  | 'subagents';

export type ContextUrgency = 'none' | 'background' | 'suggest' | 'required';

/** Phase 3：session / 全局默认模型引用（与 Mode 正交） */
export interface ModelRef {
  providerId: string;
  modelId: string;
}

/** 对齐 Pi ThinkingLevel 字面量（Pi setThinkingLevel 可接受全集） */
export type ThinkingLevel =
  | 'off'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';

/**
 * 菜单可展示档（去掉 off）。
 * 具体模型可用子集由 supportEfforts 裁剪；未知思考模型回落四档。
 */
export type MenuThinkingLevel =
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';

/** @deprecated 兼容旧名：默认四档回落集 */
export type LegacyMenuThinkingLevel = 'low' | 'medium' | 'high' | 'max';

export const DISPLAY_EFFORT_LEVELS: readonly MenuThinkingLevel[] = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;

/** 未知思考模型 / 无 catalog 时的默认菜单档 */
export const MENU_THINKING_LEVELS: readonly LegacyMenuThinkingLevel[] = [
  'low',
  'medium',
  'high',
  'max',
] as const;

export const DEFAULT_THINKING_LEVEL: MenuThinkingLevel = 'medium';

export const EFFORT_RANK: Record<ThinkingLevel, number> = {
  off: 0,
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4,
  xhigh: 5,
  max: 6,
};

const MENU_SET: ReadonlySet<string> = new Set(DISPLAY_EFFORT_LEVELS);

export function isMenuThinkingLevel(value: unknown): value is MenuThinkingLevel {
  return typeof value === 'string' && MENU_SET.has(value);
}

/**
 * 将请求档裁剪到 supportEfforts：命中原样返回；否则向下就近到最高 ≤ 请求档。
 * supportEfforts 为空时回落 DEFAULT。
 */
export function clampEffort(
  level: ThinkingLevel | undefined,
  supportEfforts: readonly ThinkingLevel[] | undefined,
): ThinkingLevel {
  const efforts = (supportEfforts ?? []).filter((e) => e !== 'off');
  if (efforts.length === 0) {
    return toMenuThinkingLevel(level);
  }
  const sorted = [...efforts].sort((a, b) => EFFORT_RANK[a] - EFFORT_RANK[b]);
  if (!level || level === 'off') {
    return sorted.includes(DEFAULT_THINKING_LEVEL)
      ? DEFAULT_THINKING_LEVEL
      : sorted[Math.floor((sorted.length - 1) / 2)]!;
  }
  if (sorted.includes(level)) return level;
  const rank = EFFORT_RANK[level];
  let best: ThinkingLevel | undefined;
  for (const e of sorted) {
    if (EFFORT_RANK[e] <= rank) best = e;
  }
  return best ?? sorted[0]!;
}

/** 将任意 ThinkingLevel 归一到可展示菜单档（无 supportEfforts 时） */
export function toMenuThinkingLevel(level: ThinkingLevel | undefined): MenuThinkingLevel {
  if (level && isMenuThinkingLevel(level)) return level;
  if (level === 'off' || level === undefined) return DEFAULT_THINKING_LEVEL;
  return DEFAULT_THINKING_LEVEL;
}
