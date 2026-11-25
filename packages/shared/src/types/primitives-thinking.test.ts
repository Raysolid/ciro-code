import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THINKING_LEVEL,
  clampEffort,
  toMenuThinkingLevel,
} from './primitives.js';
import {
  lookupModelEffortProfile,
  resolveEffortOnModelChange,
  applyEffortCatalogToModel,
  menuEffortsForModel,
} from '../model-effort-catalog.js';

describe('toMenuThinkingLevel', () => {
  it('passes display levels through', () => {
    expect(toMenuThinkingLevel('low')).toBe('low');
    expect(toMenuThinkingLevel('medium')).toBe('medium');
    expect(toMenuThinkingLevel('high')).toBe('high');
    expect(toMenuThinkingLevel('max')).toBe('max');
    expect(toMenuThinkingLevel('minimal')).toBe('minimal');
    expect(toMenuThinkingLevel('xhigh')).toBe('xhigh');
  });

  it('defaults off/undefined to medium', () => {
    expect(toMenuThinkingLevel('off')).toBe(DEFAULT_THINKING_LEVEL);
    expect(toMenuThinkingLevel(undefined)).toBe(DEFAULT_THINKING_LEVEL);
  });
});

describe('clampEffort', () => {
  it('returns exact match', () => {
    expect(clampEffort('high', ['low', 'medium', 'high'])).toBe('high');
  });

  it('clamps down to nearest supported', () => {
    expect(clampEffort('xhigh', ['low', 'medium', 'high'])).toBe('high');
    expect(clampEffort('max', ['low', 'high'])).toBe('high');
  });

  it('falls back when empty support list', () => {
    expect(clampEffort('high', [])).toBe('high');
    expect(clampEffort(undefined, undefined)).toBe(DEFAULT_THINKING_LEVEL);
  });
});

describe('model effort catalog', () => {
  it('matches known families', () => {
    expect(lookupModelEffortProfile('deepseek-reasoner')?.supportEfforts).toEqual([
      'low',
      'medium',
      'high',
      'max',
    ]);
    expect(lookupModelEffortProfile('claude-opus-4')?.supportEfforts).toContain('xhigh');
    expect(lookupModelEffortProfile('kimi-k2.6')?.supportEfforts).toEqual([
      'low',
      'high',
      'max',
    ]);
  });

  it('preserves effort across model change when supported', () => {
    expect(
      resolveEffortOnModelChange('high', {
        modelId: 'gpt-5',
        supportsThinking: true,
      }),
    ).toBe('high');
  });

  it('falls to default when previous unsupported (not clamp)', () => {
    // openai 三档 default=medium；clamp(xhigh) 会得到 high，设计要求走 default
    expect(clampEffort('xhigh', ['low', 'medium', 'high'])).toBe('high');
    expect(
      resolveEffortOnModelChange('xhigh', {
        modelId: 'gpt-5',
        supportsThinking: true,
      }),
    ).toBe('medium');
  });

  it('fills missing fields only', () => {
    const filled = applyEffortCatalogToModel({
      id: 'deepseek-reasoner',
      supportsThinking: undefined,
    });
    expect(filled.supportsThinking).toBe(true);
    expect(filled.supportEfforts?.length).toBeGreaterThan(0);

    const kept = applyEffortCatalogToModel({
      id: 'deepseek-reasoner',
      supportsThinking: false,
      supportEfforts: ['low'],
      defaultEffort: 'low' as const,
    });
    expect(kept.supportsThinking).toBe(false);
    expect(kept.supportEfforts).toEqual(['low']);
    expect(kept.defaultEffort).toBe('low');
  });

  it('menuEffortsForModel filters display set', () => {
    expect(menuEffortsForModel({ modelId: 'kimi-k2.6' })).toEqual([
      'low',
      'high',
      'max',
    ]);
  });
});
