import { describe, expect, it } from 'vitest';
import {
  PROVIDER_TEMPLATES,
  PROVIDER_TEMPLATE_GROUP_ORDER,
  getProviderTemplate,
} from './provider-templates.js';

describe('PROVIDER_TEMPLATES', () => {
  it('has stable curated ids and urls', () => {
    expect(PROVIDER_TEMPLATES.length).toBeGreaterThanOrEqual(18);
    expect(getProviderTemplate('deepseek')?.baseUrl).toBe('https://api.deepseek.com/v1');
    expect(getProviderTemplate('deepseek')?.thinkingFormat).toBe('deepseek');
    expect(getProviderTemplate('moonshotai')?.baseUrl).toContain('moonshot');
    expect(getProviderTemplate('openrouter')?.thinkingFormat).toBe('openrouter');
    expect(getProviderTemplate('ollama')?.allowLoopback).toBe(true);
    expect(getProviderTemplate('custom')?.baseUrl).toBe('');
  });

  it('groups without duplicates', () => {
    const ids = PROVIDER_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of PROVIDER_TEMPLATES) {
      expect(PROVIDER_TEMPLATE_GROUP_ORDER).toContain(t.group);
    }
  });
});
