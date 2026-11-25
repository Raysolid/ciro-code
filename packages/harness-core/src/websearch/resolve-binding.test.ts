import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_WEBSEARCH_CONFIG, DEFAULT_WEBSEARCH_CUSTOM } from '@ciro-code/harness-shared';
import { createCustomAdapter } from './adapters.js';
import { resolveWebSearchBinding } from './resolve-binding.js';
import { setWebSearchApiKey } from './websearch-keys.js';

describe('resolveWebSearchBinding', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('fails without key', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ciro-ws-'));
    dirs.push(dir);
    const r = resolveWebSearchBinding(
      { ...DEFAULT_WEBSEARCH_CONFIG, provider: 'brave' },
      { keysPath: join(dir, 'keys.json'), env: {} },
    );
    expect(r.ok).toBe(false);
  });

  it('succeeds with stored brave key', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ciro-ws-'));
    dirs.push(dir);
    const keysPath = join(dir, 'keys.json');
    setWebSearchApiKey('brave', 'sk-test-1234', { keysPath });
    const r = resolveWebSearchBinding(
      { ...DEFAULT_WEBSEARCH_CONFIG, provider: 'brave' },
      { keysPath, env: {} },
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.binding.apiKeyMask).toBe('••••1234');
  });

  it('requires custom baseUrl', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ciro-ws-'));
    dirs.push(dir);
    const keysPath = join(dir, 'keys.json');
    setWebSearchApiKey('custom', 'k', { keysPath });
    const r = resolveWebSearchBinding(
      {
        enabled: true,
        provider: 'custom',
        maxResults: 5,
        custom: { ...DEFAULT_WEBSEARCH_CUSTOM, baseUrl: '' },
      },
      { keysPath, env: {} },
    );
    expect(r.ok).toBe(false);
  });
});

describe('createCustomAdapter', () => {
  it('maps GET response', async () => {
    const adapter = createCustomAdapter(
      {
        ...DEFAULT_WEBSEARCH_CUSTOM,
        baseUrl: 'https://example.com/search',
        method: 'GET',
        auth: 'bearer',
        queryField: 'q',
        resultsPath: 'data.items',
        titleKey: 't',
        urlKey: 'u',
        snippetKey: 's',
      },
      'secret',
      {
        fetchImpl: async (input) => {
          expect(String(input)).toContain('q=hello');
          return new Response(
            JSON.stringify({
              data: { items: [{ t: 'A', u: 'https://a.test', s: 'snip' }] },
            }),
            { status: 200 },
          );
        },
      },
    );
    const hits = await adapter.search('hello', 8);
    expect(hits).toEqual([{ title: 'A', url: 'https://a.test', snippet: 'snip' }]);
  });
});
