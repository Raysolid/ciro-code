import type { coreZh } from './catalog/zh.js';

export type Locale = 'zh' | 'en';

/** 由 coreZh 推导；coreEn 必须覆盖全部键 */
export type CoreMessageKey = keyof typeof coreZh;

export type CoreMessages = Record<CoreMessageKey, string>;
