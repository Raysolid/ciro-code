import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { WebSearchProviderId } from '@ciro-code/harness-shared';
import { websearchKeysPath } from '../paths/product-paths.js';

type KeysFile = Record<string, string>;

function readKeys(path = websearchKeysPath()): KeysFile {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as KeysFile;
  } catch {
    return {};
  }
}

function writeKeys(keys: KeysFile, path = websearchKeysPath()): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(keys, null, 2)}\n`, {
    encoding: 'utf-8',
    mode: 0o600,
  });
  try {
    chmodSync(path, 0o600);
  } catch {
    // Windows
  }
}

export function maskApiKey(key: string | undefined): string | null {
  if (!key) return null;
  if (key.length <= 4) return '••••';
  return `••••${key.slice(-4)}`;
}

function envKeyFor(
  provider: WebSearchProviderId,
  env: NodeJS.ProcessEnv,
): string | undefined {
  if (provider === 'brave') {
    return env.BRAVE_SEARCH_API_KEY?.trim() || env.BRAVE_API_KEY?.trim() || undefined;
  }
  if (provider === 'tavily') {
    return env.TAVILY_API_KEY?.trim() || undefined;
  }
  return env.CIRO_WEBSEARCH_API_KEY?.trim() || undefined;
}

/** credentials 优先，其次 env */
export function getWebSearchApiKey(
  provider: WebSearchProviderId,
  opts?: { keysPath?: string; env?: NodeJS.ProcessEnv },
): string | undefined {
  const stored = readKeys(opts?.keysPath)[provider]?.trim();
  if (stored) return stored;
  return envKeyFor(provider, opts?.env ?? process.env);
}

export function setWebSearchApiKey(
  provider: WebSearchProviderId,
  apiKey: string | null,
  opts?: { keysPath?: string },
): { hasApiKey: boolean; apiKeyMask: string | null } {
  const path = opts?.keysPath ?? websearchKeysPath();
  const keys = readKeys(path);
  const trimmed = apiKey?.trim() ?? '';
  if (!trimmed) delete keys[provider];
  else keys[provider] = trimmed;
  writeKeys(keys, path);
  return {
    hasApiKey: Boolean(trimmed),
    apiKeyMask: maskApiKey(trimmed || undefined),
  };
}

export function webSearchKeyStatus(
  provider: WebSearchProviderId,
  opts?: { keysPath?: string; env?: NodeJS.ProcessEnv },
): { hasApiKey: boolean; apiKeyMask: string | null; fromEnv: boolean } {
  const stored = readKeys(opts?.keysPath)[provider]?.trim();
  if (stored) {
    return { hasApiKey: true, apiKeyMask: maskApiKey(stored), fromEnv: false };
  }
  const fromEnv = envKeyFor(provider, opts?.env ?? process.env);
  if (fromEnv) {
    return { hasApiKey: true, apiKeyMask: maskApiKey(fromEnv), fromEnv: true };
  }
  return { hasApiKey: false, apiKeyMask: null, fromEnv: false };
}
