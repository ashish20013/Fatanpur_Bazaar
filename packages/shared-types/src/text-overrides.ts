/**
 * A32 / C32 — the owner's text overrides, applied over a shabdkosh namespace. Shared by the website and
 * the app so both put the owner's words in exactly the same places.
 *
 * Keys are `<namespace>.<path>` (`cart.title`). Only an existing plain-text line is replaced: a missing
 * path (a line removed from this build) or a line that takes a value (a function) is left alone, so a
 * stale override can never break a screen.
 */
export interface TextOverride {
  key: string;
  lang: 'hi' | 'en';
  text: string;
}

export function applyNamespaceOverrides<T>(base: T, ns: string, lang: 'hi' | 'en', items: readonly TextOverride[]): T {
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
