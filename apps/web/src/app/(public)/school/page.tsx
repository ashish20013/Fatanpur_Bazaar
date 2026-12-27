import { JoinButton } from '@/components/JoinButton';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { LISTING_KINDS, type ListingView } from '@fb/shared-types';
import { MoreRows } from '@/components/MoreRows';
import { Breadcrumbs, Pagination } from '@/components/list';
import { CardPhoto, RatingLine } from '@/components/service/CardPhoto';
import { JsonLd } from '@/components/JsonLd';
import { ApiError, apiPaged } from '@/lib/api';
import { pickNs } from '@/lib/i18n/pick';
import { schools as nsSchools } from '@/lib/i18n/ns/schools';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const revalidate = 300;

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'स्कूल, कोचिंग और लाइब्रेरी', description: 'फतनपुर बाज़ार, रानीगंज के आस-पास के गाँवों के स्कूल, कोचिंग और लाइब्रेरी — कक्षाएँ, माध्यम, फ़ीस और समय।', path: '/school' });
}

type SP = { searchParams: Promise<{ kind?: string; page?: string }> };

/** v2 P9b-2 (C154) — approved school / coaching listings. 404 while the `schools` feature is off (the API says so). */
export default async function Page({ searchParams }: SP): Promise<ReactNode> {
  const [lang, sp] = await Promise.all([currentLang(), searchParams]);
  const t = pickNs(lang, { schools: nsSchools }).schools;
  const kind = LISTING_KINDS.find((k) => k === sp.kind) ?? null;
  const page = Math.max(1, Math.min(100, Number(sp.page ?? 1) || 1));
  let list;
  try {
    list = await apiPaged<ListingView>(`/listings?page=${page}&perPage=24${kind ? `&kind=${kind}` : ''}`, { revalidate: 300 });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const crumbs = [
    { name: lang === 'hi' ? 'होम' : 'Home', path: '/' },
    { name: t.title, path: '/school' },
  ];
  const chip = (k: string | null, label: string) => (
    <Link key={label} href={k ? `/school?kind=${k}` : '/school'} aria-current={kind === k ? 'page' : undefined} className={`inline-flex min-h-12 items-center rounded-full border px-4 text-base font-semibold ${kind === k ? 'border-em-700 bg-em-700 text-white' : 'border-line bg-card text-ink-2'}`}>
      {label}
    </Link>
  );
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <Breadcrumbs items={crumbs} />
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold">{t.title}</h1>
        <JoinButton lang={lang} role="SCHOOL" />
      </div>
      <p className="text-base text-ink-2">{t.lead}</p>
      <div className="flex flex-wrap gap-2">
        {chip(null, t.all)}
        {LISTING_KINDS.map((k) => chip(k, t[k]))}
      </div>
      {list.items.length === 0 ? <p className="fb-card p-4 text-base text-ink-2">{t.empty}</p> : null}
      <ul id="rows" className="space-y-2">
        {list.items.map((l) => (
          <li key={l.id}>
            <Link href={`/school/${l.slug}`} className="fb-card block space-y-1 p-3 no-underline">
              <span className="flex gap-3">
                <CardPhoto photo={l.photo} alt={l.name} />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-base font-semibold text-ink">{l.name}</span>
                    <span className="rounded-full bg-paper-2 px-2 py-0.5 text-sm text-ink-2">{t[l.kind]}</span>
                  </span>
                  <span className="block text-sm text-ink-3">
                    {l.villageHi && lang === 'hi' ? l.villageHi : l.villageText} · {t.classes}: {l.classes}
                    {l.medium ? ` · ${l.medium}` : ''}
                  </span>
                  {l.feesText ? (
                    <span className="block text-sm text-ink-2">
                      {t.fees}: {l.feesText}
                    </span>
                  ) : null}
                  <RatingLine rating={l.rating} lang={lang} />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <MoreRows id="rows" href={kind ? `/school?kind=${kind}` : '/school'} page={list.meta.page} pages={Math.ceil(list.meta.total / list.meta.perPage)} className="space-y-2" />
      <noscript>
        <Pagination lang={lang} basePath="/school" meta={list.meta} query={kind ? `kind=${kind}` : ''} />
      </noscript>
    </div>
  );
}
