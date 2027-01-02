import type { ReactNode } from 'react';
import { SellersAdmin, type OfferRow, type SellerRow } from '@/components/admin/SellersAdmin';
import { ProductRequestsAdmin, type ProductRequestRow } from '@/components/admin/ProductRequestsAdmin';
import { authed } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** P3a — shops and offers waiting for review (A33/A35). */
export default async function Page(): Promise<ReactNode> {
  const [lang, sellers, queue, requests] = await Promise.all([
    staffLang(),
    authed<SellerRow[]>('/admin/sellers?perPage=100'),
    authed<OfferRow[]>('/admin/offers?perPage=100'),
    authed<ProductRequestRow[]>('/admin/product-requests?perPage=100'),
  ]);
  const t = dict(lang);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.staff.sellers}</h1>
      <SellersAdmin lang={lang} sellers={sellers} queue={queue} />
      <ProductRequestsAdmin rows={requests} />
    </div>
  );
}
