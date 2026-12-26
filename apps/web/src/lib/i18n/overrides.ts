/**
 * A32 / C32 — the owner's text overrides (Global Admin → "Text / शब्द"), merged over the shabdkosh.
 *
 * Keys are `<namespace>.<path>` (e.g. `cart.title`), plain text only, string lines only. The root layout
 * loads them from GET /content/i18n (cached 60 s) and hands the same list to the browser
 * (TextOverrides.tsx), so server HTML and the hydrated page use the same words. If the API is down
 * the site simply shows its own text — an override can never break a page.
 */
import type { Lang } from './index';

export interface OverrideList {
  v: string;
  items: { key: string; lang: Lang; text: string }[];
}

let current: OverrideList = { v: '', items: [] };
// `${v}|${lang}|${namespace}` → merged namespace object
const merged = new Map<string, unknown>();

export function setTextOverrides(list: OverrideList | null | undefined): void {
  if (!list || list.v === current.v) return;
  current = list;
  merged.clear();
}

/**
 * Same rule as `applyNamespaceOverrides` in packages/shared-types (used by the app). Kept here, not
 * imported: the shared package is CommonJS, and importing a value from it would put the whole package
 * into the home page's JavaScript.
 */
function applyNs<T>(base: T, ns: string, lang: Lang, items: OverrideList['items']): T {
  const mine = items.filter((i) => i.lang === lang && i.key.startsWith(`${ns}.`));
  if (!mine.length) return base;
  const copy = { ...(base as Record<string, unknown>) };
  for (const i of mine) {
    const path = i.key.split('.').slice(1);
    let o = copy;
    let ok = true;
    for (let d = 0; d < path.length - 1; d++) {
      const next = o[path[d]];
      if (!next || typeof next !== 'object') {
        ok = false;
        break;
      }
      o[path[d]] = { ...(next as Record<string, unknown>) };
      o = o[path[d]] as Record<string, unknown>;
    }
    const last = path[path.length - 1];
    if (ok && typeof o[last] === 'string') o[last] = i.text;
  }
  return copy as T;
}

/** One namespace in one language, with that language's overrides applied (same object if none). */
export function withOverrides<T>(lang: Lang, ns: string, base: T): T {
  if (!current.items.length) return base;
  const id = `${current.v}|${lang}|${ns}`;
  const hit = merged.get(id);
  if (hit) return hit as T;
  const copy = applyNs(base, ns, lang, current.items);
  merged.set(id, copy);
  return copy;
}
