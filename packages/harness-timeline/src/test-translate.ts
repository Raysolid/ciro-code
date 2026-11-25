import { createTranslate } from './i18n/create-translate.js';
import type { TranslateFn } from './translate.js';

/** 测试用英文字典（core en） */
export const testT: TranslateFn = createTranslate('en');
