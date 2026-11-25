import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isMap, parseDocument } from 'yaml';
import type {
  WebSearchConfig,
  WebSearchCustomConfig,
  WebSearchProviderId,
} from '@ciro-code/harness-shared';
import {
  DEFAULT_WEBSEARCH_CONFIG,
  DEFAULT_WEBSEARCH_CUSTOM,
} from '@ciro-code/harness-shared';
import { globalConfigPath } from '../paths/product-paths.js';
import { setWebSearchApiKey, webSearchKeyStatus } from '../websearch/websearch-keys.js';

export interface WebSearchConfigPatch {
  enabled?: boolean;
  provider?: WebSearchProviderId;
  maxResults?: number;
  custom?: Partial<WebSearchCustomConfig> | null;
  /** 明文 Key；空串清除 credentials 中该 provider */
  apiKey?: string | null;
}

export interface WebSearchPublicView {
  enabled: boolean;
  provider: WebSearchProviderId;
  maxResults: number;
  custom?: WebSearchCustomConfig;
  hasApiKey: boolean;
  apiKeyMask: string | null;
  fromEnv: boolean;
  available: boolean;
}

function readWebsearchFromDoc(configPath: string): Partial<WebSearchConfig> {
  if (!existsSync(configPath)) return {};
  try {
    const doc = parseDocument(readFileSync(configPath, 'utf-8'));
    const raw = doc.get('websearch');
    if (!raw || !isMap(raw)) return {};
    return (raw.toJSON() as Partial<WebSearchConfig>) ?? {};
  } catch {
    return {};
  }
}

export function getWebSearchPublicView(
  effective: WebSearchConfig,
): WebSearchPublicView {
  const status = webSearchKeyStatus(effective.provider);
  const available =
    effective.enabled !== false &&
    status.hasApiKey &&
    (effective.provider !== 'custom' || Boolean(effective.custom?.baseUrl?.trim()));
  return {
    enabled: effective.enabled !== false,
    provider: effective.provider,
    maxResults: effective.maxResults,
    custom: effective.custom,
    hasApiKey: status.hasApiKey,
    apiKeyMask: status.apiKeyMask,
    fromEnv: status.fromEnv,
    available,
  };
}

/**
 * 窄写全局 config.yaml 的 websearch + 可选 credentials key。
 */
export function patchGlobalWebSearch(
  patch: WebSearchConfigPatch,
): { configPath: string; view: WebSearchPublicView } {
  const configPath = globalConfigPath();
  mkdirSync(dirname(configPath), { recursive: true });
  const raw = existsSync(configPath) ? readFileSync(configPath, 'utf-8') : '';
  const doc = parseDocument(raw || '');
  const prev = readWebsearchFromDoc(configPath);

  const provider =
    patch.provider ??
    (prev.provider as WebSearchProviderId | undefined) ??
    DEFAULT_WEBSEARCH_CONFIG.provider;
  const enabled =
    typeof patch.enabled === 'boolean'
      ? patch.enabled
      : typeof prev.enabled === 'boolean'
        ? prev.enabled
        : DEFAULT_WEBSEARCH_CONFIG.enabled;
  const maxResults =
    typeof patch.maxResults === 'number' && patch.maxResults > 0
      ? Math.min(20, Math.floor(patch.maxResults))
      : typeof prev.maxResults === 'number'
        ? prev.maxResults
        : DEFAULT_WEBSEARCH_CONFIG.maxResults;

  doc.setIn(['websearch', 'enabled'], enabled);
  doc.setIn(['websearch', 'provider'], provider);
  doc.setIn(['websearch', 'maxResults'], maxResults);

  if (patch.custom === null) {
    doc.deleteIn(['websearch', 'custom']);
  } else if (patch.custom || provider === 'custom') {
    const merged: WebSearchCustomConfig = {
      ...DEFAULT_WEBSEARCH_CUSTOM,
      ...(prev.custom ?? {}),
      ...(patch.custom ?? {}),
    };
    doc.setIn(['websearch', 'custom'], merged);
  }

  writeFileSync(configPath, String(doc), 'utf-8');

  if (patch.apiKey !== undefined) {
    setWebSearchApiKey(provider, patch.apiKey);
  }

  const effective: WebSearchConfig = {
    enabled,
    provider,
    maxResults,
    custom:
      provider === 'custom'
        ? {
            ...DEFAULT_WEBSEARCH_CUSTOM,
            ...(prev.custom ?? {}),
            ...(patch.custom ?? {}),
          }
        : prev.custom
          ? { ...DEFAULT_WEBSEARCH_CUSTOM, ...prev.custom }
          : undefined,
  };

  return { configPath, view: getWebSearchPublicView(effective) };
}
