'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProductCard } from '@fb/shared-types';
import { useCart } from '@/lib/cart-bus';
import { call } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { ProductTile } from './product';
import { Skeleton, buttonClass } from './ui';

/** What was already fetched, so "back" from a product lands on the same place in the list without asking again. */
const seen = new Map<string, { at: number; items: ProductCard[] }>();
const KEEP_MS = 5 * 60_000;

/**
 * C227 — the rest of a list, fetched a page at a time as he nears the end (no "next" button). It returns bare cards: they
 * sit in the same grid as the server's first page. One request at a time; the next starts 800 px before the end is on
 * screen, so on a normal connection he never sees a gap. A failed page waits for a tap instead of trying for ever.
 */
export function MoreProducts({ lang, query, perPage, total, shopOnly = false }: { lang: Lang; query: string; perPage: number; total: number; shopOnly?: boolean }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon }).common;
  const [items, setItems] = useState<ProductCard[]>(() => {
    const k = seen.get(query);
    return k && Date.now() - k.at < KEEP_MS ? k.items : [];
  });
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(false);
  const cart = useCart(null);
  const busy = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const left = !done && perPage + items.length < total;

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    try {
      const next = await call<ProductCard[]>(`/catalog/products?${query}&perPage=${perPage}&page=${2 + Math.ceil(items.length / perPage)}`);
      const all = [...items, ...next];
      seen.set(query, { at: Date.now(), items: all });
      setItems(all);
      if (next.length < perPage) setDone(true);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
    }
  }, [items, perPage, query]);

  useEffect(() => {
    if (!left || failed || !end.current) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && void load(), { rootMargin: '800px 0px' });
    io.observe(end.current);
    return () => io.disconnect();
  }, [left, failed, load]);

  return (
    <>
      {items.map((p) => {
        const line = cart?.items.find((i) => i.productId === p.id && !i.variantId && (!shopOnly || (i.offerId ?? null) === (p.offerId ?? null)));
        return (
          <div key={p.id} className="fb-later">
            <ProductTile p={p} lang={lang} inCart={line ? { itemId: line.id, quantity: line.quantity } : undefined} />
          </div>
        );
      })}
      {left ? (
        <div ref={end} className="col-span-full" aria-live="polite">
          {failed ? (
            <p className="py-4 text-center">
              <button type="button" onClick={() => void load()} className={buttonClass('secondary', 'md')}>
                {t.retry}
              </button>
            </p>
          ) : (
            <Skeleton className="h-40 w-full" />
          )}
        </div>
      ) : null}
    </>
  );
}
