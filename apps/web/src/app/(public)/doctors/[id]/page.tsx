import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Breadcrumbs } from '@/components/list';
import { CardPhoto, CardVideo, RatingLine } from '@/components/service/CardPhoto';
import { ServiceReviews } from '@/components/service/ServiceReviews';
import { JsonLd } from '@/components/JsonLd';
import { ConsultBook, type OpenSlot } from '@/components/ConsultBook';
import { ApiError, api } from '@/lib/api';
import { getMe } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';
import type { PublicDoctor } from '@/components/DoctorList';

export const dynamic = 'force-dynamic';

type P = { params: Promise<{ id: string }> };

async function load(id: string): Promise<PublicDoctor> {
  if (!/^\d{1,12}$/.test(id)) notFound();
  try {
    return await api<PublicDoctor>(`/doctors/${id}`, { revalidate: 60 });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const d = await load((await params).id);
  return buildMetadata({ title: `${d.name} — ${d.speciality}`, description: `${d.name} (${d.qualification}, ${d.speciality}) से वीडियो पर परामर्श — फ़ीस ₹${d.fee}।`, path: `/doctors/${d.id}` });
}

/** v2 P9d-2 (C158) — one doctor: free times, patient details, consent, pay first. */
export default async function Page({ params }: P): Promise<ReactNode> {
  const { id } = await params;
  const [lang, d, me] = await Promise.all([currentLang(), load(id), getMe()]);
  const t = pickNs(lang, { consult: nsConsult }).consult;
  const slots = await api<OpenSlot[]>(`/doctors/${d.id}/slots`, { revalidate: 0 }).catch(() => [] as OpenSlot[]);
  const crumbs = [
    { name: lang === 'hi' ? 'होम' : 'Home', path: '/' },
    { name: t.title, path: '/doctors' },
    { name: d.name, path: `/doctors/${d.id}` },
  ];
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <Breadcrumbs items={crumbs} />
      <div className="fb-card space-y-1 p-4">
        <CardPhoto photo={d.photo} alt={d.name} big />
        <CardVideo video={d.video} name={d.name} lang={lang} />
        <h1 className="text-xl font-bold">{d.name}</h1>
        <RatingLine rating={d.rating} lang={lang} />
        <p className="text-base text-ink-2">
          {d.qualification} · {d.depts?.length ? d.depts.map((x) => (lang === 'hi' ? x.nameHi : x.nameEn)).join(', ') : d.speciality}
          {d.experienceYears ? ` · ${t.years(d.experienceYears)}` : ''}
        </p>
        <p className="text-sm text-ink-3">{t.reg(d.council, d.regNo)}</p>
        {d.languages ? <p className="text-sm text-ink-3">{d.languages}</p> : null}
        {d.about ? <p className="pt-1 text-base text-ink-2">{d.about}</p> : null}
        <p className="pt-1 text-body font-bold tabular-nums">{t.fee(d.fee)}</p>
      </div>
      <p className="fb-card bg-au-50 p-3 text-sm text-ink-2">{t.emergency}</p>
      <ConsultBook lang={lang} doctorId={d.id} fee={d.fee} slots={slots} signedIn={Boolean(me)} defaultName={me?.name ?? ''} />
      <ServiceReviews lang={lang} subject="DOCTOR" id={d.id} rating={d.rating} wide />
    </div>
  );
}
