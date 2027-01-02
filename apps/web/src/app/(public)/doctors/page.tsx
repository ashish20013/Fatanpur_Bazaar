import { JoinButton } from '@/components/JoinButton';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { DoctorDept } from '@fb/shared-types';
import { Breadcrumbs } from '@/components/list';
import { JsonLd } from '@/components/JsonLd';
import { DoctorList, type PublicDoctor } from '@/components/DoctorList';
import { ApiError, api } from '@/lib/api';
import { pickNs } from '@/lib/i18n/pick';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const revalidate = 120;

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'डॉक्टर से परामर्श', description: 'रानीगंज, प्रतापगढ़ के गाँवों के लिए पंजीकृत डॉक्टर से वीडियो पर सलाह — समय चुनें, फ़ीस पहले दें।', path: '/doctors' });
}

/** v2 P9d-2 (C158) — verified, listed doctors. 404 while `doctor` is off (the API says so). No phone numbers. */
export default async function Page(): Promise<ReactNode> {
  const lang = await currentLang();
  const t = pickNs(lang, { consult: nsConsult }).consult;
  let list: PublicDoctor[];
  let depts: DoctorDept[];
  try {
    [list, depts] = await Promise.all([api<PublicDoctor[]>('/doctors', { revalidate: 60 }), api<DoctorDept[]>('/doctors/depts', { revalidate: 60 })]);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const crumbs = [
    { name: lang === 'hi' ? 'होम' : 'Home', path: '/' },
    { name: t.title, path: '/doctors' },
  ];
  const few = list.length > 0 && list.length <= 6; // a handful: show them before twenty departments
  const doctors = (
    <section className="space-y-3">
      {list.length ? <h2 className="text-lg font-bold">{t.allDocs}</h2> : <p className="fb-card p-4 text-base text-ink-2">{t.empty}</p>}
      <DoctorList lang={lang} list={list} />
    </section>
  );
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
      {few ? doctors : null}
      <section aria-labelledby="depts">
        <h2 id="depts" className="mb-2 text-lg font-bold">{t.depts}</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {depts.filter((d) => d.parentId === null).map((d) => {
            const hint = lang === 'hi' ? d.hintHi : d.hintEn;
            return (
              <li key={d.id}>
                <Link href={`/doctors/vibhag/${d.slug}`} prefetch={false} className="flex min-h-14 items-center gap-3 rounded border border-line bg-card px-3 py-2 no-underline">
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold text-ink">{lang === 'hi' ? d.nameHi : d.nameEn}</span>
                    {hint ? <span className="block text-sm text-ink-2">{hint}</span> : null}
                  </span>
                  <span className={`shrink-0 text-sm ${d.doctors ? 'font-semibold text-em-700' : 'text-ink-3'}`}>{t.inDept(d.doctors)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      {few ? null : doctors}
    </div>
  );
}
