import type { WebSearchConfig } from '@ciro-code/harness-shared';
import {
  createAdapterForConfig,
  type WebSearchAdapter,
  type WebSearchHit,
} from './adapters.js';
import { getWebSearchApiKey, maskApiKey, webSearchKeyStatus } from './websearch-keys.js';

export interface WebSearchBinding {
  config: WebSearchConfig;
  apiKey: string;
  adapter: WebSearchAdapter;
  apiKeyMask: string | null;
}

export type ResolveWebSearchResult =
  | { ok: true; binding: WebSearchBinding }
  | { ok: false; reason: string };

/**
 * enabled + 有 Key（custom 还需 baseUrl）才成功。
 */
export function resolveWebSearchBinding(
  config: WebSearchConfig,
  opts?: {
    keysPath?: string;
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
  },
): ResolveWebSearchResult {
  if (config.enabled === false) {
    return { ok: false, reason: 'websearch.enabled is false' };
  }
  if (config.provider === 'custom') {
    if (!config.custom?.baseUrl?.trim()) {
      return { ok: false, reason: 'websearch.custom.baseUrl is required' };
    }
  }
  const apiKey = getWebSearchApiKey(config.provider, {
    keysPath: opts?.keysPath,
    env: opts?.env,
  });
  if (!apiKey) {
    return {
      ok: false,
      reason: `No API key for provider=${config.provider}`,
    };
  }
  try {
    const adapter = createAdapterForConfig(config, apiKey, {
      fetchImpl: opts?.fetchImpl,
    });
    return {
      ok: true,
      binding: {
        config,
        apiKey,
        adapter,
        apiKeyMask: maskApiKey(apiKey),
      },
    };
  } catch (e) {
    return {
      ok: false,
      reason: e instanceof Error ? e.message : String(e),
    };
  }
}

export function isWebSearchAvailable(
  config: WebSearchConfig,
  opts?: { keysPath?: string; env?: NodeJS.ProcessEnv },
): boolean {
  return resolveWebSearchBinding(config, opts).ok;
}

export async function probeWebSearch(
  config: WebSearchConfig,
  opts?: {
    keysPath?: string;
    env?: NodeJS.ProcessEnv;
    fetchImpl?: typeof fetch;
    query?: string;
  },
): Promise<
  | { ok: true; hitCount: number; sample?: WebSearchHit; apiKeyMask: string | null }
  | { ok: false; error: string; apiKeyMask: string | null }
> {
  const status = webSearchKeyStatus(config.provider, opts);
  // 测连通只校验 Key/适配器，不依赖「启用」开关（开关只控制是否向模型暴露工具）
  const resolved = resolveWebSearchBinding({ ...config, enabled: true }, opts);
  if (!resolved.ok) {
    return { ok: false, error: resolved.reason, apiKeyMask: status.apiKeyMask };
  }
  try {
    const hits = await resolved.binding.adapter.search(opts?.query ?? 'ciro code', 3);
    return {
      ok: true,
      hitCount: hits.length,
      sample: hits[0],
      apiKeyMask: resolved.binding.apiKeyMask,
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      apiKeyMask: resolved.binding.apiKeyMask,
    };
  }
}
