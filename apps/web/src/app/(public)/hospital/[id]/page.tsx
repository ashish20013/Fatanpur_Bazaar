import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { HOSPITAL_TYPES, sayTime, type AddressView, type CareCentreCard, type CareServiceCard } from '@fb/shared-types';
import { Breadcrumbs } from '@/components/list';
import { CardPhoto, CardVideo, RatingLine } from '@/components/service/CardPhoto';
import { ServiceReviews } from '@/components/service/ServiceReviews';
import { JsonLd } from '@/components/JsonLd';
import { CareShop } from '@/components/care/CareShop';
import { ApiError, api } from '@/lib/api';
import { authed, getMe, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { care as nsCare } from '@/lib/i18n/ns/care';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ id: string }> };
async function one(id: string): Promise<CareCentreCard> {
  if (!/^\d{1,10}$/.test(id)) notFound();
  return api<CareCentreCard>(`/care/centres/${id}`, { revalidate: 0 }).then(
    (c) => (c.kind === 'HOSPITAL' ? c : notFound()),
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 404) notFound();
      throw e;
    },
  );
}

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const h = await one((await params).id);
  return buildMetadata({ title: `${h.name}: सेवाएँ और दाम`, description: `${h.name}${h.address ? `, ${h.address}` : ''}। ${h.depts.map((d) => d.nameHi).slice(0, 6).join(', ')}। फ़ीस, बेड और ऑपरेशन के दाम देखें और समय बुक करें।`, path: `/hospital/${h.id}` });
}

/** v2 P14i (C218, C219) — one hospital: what it has, what it costs, and booking it. */
export default async function Page({ params }: P): Promise<ReactNode> {
  const { id } = await params;
  const [h, lang, me, settings] = await Promise.all([one(id), currentLang(), getMe(), getSettings()]);
  const m = pickNs(lang, { m: nsCare }).m;
  const found = await api<{ items: CareServiceCard[]; total: number }>(`/care/services?kind=HOSPITAL&centre=${h.id}`, { revalidate: 0 });
  const addresses = me ? await authed<AddressView[]>('/users/me/addresses').catch(() => [] as AddressView[]) : [];
  const crumbs = [{ name: lang === 'hi' ? 'होम' : 'Home', path: '/' }, { name: m.hTitle, path: '/hospital' }, { name: h.name, path: `/hospital/${h.id}` }];
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'Hospital', name: h.name, ...(h.address ? { address: h.address } : {}), ...(h.emergency ? { openingHours: 'Mo-Su 00:00-23:59' } : {}) }} />
      <Breadcrumbs items={crumbs} />
      <div className="space-y-1 text-base">
        <CardPhoto photo={h.photo} alt={h.name} big />
        <CardVideo video={h.video} name={h.name} lang={lang} />
        <h1 className="text-xl font-bold">{h.name}</h1>
        <RatingLine rating={h.rating} lang={lang} />
        {h.address ? <p className="text-ink-2">{h.address}</p> : null}
        <p className="font-semibold text-em-700">{[h.emergency ? m.hEmergency : m.hours(sayTime(h.openFrom, lang), sayTime(h.openTo, lang)), h.ambulanceFee !== null ? `${m.hAmbulance} ₹${Number(h.ambulanceFee)}` : ''].filter(Boolean).join(' · ')}{h.isOpen ? '' : ` · ${m.shut}`}</p>
        {h.depts.length ? <p>{h.depts.map((d) => (lang === 'hi' ? d.nameHi : d.nameEn)).join(', ')}</p> : null}
        {h.about ? <p className="text-ink-2">{h.about}</p> : null}
        <p className="text-sm text-ink-2">{m.regNo} {h.regNo} · {h.doctor}</p>
      </div>
      <CareShop lang={lang} hospitalId={h.id} types={HOSPITAL_TYPES.filter((t) => found.items.length < found.total || found.items.some((s) => s.type === t))} initial={found} hasCentres addresses={addresses} loggedIn={Boolean(me)} myName={me?.name ?? ''} daysAhead={Math.min(30, Number(settings.raw.care_days_ahead ?? 7))} />
      <ServiceReviews lang={lang} subject="SELLER" id={h.id} rating={h.rating} wide />
    </div>
  );
}
