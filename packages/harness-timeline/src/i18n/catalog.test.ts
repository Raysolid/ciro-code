import { describe, expect, it } from 'vitest';
import { TOOL_LABEL_KEYS } from '../labels.js';
import { coreEn } from './catalog/en.js';
import { coreZh } from './catalog/zh.js';
import { createTranslate } from './create-translate.js';

describe('core catalog', () => {
  it('zh and en have the same keys', () => {
    const zhKeys = Object.keys(coreZh).sort();
    const enKeys = Object.keys(coreEn).sort();
    expect(enKeys).toEqual(zhKeys);
  });

  it('covers TOOL_LABEL_KEYS', () => {
    const zhKeys = new Set(Object.keys(coreZh));
    for (const key of Object.values(TOOL_LABEL_KEYS)) {
      expect(zhKeys.has(key)).toBe(true);
    }
  });

  it('createTranslate uses locale then falls back', () => {
    const zh = createTranslate('zh');
    const en = createTranslate('en');
    expect(zh('tool.verb.read')).toBe('读取');
    expect(en('tool.verb.read')).toBe('Read');
    expect(zh('turn.failedTitle')).toBe('处理失败');
    expect(en('turn.failedTitle')).toBe('Processing failed');
    expect(zh('worked.seconds', { n: 3 })).toBe('已用时 3 秒');
    expect(en('missing.key')).toBe('missing.key');
  });
});
