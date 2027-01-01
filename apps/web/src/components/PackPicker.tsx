'use client';

import { useState } from 'react';
import type { CartItemView, OfferView, VariantView } from '@fb/shared-types';
import { packName } from '@fb/shared-types/dist/offers';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { sellers as nsSellers } from '@/lib/i18n/ns/sellers';
import { useCart } from '@/lib/cart-bus';
import { BuyButton, type BuyProduct } from './cart-buttons';
import { packLines, packUnit } from './pack-words';
import { OtherSellers } from './OtherSellers';

/**
 * P3b (A36) — pack sizes on the product page: one chip per pack. Nothing is chosen for him (C225): until he picks one the price reads
 * "from" and "buy" asks which pack; then the chosen pack's best seller decides the price, the buy button and the "other sellers" list.
 * Rendered only when a product has more than one pack, so every other product page is unchanged.
 */
export function PackPicker({
  lang,
  base,
  slug,
  packs,
  offers,
  cartItems,
}: {
  lang: Lang;
  base: Omit<BuyProduct, 'unit' | 'price' | 'mrp' | 'offerId' | 'variantId'>;
  slug: string;
  packs: VariantView[];
  offers: OfferView[];
  cartItems: CartItemView[];
}): React.ReactNode {
  const t = pickNs(lang, { sellers: nsSellers });
  const cart = useCart(null);
  const items = cart?.items ?? cartItems;
  const [sel, setSel] = useState(-1);
  const pack = packs[sel] as VariantView | undefined;
  const low = packs.reduce((a, v) => (Number(v.price) < Number(a.price) ? v : a), packs[0]);
  const line = pack ? items.find((i) => i.productId === base.id && (i.variantId ?? null) === pack.variantId) : undefined;
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label={t.sellers.packTitle} className="flex flex-wrap gap-2">
        {packs.map((v, i) => {
          const { title, size } = packLines(v, lang);
          return (
          <button
            key={v.variantId ?? 'base'}
            type="button"
            role="radio"
            aria-checked={i === sel}
            onClick={() => setSel(i)}
            className={`min-h-12 rounded-lg border px-3 py-1.5 text-left ${i === sel ? 'border-em-700 bg-em-50 ring-1 ring-em-700' : 'border-line bg-card'} ${v.inStock ? '' : 'opacity-60'}`}
          >
            <span className="block text-base font-semibold">{title}</span>
            {size ? <span className="block text-sm text-ink-3">{size}</span> : null}
            <span className="fb-price block text-sm">{rupees(v.price)}</span>
          </button>
          );
        })}
      </div>
      <div className="flex items-baseline gap-3">
        <span className="fb-price text-3xl">{pack ? rupees(pack.price) : t.sellers.fromPrice(rupees(low.price))}</span>
        {pack?.seller ? <span className="text-base text-ink-3">{lang === 'hi' ? `${pack.seller.nameHi ?? pack.seller.name} से` : `from ${pack.seller.name}`}</span> : null}
      </div>
      <div className="max-w-sm">
        <BuyButton
          key={pack ? (pack.variantId ?? 'base') : 'none'}
          lang={lang}
          size="md"
          disabled={pack ? !pack.inStock : packs.every((v) => !v.inStock)}
          inCart={line ? { itemId: line.id, quantity: line.quantity } : undefined}
          product={pack ? { ...base, unit: packUnit(pack), price: pack.price, offerId: pack.offerId, variantId: pack.variantId, packName: packName(pack, lang) } : { ...base, unit: '', price: low.price, packsOf: slug }}
        />
        {pack ? <OtherSellers
          lang={lang}
          productId={base.id}
          variantId={pack.variantId}
          offers={offers.filter((o) => (o.variantId ?? null) === pack.variantId)}
          cartOfferId={line ? (line.offerId ?? null) : undefined}
        /> : null}
      </div>
    </div>
  );
}
