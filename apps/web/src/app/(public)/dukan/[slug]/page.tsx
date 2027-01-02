import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { ProductCard, ShopCard } from '@fb/shared-types';
import { Breadcrumbs, ListBody } from '@/components/list';
import { JsonLd } from '@/components/JsonLd';
import { EmptyState } from '@/components/ui';
import { ApiError, apiPaged, publicApi } from '@/lib/api';
import { getCart } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };
const SORTS = new Set(['popular', 'price_asc', 'price_desc', 'new']);

async function loadShop(slug: string): Promise<ShopCard | null> {
  if (!/^[a-z0-9-]{1,140}$/.test(slug)) return null;
  try {
    return await publicApi<ShopCard>(`/catalog/shops/${slug}`, 300);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const s = await loadShop(slug);
  if (!s) return buildMetadata({ title: 'दुकान नहीं मिली', description: 'यह दुकान अभी नहीं है', path: `/dukan/${slug}`, noindex: true });
  const nm = s.nameHi ?? s.name;
  return buildMetadata({ title: `${nm} — ऑनलाइन खरीदें`, description: dict('hi').shops.shopMeta(nm), path: `/dukan/${s.slug}`, noindex: s.itemCount === 0 });
}

/** v2 P3d — one shop's goods at that shop's price (A37 "Shopping by दुकान"). */
export default async function ShopPage({ params, searchParams }: Params): Promise<ReactNode> {
  const { slug } = await params;
  const sp = await searchParams;
  const shop = await loadShop(slug);
  if (!shop) notFound();
  const sort = sp.sort && SORTS.has(sp.sort) ? sp.sort : undefined;
  const page = Math.max(1, Math.min(500, Number(sp.page) || 1));
  const query = `shop=${shop.slug}${sort ? `&sort=${sort}` : ''}`;
  const [lang, list, cart] = await Promise.all([
    currentLang(),
    apiPaged<ProductCard>(`/catalog/products?${query}&page=${page}&perPage=24`, { revalidate: 60 }),
    getCart(),
  ]);
  const t = dict(lang);
  const name = lang === 'hi' ? (shop.nameHi ?? shop.name) : shop.name;
  // the cart shows a product as "in cart" only for the line bought from THIS shop
  const cartMap = new Map(
    (cart?.items ?? [])
      .filter((i) => !i.variantId && (shop.isDefault ? !i.offerId : list.items.some((c) => c.id === i.productId && c.offerId === i.offerId)))
      .map((i) => [i.productId, { itemId: i.id, quantity: i.quantity }]),
  );
  const crumbs = [
    { name: t.nav.home, path: '/' },
    { name: t.shops.shopsTitle, path: '/dukan' },
    { name, path: `/dukan/${shop.slug}` },
  ];
  const place = shop.isDefault ? t.shops.ourShop : (lang === 'hi' ? (shop.villageHi ?? shop.village) : shop.village);
  return (
    <div className="fb-container space-y-3 py-4">
      <Breadcrumbs items={crumbs} />
      <p className="text-base text-ink-3">
        {[place, list.meta.total ? t.shops.items(list.meta.total) : null, shop.ratingCount > 0 ? t.shops.rating(shop.ratingAvg, shop.ratingCount) : null].filter(Boolean).join(' · ')}
      </p>
      {list.meta.total ? <ListBody lang={lang} title={name} items={list.items} meta={list.meta} basePath={`/dukan/${shop.slug}`} sort={sort} cartMap={cartMap} moreQuery={query} /> : (
        <>
          <h1 className="fb-display text-3xl leading-tight">{name}</h1>
          <EmptyState icon="basket" title={t.shops.soonLong} />
        </>
      )}
      {list.meta.total ? <p className="text-sm text-ink-3">{t.shops.shopNote}</p> : null}
      <JsonLd data={[breadcrumbLd(crumbs)]} />
    </div>
  );
}
