import { FAMILY_CONTEXT_LIMIT_256K } from './types/context-limit.js';
import type {
  ProviderModelEntry,
  ProviderTemplateId,
  ThinkingFormat,
} from './types/provider.js';

export type { ProviderTemplateId };

export type ProviderTemplateGroup = 'labs' | 'aggregators' | 'local' | 'custom';

export const PROVIDER_TEMPLATE_GROUP_ORDER: readonly ProviderTemplateGroup[] = [
  'labs',
  'aggregators',
  'local',
  'custom',
];

export interface ProviderTemplateDef {
  id: ProviderTemplateId;
  /** 英文显示名（UI 可再 i18n） */
  name: string;
  group: ProviderTemplateGroup;
  baseUrl: string;
  thinkingFormat?: ThinkingFormat;
  /** 创建时种子模型（默认均未启用） */
  seedModels?: ProviderModelEntry[];
  /** 允许 loopback（Ollama / LM Studio） */
  allowLoopback?: boolean;
  /** API Key 可选（本地常见） */
  apiKeyOptional?: boolean;
  /** baseUrl 旁 hint（国内/国际双端点等） */
  baseUrlHint?: string;
}

function seed(
  id: string,
  label: string,
  extra?: Partial<ProviderModelEntry>,
): ProviderModelEntry {
  return { id, label, enabled: false, ...extra };
}

export const PROVIDER_TEMPLATES: readonly ProviderTemplateDef[] = [
  // Labs
  {
    id: 'openai',
    name: 'OpenAI',
    group: 'labs',
    baseUrl: 'https://api.openai.com/v1',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    group: 'labs',
    baseUrl: 'https://api.anthropic.com/v1',
  },
  {
    id: 'google',
    name: 'Google Gemini',
    group: 'labs',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    group: 'labs',
    baseUrl: 'https://api.deepseek.com/v1',
    thinkingFormat: 'deepseek',
    seedModels: [
      seed('deepseek-chat', 'DeepSeek Chat', {
        contextLimit: FAMILY_CONTEXT_LIMIT_256K,
      }),
      seed('deepseek-reasoner', 'DeepSeek Reasoner', {
        contextLimit: FAMILY_CONTEXT_LIMIT_256K,
        supportsThinking: true,
      }),
    ],
  },
  {
    id: 'moonshotai',
    name: 'Moonshot / Kimi',
    group: 'labs',
    baseUrl: 'https://api.moonshot.ai/v1',
    seedModels: [seed('kimi-k2.6', 'Kimi K2.6', { supportsThinking: true })],
    baseUrlHint: 'China: https://api.moonshot.cn/v1',
  },
  {
    id: 'alibaba',
    name: 'Alibaba / Qwen',
    group: 'labs',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    thinkingFormat: 'qwen',
    seedModels: [seed('qwen-plus', 'Qwen Plus', { supportsThinking: true })],
    baseUrlHint: 'China: https://dashscope.aliyuncs.com/compatible-mode/v1',
  },
  {
    id: 'xai',
    name: 'xAI',
    group: 'labs',
    baseUrl: 'https://api.x.ai/v1',
  },
  {
    id: 'mistral',
    name: 'Mistral',
    group: 'labs',
    baseUrl: 'https://api.mistral.ai/v1',
  },
  {
    id: 'zai',
    name: 'Z.AI / GLM',
    group: 'labs',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    thinkingFormat: 'zai',
    seedModels: [seed('glm-4.7', 'GLM-4.7', { supportsThinking: true })],
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    group: 'labs',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
  },
  // Aggregators
  {
    id: 'openrouter',
    name: 'OpenRouter',
    group: 'aggregators',
    baseUrl: 'https://openrouter.ai/api/v1',
    thinkingFormat: 'openrouter',
  },
  {
    id: 'groq',
    name: 'Groq',
    group: 'aggregators',
    baseUrl: 'https://api.groq.com/openai/v1',
  },
  {
    id: 'togetherai',
    name: 'Together AI',
    group: 'aggregators',
    baseUrl: 'https://api.together.xyz/v1',
    thinkingFormat: 'together',
  },
  {
    id: 'fireworks-ai',
    name: 'Fireworks',
    group: 'aggregators',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
  },
  {
    id: 'cerebras',
    name: 'Cerebras',
    group: 'aggregators',
    baseUrl: 'https://api.cerebras.ai/v1',
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow',
    group: 'aggregators',
    baseUrl: 'https://api.siliconflow.cn/v1',
  },
  // Local
  {
    id: 'ollama',
    name: 'Ollama',
    group: 'local',
    baseUrl: 'http://127.0.0.1:11434/v1',
    allowLoopback: true,
    apiKeyOptional: true,
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    group: 'local',
    baseUrl: 'http://127.0.0.1:1234/v1',
    allowLoopback: true,
    apiKeyOptional: true,
  },
  // Custom
  {
    id: 'custom',
    name: 'Custom OpenAI-compatible',
    group: 'custom',
    baseUrl: '',
  },
] as const;

const BY_ID = new Map(PROVIDER_TEMPLATES.map((t) => [t.id, t]));

export function getProviderTemplate(id: string | undefined): ProviderTemplateDef | undefined {
  if (!id) return undefined;
  return BY_ID.get(id as ProviderTemplateId);
}
