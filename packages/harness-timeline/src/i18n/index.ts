export type { Locale, CoreMessageKey, CoreMessages } from './types.js';
export { format } from './format.js';
export { coreZh } from './catalog/zh.js';
export { coreEn } from './catalog/en.js';
export {
  CORE_CATALOG,
  DEFAULT_LOCALE,
  createTranslate,
  isLocale,
} from './create-translate.js';
