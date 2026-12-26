'use client';

import { useState } from 'react';
import { cheapestPack, type CartItemView, type OfferView, type VariantView } from '@fb/shared-types';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { sellers as nsSellers } from '@/lib/i18n/ns/sellers';
import { useCart } from '@/lib/cart-bus';
import { BuyButton, type BuyProduct } from './cart-buttons';
import { OtherSellers } from './OtherSellers';

/** The server's ready label; built here only if an older cached page lacks it. */
const unitText = (v: VariantView): string => v.displayUnit ?? `${Number(v.unitValue)} ${v.unit}`;

/**
 * P3b (A36) — pack sizes on the product page: one chip per pack (base first; the page opens on the cheapest, C184); the
 * chosen pack's best seller decides the price, the buy button and the "other sellers" list.
 * Rendered only when a product has more than one pack, so every other product page is unchanged.
 */
export function PackPicker({
  lang,
  base,
  packs,
  offers,
  cartItems,
}: {
  lang: Lang;
  base: Omit<BuyProduct, 'unit' | 'price' | 'mrp' | 'offerId' | 'variantId'>;
  packs: VariantView[];
  offers: OfferView[];
  cartItems: CartItemView[];
}): React.ReactNode {
  const t = pickNs(lang, { sellers: nsSellers });
  const cart = useCart(null);
  const items = cart?.items ?? cartItems;
  const [sel, setSel] = useState(() => cheapestPack(packs));
  const pack = packs[sel] ?? packs[0];
  const label = (v: VariantView): string => (lang === 'hi' ? v.labelHi || v.labelEn : v.labelEn || v.labelHi) || unitText(v);
  const line = items.find((i) => i.productId === base.id && (i.variantId ?? null) === pack.variantId);
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label={t.sellers.packTitle} className="flex flex-wrap gap-2">
        {packs.map((v, i) => (
          <button
            key={v.variantId ?? 'base'}
            type="button"
            role="radio"
            aria-checked={i === sel}
            onClick={() => setSel(i)}
            className={`min-h-12 rounded-xl border px-3 py-1.5 text-left ${i === sel ? 'border-em-700 bg-em-50 ring-1 ring-em-700' : 'border-line bg-card'} ${v.inStock ? '' : 'opacity-60'}`}
          >
            <span className="block text-base font-semibold">{label(v)}</span>
            <span className="fb-price block text-sm">{rupees(v.price)}</span>
          </button>
        ))}
      </div>
      <div className="flex items-baseline gap-3">
        <span className="fb-price text-3xl">{rupees(pack.price)}</span>
        {pack.seller ? <span className="text-base text-ink-3">{lang === 'hi' ? `${pack.seller.nameHi ?? pack.seller.name} से` : `from ${pack.seller.name}`}</span> : null}
      </div>
      <div className="max-w-sm">
        <BuyButton
          key={pack.variantId ?? 'base'}
          lang={lang}
          size="md"
          disabled={!pack.inStock}
          inCart={line ? { itemId: line.id, quantity: line.quantity } : undefined}
          product={{ ...base, unit: unitText(pack), price: pack.price, mrp: pack.price, offerId: pack.offerId, variantId: pack.variantId }}
        />
        <OtherSellers
          lang={lang}
          productId={base.id}
          variantId={pack.variantId}
          offers={offers.filter((o) => (o.variantId ?? null) === pack.variantId)}
          cartOfferId={line ? (line.offerId ?? null) : undefined}
        />
      </div>
    </div>
  );
}
