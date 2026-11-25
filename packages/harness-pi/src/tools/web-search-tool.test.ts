import { describe, expect, it, vi } from 'vitest';
import type { WebSearchAdapter } from '@ciro-code/harness-core';
import { createWebSearchTool, formatWebSearchResult } from './web-search-tool.js';

describe('formatWebSearchResult', () => {
  it('formats hits', () => {
    const text = formatWebSearchResult([
      { title: 'A', url: 'https://a.test', snippet: 's' },
    ]);
    expect(text).toContain('https://a.test');
    expect(formatWebSearchResult([])).toBe('No results.');
  });
});

describe('createWebSearchTool', () => {
  it('searches via adapter', async () => {
    const adapter: WebSearchAdapter = {
      provider: 'brave',
      search: vi.fn(async () => [
        { title: 'X', url: 'https://x.test', snippet: 'y' },
      ]),
    };
    const tool = createWebSearchTool(adapter, undefined, { maxResults: 5 });
    const out = await tool.execute('tc1', { query: 'hello' });
    expect(adapter.search).toHaveBeenCalledWith('hello', 5);
    expect(out.content[0]).toMatchObject({ type: 'text' });
    expect(String((out.content[0] as { text: string }).text)).toContain('https://x.test');
  });
});
