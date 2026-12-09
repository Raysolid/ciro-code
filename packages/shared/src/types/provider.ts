import type { ModelRef, ThinkingLevel } from './primitives.js';

export type ProviderApiFormat = 'openai-chat-completions';

export type ProviderAuthType = 'bearer';

/** 与 models.dev / OpenCode 常见 id 对齐的精选模板（非全量） */
export type ProviderTemplateId =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'deepseek'
  | 'moonshotai'
  | 'alibaba'
  | 'xai'
  | 'mistral'
  | 'zai'
  | 'nvidia'
  | 'openrouter'
  | 'groq'
  | 'togetherai'
  | 'fireworks-ai'
  | 'cerebras'
  | 'siliconflow'
  | 'ollama'
  | 'lmstudio'
  | 'custom';

/** 对齐 Pi Model.compat.thinkingFormat */
export type ThinkingFormat =
  | 'openai'
  | 'openrouter'
  | 'together'
  | 'baseten'
  | 'deepseek'
  | 'zai'
  | 'qwen'
  | 'chat-template'
  | 'qwen-chat-template'
  | 'string-thinking'
  | 'ant-ling';

export interface ProviderModelEntry {
  /** 请求用真实 model 字符串 */
  id: string;
  /** 显示名 */
  label: string;
  /** 仅 true → 输入条可见 */
  enabled: boolean;
  /** 用户可编辑的默认上下文窗口 */
  contextLimit?: number;
  /** 拉模 API 返回的官方上限；Max 开且有此值时才抬有效上下文 */
  apiMaxContext?: number;
  supportsThinking?: boolean;
  /** 仅 true → Composer 可粘贴/附加图片 */
  supportsVision?: boolean;
  /** 该模型接受的思考强度档 */
  supportEfforts?: ThinkingLevel[];
  /** 模型默认思考强度（无 session 覆盖时） */
  defaultEffort?: ThinkingLevel;
}

export interface ProviderPreset {
  id: string;
  name: string;
  enabled: boolean;
  baseUrl: string;
  fullUrl: boolean;
  apiFormat: ProviderApiFormat;
  auth: { type: ProviderAuthType };
  models: ProviderModelEntry[];
  fetchedAt?: string;
  /** 创建时选用的模板 id（可选） */
  template?: ProviderTemplateId;
  /** Pi compat.thinkingFormat；创建时由模板写入 */
  thinkingFormat?: ThinkingFormat;
  /** 允许 loopback baseUrl（Ollama / LM Studio） */
  allowLoopback?: boolean;
}

/** 落盘 providers.json（不含 apiKey） */
export interface ProvidersFile {
  providers: ProviderPreset[];
  defaultModelRef?: ModelRef | null;
}

/** GET API：密钥仅 mask，永不返回明文 */
export interface ProviderPresetMasked extends ProviderPreset {
  hasApiKey: boolean;
  apiKeyMask: string | null;
}

export interface ProvidersListResponse {
  providers: ProviderPresetMasked[];
  defaultModelRef: ModelRef | null;
  guidance: {
    hasEnvApiKey: boolean;
    hasProviderApiKey: boolean;
    canImportFromEnv: boolean;
    message?: string;
  };
}

export interface CreateProviderRequest {
  name: string;
  enabled?: boolean;
  baseUrl: string;
  fullUrl?: boolean;
  apiFormat?: ProviderApiFormat;
  auth?: { type: ProviderAuthType };
  apiKey?: string;
  models?: ProviderModelEntry[];
  /** 可选模板预填（不强制） */
  template?: ProviderTemplateId;
  /** 省略则用模板默认；`null` 表示不用（Pi 默认 openai） */
  thinkingFormat?: ThinkingFormat | null;
  allowLoopback?: boolean;
}

export interface UpdateProviderRequest {
  name?: string;
  enabled?: boolean;
  baseUrl?: string;
  fullUrl?: boolean;
  apiFormat?: ProviderApiFormat;
  auth?: { type: ProviderAuthType };
  /** 省略则保留原 Key；空字符串清除 */
  apiKey?: string;
  models?: ProviderModelEntry[];
  thinkingFormat?: ThinkingFormat | null;
  allowLoopback?: boolean;
}

export interface ProviderTestResult {
  ok: boolean;
  status?: number;
  message: string;
  latencyMs?: number;
}

/** GET /models/available：输入条用，仅已启用模型按 Provider 分组 */
export interface AvailableModelItem {
  id: string;
  label: string;
  contextLimit?: number;
  apiMaxContext?: number;
  supportsThinking?: boolean;
  supportsVision?: boolean;
  supportEfforts?: ThinkingLevel[];
  defaultEffort?: ThinkingLevel;
}

export interface AvailableModelGroup {
  providerId: string;
  providerName: string;
  models: AvailableModelItem[];
}

export interface AvailableModelsResponse {
  groups: AvailableModelGroup[];
  defaultModelRef: ModelRef | null;
}

export interface FetchModelsResult {
  provider: ProviderPresetMasked;
  added: number;
  total: number;
}

export interface ModelChangedPayload {
  modelRef: ModelRef | null;
  previousModelRef?: ModelRef | null;
}
