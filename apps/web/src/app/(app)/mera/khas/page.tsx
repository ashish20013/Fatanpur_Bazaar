import type { ReactNode } from 'react';
import type { ShelfView } from '@fb/shared-types';
import { ProductGrid } from '@/components/product';
import { EmptyState } from '@/components/ui';
import { authed, getCart } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C184 — everything of the customer's own row; the home shows one line of it. */
export default async function MyShelfPage(): Promise<ReactNode> {
  const [lang, cart, items] = await Promise.all([
    currentLang(),
    getCart(),
    authed<ShelfView>('/users/me/shelf?all=1').then(
      (r) => r.items,
      () => [] as ShelfView['items'],
    ),
  ]);
  const t = dict(lang);
  const cartMap = new Map((cart?.items ?? []).filter((i) => !i.variantId).map((i) => [i.productId, { itemId: i.id, quantity: i.quantity }]));
  return (
    <div className="space-y-3">
      <h1 className="fb-display text-2xl">{t.sections.forYou}</h1>
      {items.length ? <ProductGrid items={items} lang={lang} cartMap={cartMap} /> : <EmptyState icon="basket" title={t.search.zero} />}
    </div>
  );
}
