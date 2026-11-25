import {
  isPolicyBlocked,
  policyBlockMessage,
  type ToolPolicyGate,
  type WebSearchAdapter,
  type WebSearchHit,
} from '@ciro-code/harness-core';
import { Type } from 'typebox';
import { defineTool } from '@earendil-works/pi-coding-agent';

export const WEB_SEARCH_TOOL_NAME = 'WebSearch';

export const WEB_SEARCH_DESCRIPTION = `Search the public web via the configured search API. Returns title, URL, and snippet. Use WebFetch to read a result page. Do not use bash curl/wget.`;

export function formatWebSearchResult(hits: WebSearchHit[]): string {
  if (hits.length === 0) return 'No results.';
  return hits
    .map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet}`)
    .join('\n\n');
}

export function createWebSearchTool(
  adapter: WebSearchAdapter,
  gate?: ToolPolicyGate,
  opts?: { maxResults?: number },
) {
  const maxResults = opts?.maxResults ?? 8;
  return defineTool({
    name: WEB_SEARCH_TOOL_NAME,
    label: 'Web Search',
    description: WEB_SEARCH_DESCRIPTION,
    parameters: Type.Object({
      query: Type.String({ description: 'Search query' }),
    }),
    execute: async (_toolCallId, params) => {
      const fail = (text: string) => ({
        content: [{ type: 'text' as const, text }],
        details: { error: true },
      });
      try {
        if (gate) {
          const decision = await gate(
            WEB_SEARCH_TOOL_NAME,
            params as unknown as Record<string, unknown>,
          );
          if (isPolicyBlocked(decision)) return fail(policyBlockMessage(decision));
        }
        const query = typeof params.query === 'string' ? params.query.trim() : '';
        if (!query) return fail('query is required');
        const hits = await adapter.search(query, maxResults);
        return {
          content: [{ type: 'text' as const, text: formatWebSearchResult(hits) }],
          details: { error: false, count: hits.length },
        };
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  });
}
