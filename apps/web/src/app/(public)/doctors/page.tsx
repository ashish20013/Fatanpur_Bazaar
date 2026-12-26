import { JoinButton } from '@/components/JoinButton';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Breadcrumbs } from '@/components/list';
import { JsonLd } from '@/components/JsonLd';
import { buttonClass } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { pickNs } from '@/lib/i18n/pick';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const revalidate = 120;

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'डॉक्टर से परामर्श', description: 'रानीगंज, प्रतापगढ़ के गाँवों के लिए पंजीकृत डॉक्टर से वीडियो पर सलाह — समय चुनें, फ़ीस पहले दें।', path: '/doctors' });
}

export type PublicDoctor = { id: number; name: string; qualification: string; speciality: string; regNo: string; council: string; experienceYears: number | null; languages: string | null; about: string | null; fee: string; available: boolean };

/** v2 P9d-2 (C158) — verified, listed doctors. 404 while `doctor` is off (the API says so). No phone numbers. */
export default async function Page(): Promise<ReactNode> {
  const lang = await currentLang();
  const t = pickNs(lang, { consult: nsConsult }).consult;
  let list: PublicDoctor[];
  try {
    list = await api<PublicDoctor[]>('/doctors', { revalidate: 120 });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const crumbs = [
    { name: lang === 'hi' ? 'होम' : 'Home', path: '/' },
    { name: t.title, path: '/doctors' },
  ];
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <Breadcrumbs items={crumbs} />
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold">{t.title}</h1>
        <JoinButton lang={lang} role="DOCTOR" />
      </div>
      <p className="text-base text-ink-2">{t.lead}</p>
      <p className="fb-card bg-au-50 p-3 text-sm text-ink-2">{t.emergency}</p>
      {list.length === 0 ? <p className="fb-card p-4 text-base text-ink-2">{t.empty}</p> : null}
      <ul className="space-y-2">
        {list.map((d) => (
          <li key={d.id} className="fb-card space-y-1 p-3">
            <p className="text-body font-semibold">{d.name}</p>
            <p className="text-base text-ink-2">
              {d.qualification} · {d.speciality}
              {d.experienceYears ? ` · ${t.years(d.experienceYears)}` : ''}
            </p>
            <p className="text-sm text-ink-3">{t.reg(d.council, d.regNo)}</p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-body font-bold tabular-nums">{t.fee(d.fee)}</span>
              <Link href={`/doctors/${d.id}`} prefetch={false} className={buttonClass('primary', 'md')}>
                {t.see}
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
