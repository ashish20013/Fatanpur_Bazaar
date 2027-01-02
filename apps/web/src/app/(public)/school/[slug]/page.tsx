import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { ListingView } from '@fb/shared-types';
import { Breadcrumbs } from '@/components/list';
import { CardPhoto, CardVideo, RatingLine } from '@/components/service/CardPhoto';
import { RateSchool } from '@/components/service/RateService';
import { ServiceReviews } from '@/components/service/ServiceReviews';
import { JsonLd } from '@/components/JsonLd';
import { buttonClass } from '@/components/ui';
import { ApiError, publicApi } from '@/lib/api';
import { SITE_URL } from '@/lib/env';
import { pickNs } from '@/lib/i18n/pick';
import { schools as nsSchools } from '@/lib/i18n/ns/schools';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const revalidate = 300;
type Params = { params: Promise<{ slug: string }> };

async function load(slug: string): Promise<ListingView | null> {
  if (!/^[a-z0-9-]{2,160}$/.test(slug)) return null;
  try {
    return await publicApi<ListingView>(`/listings/${slug}`, 300);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const l = await load(slug);
  if (!l) return buildMetadata({ title: 'नहीं मिला', description: 'यह पेज नहीं मिला', path: `/school/${slug}`, noindex: true });
  return buildMetadata({ title: `${l.name}, ${l.villageHi ?? l.villageText}`, description: `${{ SCHOOL: 'स्कूल', COACHING: 'कोचिंग', LIBRARY: 'लाइब्रेरी' }[l.kind]} — कक्षाएँ ${l.classes}${l.feesText ? `, फ़ीस ${l.feesText}` : ''}। ${l.address}`.slice(0, 160), path: `/school/${l.slug}` });
}

/** v2 P9b-2 (C154) — one school / coaching listing. Contact = an enquiry through customer care (no phone number). */
export default async function Page({ params }: Params): Promise<ReactNode> {
  const { slug } = await params;
  const [l, lang] = await Promise.all([load(slug), currentLang()]);
  if (!l) notFound();
  const t = pickNs(lang, { schools: nsSchools }).schools;
  const village = lang === 'hi' ? (l.villageHi ?? l.villageText) : l.villageText;
  const crumbs = [
    { name: lang === 'hi' ? 'होम' : 'Home', path: '/' },
    { name: t.title, path: '/school' },
    { name: l.name, path: `/school/${l.slug}` },
  ];
  const row = (k: string, v: string | null) =>
    v ? (
      <div className="flex gap-2">
        <dt className="min-w-24 text-ink-3">{k}</dt>
        <dd>{v}</dd>
      </div>
    ) : null;
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd
        data={[
          breadcrumbLd(crumbs),
          { '@context': 'https://schema.org', '@type': { SCHOOL: 'School', COACHING: 'EducationalOrganization', LIBRARY: 'Library' }[l.kind], name: l.name, url: `${SITE_URL}/school/${l.slug}`, address: { '@type': 'PostalAddress', streetAddress: l.address, addressLocality: village, addressRegion: 'Uttar Pradesh', addressCountry: 'IN' } },
        ]}
      />
      <Breadcrumbs items={crumbs} />
      <CardPhoto photo={l.photo} alt={l.name} big />
      <CardVideo video={l.video} name={l.name} lang={lang} />
      <h1 className="text-xl font-bold">{l.name}</h1>
      <RatingLine rating={l.rating} lang={lang} />
      <p className="text-base text-ink-2">
        {t[l.kind]} · {village}
      </p>
      <dl className="fb-card space-y-2 p-4 text-base">
        {row(t.classes, l.classes)}
        {row(t.medium, l.medium)}
        {row(t.fees, l.feesText)}
        {row(t.timings, l.timings)}
        {row(t.address, l.address)}
        {row(t.about, l.about)}
      </dl>
      <div className="space-y-1">
        <Link href={`/chat?msg=${encodeURIComponent(t.enquireMsg(l.name, village))}`} prefetch={false} className={buttonClass('primary', 'lg')}>
          {t.enquire}
        </Link>
        <p className="text-sm text-ink-3">{t.enquireHint}</p>
      </div>
      <p className="text-sm text-ink-3">{t.note}</p>
      <ServiceReviews lang={lang} subject="LISTING" id={l.id} rating={l.rating} wide />
      <RateSchool lang={lang} id={l.id} />
    </div>
  );
}
