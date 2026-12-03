import { en, type Dict, type TKey } from './en';
import { ta } from './ta';

export type Lang = 'ta' | 'en';
export type { Dict, TKey };

/** Cookie that remembers the salesman's language. Tamil is the default. */
export const LANG_COOKIE = 'lang';
export const parseLang = (v: string | undefined | null): Lang => (v === 'en' ? 'en' : 'ta');

export const dict = (lang: Lang): Dict => (lang === 'en' ? en : ta);

/** Fill "{x}"-style placeholders. */
export const fill = (s: string, vars: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);

/** Item name in the chosen language (Tamil first), and the other one for the small line. */
export const itemName = (lang: Lang, it: { name_en: string; name_ta: string }) =>
  lang === 'ta' && it.name_ta ? it.name_ta : it.name_en;
export const itemOther = (lang: Lang, it: { name_en: string; name_ta: string }) =>
  lang === 'ta' ? it.name_en : it.name_ta;
