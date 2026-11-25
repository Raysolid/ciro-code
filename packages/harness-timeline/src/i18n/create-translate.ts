import { coreEn } from './catalog/en.js';
import { coreZh } from './catalog/zh.js';
import { format } from './format.js';
import type { CoreMessageKey, CoreMessages, Locale } from './types.js';
import type { MessageVars, TranslateFn } from '../translate.js';

export const CORE_CATALOG: Record<Locale, CoreMessages> = {
  zh: coreZh as unknown as CoreMessages,
  en: coreEn as unknown as CoreMessages,
};

export const DEFAULT_LOCALE: Locale = 'zh';

const LOCALES: readonly Locale[] = ['zh', 'en'];

export function isLocale(raw: string): raw is Locale {
  return (LOCALES as readonly string[]).includes(raw);
}

/** 查 locale → 回退 en → 回退 key（再做 `{var}` 填充） */
export function createTranslate(locale: Locale = DEFAULT_LOCALE): TranslateFn {
  const primary = CORE_CATALOG[locale] ?? CORE_CATALOG.en;
  const fallback = CORE_CATALOG.en;
  return (key: string, vars?: MessageVars) => {
    const tpl =
      primary[key as CoreMessageKey] ?? fallback[key as CoreMessageKey] ?? key;
    return format(tpl, vars);
  };
}
