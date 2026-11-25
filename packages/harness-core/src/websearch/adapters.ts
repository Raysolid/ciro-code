import type {
  WebSearchConfig,
  WebSearchCustomConfig,
  WebSearchProviderId,
} from '@ciro-code/harness-shared';
import { createSsrfFetch } from '../net/validate-outbound-url.js';

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchAdapter {
  provider: WebSearchProviderId;
  search: (query: string, maxResults: number) => Promise<WebSearchHit[]>;
}

function getByPath(obj: unknown, path: string): unknown {
  if (!path.trim()) return obj;
  let cur: unknown = obj;
  for (const part of path.split('.').filter(Boolean)) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function asHits(
  rows: unknown,
  titleKey: string,
  urlKey: string,
  snippetKey: string,
  maxResults: number,
): WebSearchHit[] {
  if (!Array.isArray(rows)) return [];
  const out: WebSearchHit[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const title = String(r[titleKey] ?? '').trim();
    const url = String(r[urlKey] ?? '').trim();
    const snippet = String(r[snippetKey] ?? '').trim();
    if (!url) continue;
    out.push({ title: title || url, url, snippet });
    if (out.length >= maxResults) break;
  }
  return out;
}

export function createBraveAdapter(
  apiKey: string,
  opts?: { fetchImpl?: typeof fetch },
): WebSearchAdapter {
  const fetchImpl = opts?.fetchImpl ?? createSsrfFetch(20_000);
  return {
    provider: 'brave',
    async search(query, maxResults) {
      const count = Math.min(20, Math.max(1, maxResults));
      const url = new URL('https://api.search.brave.com/res/v1/web/search');
      url.searchParams.set('q', query);
      url.searchParams.set('count', String(count));
      const res = await fetchImpl(url.toString(), {
        headers: {
          Accept: 'application/json',
          'X-Subscription-Token': apiKey,
        },
      });
      if (!res.ok) {
        throw new Error(`Brave search failed: HTTP ${res.status}`);
      }
      const json = (await res.json()) as { web?: { results?: unknown } };
      return asHits(json.web?.results, 'title', 'url', 'description', count);
    },
  };
}

export function createTavilyAdapter(
  apiKey: string,
  opts?: { fetchImpl?: typeof fetch },
): WebSearchAdapter {
  const fetchImpl = opts?.fetchImpl ?? createSsrfFetch(20_000);
  return {
    provider: 'tavily',
    async search(query, maxResults) {
      const count = Math.min(20, Math.max(1, maxResults));
      const res = await fetchImpl('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          api_key: apiKey,
          query,
          max_results: count,
          include_answer: false,
        }),
      });
      if (!res.ok) {
        throw new Error(`Tavily search failed: HTTP ${res.status}`);
      }
      const json = (await res.json()) as { results?: unknown };
      return asHits(json.results, 'title', 'url', 'content', count);
    },
  };
}

export function createCustomAdapter(
  custom: WebSearchCustomConfig,
  apiKey: string,
  opts?: { fetchImpl?: typeof fetch },
): WebSearchAdapter {
  const fetchImpl = opts?.fetchImpl ?? createSsrfFetch(20_000);
  return {
    provider: 'custom',
    async search(query, maxResults) {
      const count = Math.min(20, Math.max(1, maxResults));
      const base = custom.baseUrl.trim();
      if (!base) throw new Error('custom.baseUrl is required');

      const headers: Record<string, string> = { Accept: 'application/json' };
      let url = base;
      let body: string | undefined;

      if (custom.auth === 'bearer') {
        headers.Authorization = `Bearer ${apiKey}`;
      } else if (custom.auth === 'header') {
        headers[custom.authHeader?.trim() || 'Authorization'] = apiKey;
      }

      const queryField = custom.queryField?.trim() || 'q';
      if (custom.method === 'GET') {
        const u = new URL(base);
        u.searchParams.set(queryField, query);
        if (custom.auth === 'query') u.searchParams.set('api_key', apiKey);
        url = u.toString();
      } else {
        headers['Content-Type'] = 'application/json';
        const payload: Record<string, unknown> = {
          [queryField]: query,
          max_results: count,
        };
        if (custom.auth === 'query') payload.api_key = apiKey;
        body = JSON.stringify(payload);
      }

      const res = await fetchImpl(url, {
        method: custom.method,
        headers,
        body,
      });
      if (!res.ok) {
        throw new Error(`Custom search failed: HTTP ${res.status}`);
      }
      const json: unknown = await res.json();
      const rows = getByPath(json, custom.resultsPath);
      return asHits(rows, custom.titleKey, custom.urlKey, custom.snippetKey, count);
    },
  };
}

export function createAdapterForConfig(
  config: WebSearchConfig,
  apiKey: string,
  opts?: { fetchImpl?: typeof fetch },
): WebSearchAdapter {
  if (config.provider === 'brave') return createBraveAdapter(apiKey, opts);
  if (config.provider === 'tavily') return createTavilyAdapter(apiKey, opts);
  if (!config.custom?.baseUrl?.trim()) {
    throw new Error('websearch.custom.baseUrl is required for provider=custom');
  }
  return createCustomAdapter(config.custom, apiKey, opts);
}
