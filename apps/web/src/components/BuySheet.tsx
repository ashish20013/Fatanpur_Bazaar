'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { ProductDetail, VariantView } from '@fb/shared-types';
import { publishCart, useCart } from '@/lib/cart-bus';
import { setLine } from '@/lib/cart-api';
import { call, errText } from '@/lib/client';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { buy as nsBuy } from '@/lib/i18n/ns/buy';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { product as nsProduct } from '@/lib/i18n/ns/product';
import { sellers as nsSellers } from '@/lib/i18n/ns/sellers';
import { lineTotal, multiplyUnit } from '@/lib/units';
import type { BuyProduct } from './cart-buttons';
import { Icon } from './icons';
import { ProductVisual } from './ProductVisual';
import { Sheet } from './Sheet';
import { Skeleton, buttonClass } from './ui';

/** The server's ready label; built here only if an older cached page lacks it. */
export const packUnit = (v: VariantView): string => v.displayUnit ?? `${Number(v.unitValue)} ${v.unit}`;
export const packLabel = (v: VariantView, lang: Lang): string => (lang === 'hi' ? v.labelHi || v.labelEn : v.labelEn || v.labelHi) || packUnit(v);

/**
 * C225 (owner 27 Dec) — a product with several packs asks "which pack?" first: nothing is chosen for him, and only the
 * pack he picks is added.
 */
/** "How much?" — quantity presets, total, "more shopping" / "order now". Loaded on the first buy tap. */
export default function BuySheet({ lang, product: base, onClose }: { lang: Lang; product: BuyProduct; onClose: () => void }): React.ReactNode {
  const t = pickNs(lang, { buy: nsBuy, common: nsCommon, product: nsProduct, sellers: nsSellers });
  const [packs, setPacks] = useState<VariantView[] | null>(null);
  const [pick, setPick] = useState<VariantView | null>(null);
  const cart = useCart(null);
  const slug = base.packsOf;
  useEffect(() => {
    if (slug)
      void call<ProductDetail>(`/catalog/products/${slug}`).then(
        (p) => setPacks(p.variants ?? []),
        (e) => setErr(errText(e, lang)),
      );
  }, [slug, lang]);
  const product: BuyProduct = pick ? { ...base, unit: packUnit(pick), price: pick.price, offerId: pick.offerId, variantId: pick.variantId } : base;
  const ready = !slug || pick !== null;
  const router = useRouter();
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState<'more' | 'go' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [, start] = useTransition();
  const max = Math.max(1, product.maxQty ?? 20);
  const title = lang === 'hi' ? (product.nameHi ?? product.name) : product.name;
  const presets = [1, 2, 3, 5].filter((n) => n <= max);

  async function commit(next: 'more' | 'go'): Promise<void> {
    setBusy(next);
    setErr(null);
    try {
      const cart = await setLine(product.id, undefined, qty, product.offerId, product.variantId);
      publishCart(cart);
      if (next === 'go') {
        router.push('/checkout');
      } else {
        onClose();
        start(() => router.refresh());
      }
    } catch (e) {
      setErr(errText(e, lang));
      setBusy(null);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={slug ? t.buy.whichPack : t.buy.howMuch}
      closeLabel={t.common.close}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={!!busy || !ready} onClick={() => void commit('more')} className={`${buttonClass('secondary', 'lg', true)} !px-2 text-base leading-tight`}>
            {busy === 'more' ? t.common.saving : t.buy.moreShopping}
          </button>
          <button type="button" disabled={!!busy || !ready} onClick={() => void commit('go')} className={`${buttonClass('primary', 'lg', true)} !px-2 text-base leading-tight`}>
            {busy === 'go' ? t.common.saving : t.buy.proceed} <Icon name="arrow-right" size={18} />
          </button>
        </div>
      }
    >
      <div className="space-y-5 px-5 py-4">
        <div className="flex items-center gap-4">
          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl ring-1 ring-line">
            <ProductVisual name={product.name} nameHi={product.nameHi} image={product.image} icon={product.icon} family={product.family} lang={lang} size="sm" width={160} />
          </div>
          <div className="min-w-0">
            <p className="text-lg font-semibold leading-snug text-ink">{title}</p>
            <p className="text-base text-ink-3">
              {ready ? (
                <>
                  {t.buy.unitEach(product.unit)} · <span className="fb-price text-ink">{rupees(product.price)}</span>
                </>
              ) : (
                t.buy.pickOne
              )}
            </p>
          </div>
        </div>

        {slug && !packs && !err ? <Skeleton className="h-28 w-full" /> : null}
        {packs ? (
          <div role="radiogroup" aria-label={t.sellers.packTitle} className="space-y-2">
            {packs.map((v) => {
              const have = cart?.items.find((i) => i.productId === base.id && (i.variantId ?? null) === v.variantId)?.quantity;
              const on = pick?.variantId === v.variantId && pick !== null;
              return (
                <button
                  key={v.variantId ?? 'base'}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!v.inStock}
                  onClick={() => setPick(v)}
                  className={`flex min-h-14 w-full items-center gap-3 rounded-xl border px-4 py-2 text-left disabled:opacity-50 ${on ? 'border-em-700 bg-em-50 ring-1 ring-em-700' : 'border-line-2 bg-card'}`}
                >
                  <span aria-hidden="true" className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${on ? 'border-em-700' : 'border-line-2'}`}>
                    {on ? <span className="h-3 w-3 rounded-full bg-em-700" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold">{packLabel(v, lang)}</span>
                    {have || !v.inStock ? <span className="block text-sm text-ink-3">{v.inStock ? t.buy.inBag(have ?? 0) : t.product.outOfStock}</span> : null}
                  </span>
                  <span className="fb-price text-lg">{rupees(v.price)}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {ready ? (
          <>
            <div className="flex items-center justify-center gap-5">
              <button
                type="button"
                aria-label="−"
                disabled={qty <= 1}
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                className="grid h-14 w-14 place-items-center rounded-full border border-line-2 text-em-800 disabled:opacity-40"
              >
                <Icon name="minus" size={24} />
              </button>
              <div className="min-w-[120px] text-center" aria-live="polite">
                <p className="text-4xl font-semibold text-em-700">{multiplyUnit(product.unit, qty)}</p>
                <p className="fb-price text-base text-ink">{qty}</p>
              </div>
              <button
                type="button"
                aria-label="+"
                disabled={qty >= max}
                onClick={() => setQty((q) => Math.min(max, q + 1))}
                className="grid h-14 w-14 place-items-center rounded-full bg-em-700 text-white disabled:opacity-40"
              >
                <Icon name="plus" size={24} />
              </button>
            </div>

            {presets.length > 1 ? (
              <div className="flex justify-center gap-2">
                {presets.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setQty(n)}
                    className={`h-10 min-w-12 rounded-full border px-3 text-base font-semibold ${qty === n ? 'border-em-700 bg-em-700 text-white' : 'border-line-2 bg-card text-ink-2'}`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="flex items-center justify-between rounded-xl bg-au-50 px-4 py-3 ring-1 ring-au-200">
              <span className="text-base text-ink-2">{t.buy.total}</span>
              <span className="fb-price text-2xl text-ink">₹{lineTotal(product.price, qty)}</span>
            </div>
          </>
        ) : null}
        {ready && qty >= max ? <p className="text-center text-sm text-ink-3">{t.buy.max(max)}</p> : null}
        {err ? <p className="text-center text-base font-semibold text-danger">{err}</p> : null}
      </div>
    </Sheet>
  );
}
