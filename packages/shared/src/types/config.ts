import type {
  AgentBackend,
  CompactionMode,
  ContextBucketId,
  HarnessMode,
  PermissionPreset,
} from './primitives.js';
import { ASK_TOOLS } from './tools.js';
import {
  DEFAULT_SUBAGENTS_CONFIG,
  type SubagentsConfig,
} from './subagent.js';
import packageJson from '../../package.json' with { type: 'json' };

export type { SubagentsConfig } from './subagent.js';
export { DEFAULT_SUBAGENTS_CONFIG } from './subagent.js';

export interface MemoryConfig {
  storage: 'file' | 'hybrid';
  indexing: 'bm25' | 'embedding' | 'hybrid';
  enableEmbedding: boolean;
  maxMemoryFiles: number;
}

export interface CompactionConfig {
  mode: CompactionMode;
  thresholds: {
    background: number;
    suggest: number;
    required: number;
  };
  maxConsecutiveFailures: number;
}

export interface SessionPersistConfig {
  eventFormat: 'jsonl';
  snapshotInterval: number;
  autoRecover: boolean;
}

export interface SkillConfig {
  maxInjectTokens: number;
  /**
   * 渐进披露：true 时注入 L1 catalog，并注册 Skill 工具供模型加载正文。
   * false（默认）时仅手动 `/${name}` / triggers 注入。
   */
  autoInvoke: boolean;
  /** L1 catalog（name+description）注入上限 */
  catalogMaxTokens: number;
  /**
   * 按 skill 名覆盖「是否允许模型自动选用」。
   * `false` ≡ Cursor `disable-model-invocation`；缺省键表示未覆盖（看 frontmatter）。
   */
  modelInvocation: Record<string, boolean>;
  /** @deprecated 未接线；保留以免破旧 YAML */
  autoActivateByKeyword: boolean;
  /** @deprecated 未接线；保留以免破旧 YAML */
  autoActivateByMode: boolean;
  /**
   * 历史开关；runtime 在 `autoInvoke===true` 时强制注册 Skill 工具。
   * @deprecated 请用 autoInvoke
   */
  enableSkillTool: boolean;
}

export interface ContextUsageUiConfig {
  enabled: boolean;
  style: 'popover' | 'inline-bar';
  showActions: boolean;
}

export interface UiConfig {
  priority: string[];
  contextUsage: ContextUsageUiConfig;
}

/** 全局 shell 解释器覆盖（仅 ~/.ciro/config.yaml；项目 YAML 忽略） */
export interface ShellConfig {
  /** 绝对路径；未设则走固定路径有限探测 */
  path?: string;
  /** 后台命令最长寿命，默认 30 分钟，上限 2 小时 */
  backgroundMaxMs: number;
  /** bash 前台阻塞窗口，默认 30 秒。到点转入后台，不杀进程 */
  defaultBlockUntilMs: number;
}

/** CLI 启动预检（不自动安装） */
export interface UpdatesConfig {
  /** 启动时非阻塞检查；可用 CIRO_NO_AUTO_UPDATE=1 覆盖为关 */
  check: boolean;
  /** npm dist-tag；当前仅 latest（YAML 其它值回落 latest） */
  channel: 'latest';
}

export type WebSearchProviderId = 'brave' | 'tavily' | 'custom';

export type WebSearchCustomAuth = 'bearer' | 'header' | 'query';

/** provider=custom 时的 HTTP 映射 */
export interface WebSearchCustomConfig {
  baseUrl: string;
  method: 'GET' | 'POST';
  auth: WebSearchCustomAuth;
  /** auth=header 时的头名；默认 Authorization */
  authHeader?: string;
  /** GET query / POST JSON 中的查询字段名 */
  queryField: string;
  /** JSON path 到结果数组，如 data.results */
  resultsPath: string;
  titleKey: string;
  urlKey: string;
  snippetKey: string;
}

/** 内核 WebSearch；无可用 Key/绑定则不注册工具 */
export interface WebSearchConfig {
  enabled: boolean;
  provider: WebSearchProviderId;
  maxResults: number;
  custom?: WebSearchCustomConfig;
}

/**
 * Pack `@ciro-code/ext-interpreters` 用户开关。
 * 与运行时探测共同决定是否 registerTool（false → 不注册，省 schema token）。
 */
export interface InterpretersConfig {
  javascript: boolean;
  python: boolean;
}

export interface HarnessConfig {
  workspace: string;
  mode: HarnessMode;
  agentBackend: AgentBackend;
  llm: {
    provider: 'env' | 'openai' | 'deepseek';
    model?: string;
  };
  tools: string[];
  permissions?: {
    preset?: PermissionPreset;
  };
  bind: {
    host: string;
    port: number;
  };
  memory: MemoryConfig;
  compaction: CompactionConfig;
  session: SessionPersistConfig;
  skill: SkillConfig;
  ui: UiConfig;
  /** Phase 4.3 Task / explore */
  subagents: SubagentsConfig;
  /** 全局 shell.path 覆盖；优先级低于 CIRO_SHELL_PATH */
  shell: ShellConfig;
  updates: UpdatesConfig;
  websearch: WebSearchConfig;
  /** ext-interpreters：是否意图启用 JS/Python 工具 */
  interpreters: InterpretersConfig;
  /** 模型上下文窗口（token）；ContextAccountant 用 */
  modelContextLimit: number;
  reservedOutputTokens: number;
}

export const DEFAULT_SHELL_BACKGROUND_MAX_MS = 30 * 60 * 1000;
export const MAX_SHELL_BACKGROUND_MS = 2 * 60 * 60 * 1000;
export const DEFAULT_SHELL_BLOCK_UNTIL_MS = 30_000;

export const DEFAULT_SHELL_CONFIG: ShellConfig = {
  backgroundMaxMs: DEFAULT_SHELL_BACKGROUND_MAX_MS,
  defaultBlockUntilMs: DEFAULT_SHELL_BLOCK_UNTIL_MS,
};

export const DEFAULT_UPDATES_CONFIG: UpdatesConfig = {
  check: true,
  channel: 'latest',
};

export const DEFAULT_WEBSEARCH_CUSTOM: WebSearchCustomConfig = {
  baseUrl: '',
  method: 'POST',
  auth: 'bearer',
  queryField: 'q',
  resultsPath: 'results',
  titleKey: 'title',
  urlKey: 'url',
  snippetKey: 'snippet',
};

export const DEFAULT_WEBSEARCH_CONFIG: WebSearchConfig = {
  enabled: true,
  provider: 'brave',
  maxResults: 8,
};

export const DEFAULT_INTERPRETERS_CONFIG: InterpretersConfig = {
  javascript: true,
  python: true,
};

export const DEFAULT_MEMORY_CONFIG: MemoryConfig = {
  storage: 'file',
  indexing: 'bm25',
  enableEmbedding: false,
  maxMemoryFiles: 50,
};

/** 轻量优先、逐步升级：micro 早触发；full 提前到 85% 给摘要留生成余量 */
export const DEFAULT_COMPACTION_CONFIG: CompactionConfig = {
  mode: 'auto',
  thresholds: {
    background: 0.65,
    suggest: 0.8,
    required: 0.85,
  },
  maxConsecutiveFailures: 3,
};

export const DEFAULT_SESSION_CONFIG: SessionPersistConfig = {
  eventFormat: 'jsonl',
  snapshotInterval: 500,
  autoRecover: true,
};

export const DEFAULT_SKILL_CONFIG: SkillConfig = {
  maxInjectTokens: 8000,
  autoInvoke: false,
  catalogMaxTokens: 2000,
  modelInvocation: {},
  autoActivateByKeyword: true,
  autoActivateByMode: true,
  enableSkillTool: false,
};

export const DEFAULT_UI_CONFIG: UiConfig = {
  priority: ['sessions', 'memory', 'fileTree', 'contextUsage', 'config'],
  contextUsage: {
    enabled: true,
    style: 'popover',
    showActions: true,
  },
};

export const DEFAULT_MODEL_CONTEXT_LIMIT = 128_000;
export const DEFAULT_RESERVED_OUTPUT_TOKENS = 4096;

/** 避开 Windows Hyper-V 排除段（本机常见 2991–3090，3080 会 EACCES） */
export const DEFAULT_PORT = 5280;
export const DEFAULT_HOST = '127.0.0.1';

/** 本包 `package.json` version（契约 / pack engines）；JSON 导入，浏览器/Node 皆可 */
export const HARNESS_VERSION =
  typeof packageJson.version === 'string' && packageJson.version.trim()
    ? packageJson.version.trim()
    : '0.0.0';

/** Skill 注入 token 预算（默认与 skill.maxInjectTokens 对齐） */
export const MAX_INJECT_TOKENS = 8000;

/** Rules 常驻注入截断上限（独立于 Skill 预算） */
export const MAX_RULES_TOKENS = 4000;

export const CONTEXT_BUCKET_LABELS: Record<ContextBucketId, string> = {
  system: 'System',
  tools: 'Tools',
  memory: 'Memory',
  rules: 'Rules',
  skills: 'Skills',
  conversation: 'Conversation',
  summarized: 'Summarized',
  mcp: 'MCP',
  subagents: 'Subagents',
};

/**
 * Context Usage 桶语义色（Web / TUI 共用）。
 * 九色互不重复：灰 / 蓝 / 绿 / 橙 / 黄 / 青 / 紫 / 红 / 天蓝。
 */
export const CONTEXT_BUCKET_COLORS: Record<ContextBucketId, `#${string}`> = {
  system: '#8b949e',
  tools: '#6aa9e8',
  memory: '#6bcb77',
  rules: '#e8a045',
  skills: '#e8c547',
  mcp: '#2dd4bf',
  subagents: '#c084fc',
  summarized: '#e85d5d',
  conversation: '#38bdf8',
};

/** `#rrggbb` → RGB 元组（供 TUI truecolor） */
export function hexToRgb(hex: string): readonly [number, number, number] {
  const h = hex.replace(/^#/, '');
  if (h.length !== 6) return [136, 136, 136];
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ] as const;
}

/** Context Usage token 数展示（Web / TUI 共用） */
export function formatContextTokens(n: number): string {
  if (n >= 100_000) return `${(n / 1000).toFixed(1)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(Math.round(n));
}

function cloneCompaction(base: CompactionConfig): CompactionConfig {
  return {
    ...base,
    thresholds: { ...base.thresholds },
  };
}

function cloneUi(base: UiConfig): UiConfig {
  return {
    priority: [...base.priority],
    contextUsage: { ...base.contextUsage },
  };
}

/** 测试 / 手写配置补齐 Phase 2 默认字段 */
export function createHarnessConfig(
  partial: Partial<HarnessConfig> & Pick<HarnessConfig, 'workspace'>,
): HarnessConfig {
  return {
    workspace: partial.workspace,
    mode: partial.mode ?? 'ask',
    agentBackend: partial.agentBackend ?? 'mock',
    llm: partial.llm ?? { provider: 'env' },
    tools: partial.tools ?? [...ASK_TOOLS],
    permissions: partial.permissions,
    bind: partial.bind ?? { host: DEFAULT_HOST, port: DEFAULT_PORT },
    memory: { ...DEFAULT_MEMORY_CONFIG, ...partial.memory },
    compaction: {
      ...cloneCompaction(DEFAULT_COMPACTION_CONFIG),
      ...partial.compaction,
      thresholds: {
        ...DEFAULT_COMPACTION_CONFIG.thresholds,
        ...partial.compaction?.thresholds,
      },
      maxConsecutiveFailures:
        partial.compaction?.maxConsecutiveFailures ??
        DEFAULT_COMPACTION_CONFIG.maxConsecutiveFailures,
    },
    session: { ...DEFAULT_SESSION_CONFIG, ...partial.session },
    skill: { ...DEFAULT_SKILL_CONFIG, ...partial.skill },
    ui: {
      ...cloneUi(DEFAULT_UI_CONFIG),
      ...partial.ui,
      contextUsage: {
        ...DEFAULT_UI_CONFIG.contextUsage,
        ...partial.ui?.contextUsage,
      },
      priority: partial.ui?.priority ?? [...DEFAULT_UI_CONFIG.priority],
    },
    subagents: { ...DEFAULT_SUBAGENTS_CONFIG, ...partial.subagents },
    shell: { ...DEFAULT_SHELL_CONFIG, ...partial.shell },
    updates: { ...DEFAULT_UPDATES_CONFIG, ...partial.updates },
    websearch: {
      ...DEFAULT_WEBSEARCH_CONFIG,
      ...partial.websearch,
      custom: partial.websearch?.custom
        ? { ...DEFAULT_WEBSEARCH_CUSTOM, ...partial.websearch.custom }
        : partial.websearch?.custom,
    },
    interpreters: {
      ...DEFAULT_INTERPRETERS_CONFIG,
      ...partial.interpreters,
    },
    modelContextLimit: partial.modelContextLimit ?? DEFAULT_MODEL_CONTEXT_LIMIT,
    reservedOutputTokens: partial.reservedOutputTokens ?? DEFAULT_RESERVED_OUTPUT_TOKENS,
  };
}
