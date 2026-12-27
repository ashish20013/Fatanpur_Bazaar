import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { ProductDetail } from '@fb/shared-types';
import { MoreRows } from '@/components/MoreRows';
import { Breadcrumbs, Pagination } from '@/components/list';
import { ReviewBars, ReviewItem, type ReviewRow, type ReviewSummary } from '@/components/ReviewsBlock';
import { ApiError, apiPaged, publicApi } from '@/lib/api';
import { dict } from '@/lib/i18n';
import { buildMetadata } from '@/lib/seo';
import { getShell } from '@/lib/shell';

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };

async function load(slug: string): Promise<ProductDetail | null> {
  if (!/^[a-z0-9-]{1,220}$/.test(slug)) return null;
  try {
    return await publicApi<ProductDetail>(`/catalog/products/${slug}`, 60);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 410)) return null;
    throw e;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const p = await load(slug);
  if (!p) return buildMetadata({ title: 'नहीं मिला', description: 'यह सामान नहीं मिला', path: `/product/${slug}/reviews`, noindex: true });
  const hi = p.nameHi ?? p.name;
  // Real reviews only; a page with none is not worth indexing.
  return buildMetadata({ title: `${hi} — ग्राहकों के रिव्यू`, description: `${hi} पर फतनपुर बाज़ार के ग्राहकों की असली राय और रेटिंग।`, path: `/product/${slug}/reviews`, noindex: p.rating.count === 0 });
}

/** P3b-2 — "सभी रिव्यू देखें": every approved review of one product, newest first, 20 a page. */
export default async function Page({ params, searchParams }: Params): Promise<ReactNode> {
  const { slug } = await params;
  const sp = await searchParams;
  const p = await load(slug);
  if (!p) notFound();
  const page = Math.max(1, Math.min(200, Number(sp.page ?? 1) || 1));
  const [{ lang }, summary, list] = await Promise.all([
    getShell(),
    publicApi<ReviewSummary>(`/catalog/products/${p.id}/reviews/summary`, 300).catch(() => null),
    apiPaged<ReviewRow>(`/catalog/products/${p.id}/reviews?perPage=20&page=${page}`, { revalidate: 300 }),
  ]);
  const t = dict(lang);
  const item = lang === 'hi' ? (p.nameHi ?? p.name) : p.name;
  return (
    <main className="fb-container max-w-3xl space-y-4 pt-4">
      <Breadcrumbs items={[{ name: t.nav.home, path: '/' }, { name: item, path: `/product/${p.slug}` }, { name: t.reviews.title, path: `/product/${p.slug}/reviews` }]} />
      <h1 className="fb-display text-2xl">{t.reviews.pageTitle(item)}</h1>
      {summary && summary.count ? <ReviewBars s={summary} lang={lang} /> : <p className="text-base text-ink-3">{t.reviews.none} {t.reviews.howTo}</p>}
      <ul id="rows" className="rounded-2xl border border-line bg-card px-4">{list.items.map((r, i) => <ReviewItem key={i} r={r} lang={lang} />)}</ul>
      <MoreRows id="rows" href={`/product/${p.slug}/reviews`} page={list.meta.page} pages={Math.ceil(list.meta.total / list.meta.perPage)} className="rounded-2xl border border-line bg-card px-4 empty:hidden" />
      <noscript><Pagination lang={lang} basePath={`/product/${p.slug}/reviews`} meta={list.meta} /></noscript>
      <Link href={`/product/${p.slug}`} className="inline-flex min-h-12 items-center text-base font-semibold text-em-700">← {t.reviews.backToItem}</Link>
    </main>
  );
}
