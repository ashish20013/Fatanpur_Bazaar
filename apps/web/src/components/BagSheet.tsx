'use client';

import Link from 'next/link';
import type { CartView } from '@fb/shared-types';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { bag as nsBag } from '@/lib/i18n/ns/bag';
import { cart as nsCart } from '@/lib/i18n/ns/cart';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { QtyStepper } from './cart-buttons';
import { Icon } from './icons';
import { ProductVisual } from './ProductVisual';
import { Sheet } from './Sheet';
import { buttonClass } from './ui';

/** The bag's line list (opened from the bag bar). Loaded on the first tap of the bar. */
export default function BagSheet({
  lang,
  cart,
  open,
  setOpen,
}: {
  lang: Lang;
  cart: CartView;
  open: boolean;
  setOpen: (v: boolean) => void;
}): React.ReactNode {
  const t = pickNs(lang, { bag: nsBag, cart: nsCart, common: nsCommon });
  return (
    <Sheet
      open={open}
      onClose={() => setOpen(false)}
      title={t.bag.title}
      closeLabel={t.common.close}
      footer={
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-ink-3">{t.cart.itemsTotal}</p>
            <p className="fb-price text-xl">{rupees(cart.itemsTotal)}</p>
          </div>
          <Link
            href="/checkout"
            onClick={() => setOpen(false)}
            className={`${buttonClass('primary', 'lg')} flex-1`}
          >
            {t.bag.proceed} <Icon name="arrow-right" size={18} />
          </Link>
        </div>
      }
    >
      <ul className="divide-y divide-line px-4">
        {cart.items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-3">
            <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl ring-1 ring-line">
              <ProductVisual
                name={i.name}
                nameHi={i.nameHi}
                image={i.image}
                icon={i.icon}
                family={i.family}
                lang={lang}
                size="sm"
                width={112}
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body font-semibold">
                {lang === 'hi' ? (i.nameHi ?? i.name) : i.name}
              </span>
              <span className="block text-sm text-ink-3">
                {i.unit} · <span className="fb-price text-ink">{rupees(i.lineTotal)}</span>
              </span>
            </span>
            <span className="w-[112px] shrink-0">
              <QtyStepper
                lang={lang}
                productId={i.productId}
                itemId={i.id}
                quantity={i.quantity}
                max={i.maxQty}
              />
            </span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
