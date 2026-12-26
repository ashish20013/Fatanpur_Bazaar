'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { OfferView } from '@fb/shared-types';
import { publishCart } from '@/lib/cart-bus';
import { setLine } from '@/lib/cart-api';
import { errText } from '@/lib/client';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { sellers as nsSellers } from '@/lib/i18n/ns/sellers';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { Sheet } from './Sheet';
import { Badge, Stars, buttonClass } from './ui';

/**
 * P3a (A34) — "दूसरे विक्रेता (n)": every shop that sells this, best first. The customer may pick
 * another shop; the card's one-tap button always uses the best one. Shown only when there is more
 * than one seller, so a product with just Fatanpur Bazaar looks exactly as before.
 */
export function OtherSellers({ lang, productId, variantId = null, offers, cartOfferId }: { lang: Lang; productId: number; variantId?: number | null; offers: OfferView[]; cartOfferId?: number | null | undefined }): React.ReactNode {
  const t = pickNs(lang, { sellers: nsSellers, common: nsCommon });
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | 'def' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [, start] = useTransition();
  if (offers.length < 2) return null;
  const name = (o: OfferView): string => (lang === 'hi' ? (o.seller.nameHi ?? o.seller.name) : o.seller.name);

  async function pick(o: OfferView): Promise<void> {
    setBusy(o.offerId ?? 'def');
    setErr(null);
    try {
      publishCart(await setLine(productId, undefined, 1, o.offerId, variantId));
      setOpen(false);
      start(() => router.refresh());
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-2 min-h-12 text-base font-semibold text-em-700 underline underline-offset-4">
        {t.sellers.otherSellers(offers.length - 1)}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t.sellers.sellersTitle} closeLabel={t.common.close}>
        <ul className="grid gap-2 px-4 py-3">
          {offers.map((o) => {
            const inCart = cartOfferId !== undefined && (cartOfferId ?? null) === o.offerId;
            return (
              <li key={o.offerId ?? 'def'} className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-semibold">{name(o)}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {o.isBest ? <Badge tone="ok">{t.sellers.bestPick}</Badge> : null}
                    <Badge tone={o.codEnabled ? 'muted' : 'warn'}>{o.codEnabled ? t.sellers.codOk : t.sellers.codNo}</Badge>
                    {o.rating.count > 0 ? <Stars avg={o.rating.avg} count={o.rating.count} /> : null}
                  </div>
                  {inCart ? <p className="mt-1 text-sm text-em-700">{t.sellers.chosen}</p> : null}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="fb-price text-lg">{rupees(o.price)}</span>
                  {o.inStock ? (
                    <button type="button" disabled={busy !== null || inCart} onClick={() => void pick(o)} className={buttonClass('primary', 'sm')}>
                      {t.sellers.buyFromHere}
                    </button>
                  ) : (
                    <span className="text-sm text-ink-3">{t.sellers.outOfStock}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {err ? <p role="alert" className="mx-4 mb-3 text-base text-danger">{err}</p> : null}
      </Sheet>
    </>
  );
}
