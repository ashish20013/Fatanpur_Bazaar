import type { Lang } from './index';
import { withOverrides } from './overrides';

type Pair = { hi: unknown; en: unknown };

/**
 * For components that run in the browser: take only the namespaces this component uses, in the current
 * language. Importing `dict()` instead would ship every string of both languages to the browser.
 *
 *   import { cart as nsCart } from '@/lib/i18n/ns/cart';
 *   const t = pickNs(lang, { cart: nsCart });   // t.cart.title — same shape as dict(lang).cart
 */
export function pickNs<T extends Record<string, Pair>>(lang: Lang, ns: T): { [K in keyof T]: T[K]['en'] } {
  const out = {} as { [K in keyof T]: T[K]['en'] };
  // The property name IS the namespace name ({ cart: nsCart }) — that is how overrides find their lines.
  for (const k in ns) out[k] = withOverrides(lang, k, lang === 'en' ? ns[k].en : ns[k].hi) as T[typeof k]['en'];
  return out;
}
