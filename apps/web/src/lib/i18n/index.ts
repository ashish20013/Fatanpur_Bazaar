import { hi, type Dict } from './hi';
import { en } from './en';
import { withOverrides } from './overrides';

export type Lang = 'hi' | 'en';
export const LANG_COOKIE = 'fb_lang';
export const DEFAULT_LANG: Lang = 'hi';

const DICTS: Record<Lang, Dict> = { hi, en };

/** The whole shabdkosh in one language, with the owner's text overrides (A32) applied. Server code. */
export function dict(lang: Lang): Dict {
  const base = DICTS[lang] ?? hi;
  const l: Lang = DICTS[lang] ? lang : 'hi';
  let changed = false;
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(base) as (keyof Dict)[]) {
    const v = withOverrides(l, k, base[k]);
    if (v !== base[k]) changed = true;
    out[k] = v;
  }
  return changed ? (out as Dict) : base;
}

export function isLang(v: string | undefined | null): v is Lang {
  return v === 'hi' || v === 'en';
}

export type { Dict };
export { hi, en };
