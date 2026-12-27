import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { DoctorDept } from '@fb/shared-types';
import { DoctorList, type PublicDoctor } from '@/components/DoctorList';
import { JoinButton } from '@/components/JoinButton';
import { JsonLd } from '@/components/JsonLd';
import { Breadcrumbs } from '@/components/list';
import { ApiError, api } from '@/lib/api';
import { pickNs } from '@/lib/i18n/pick';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const revalidate = 60;

type P = { params: Promise<{ slug: string }> };
async function load(slug: string): Promise<{ dept: DoctorDept; top: DoctorDept; small: DoctorDept[] }> {
  const all = await api<DoctorDept[]>('/doctors/depts', { revalidate: 60 }).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  const dept = all.find((d) => d.slug === slug);
  if (!dept) notFound();
  const top = all.find((d) => d.id === dept.parentId) ?? dept;
  return { dept, top, small: all.filter((d) => d.parentId === top.id) };
}

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { dept } = await load((await params).slug);
  const m = buildMetadata({ title: `${dept.nameHi} — वीडियो पर डॉक्टर`, description: `${dept.nameHi}${dept.hintHi ? ` (${dept.hintHi})` : ''} के पंजीकृत डॉक्टर से घर बैठे वीडियो पर सलाह। समय चुनें, फ़ीस पहले दें।`, path: `/doctors/vibhag/${dept.slug}` });
  return dept.doctors ? m : { ...m, robots: { index: false, follow: true } }; // an empty department is not offered to search engines
}

/** v2 P14f (C199) — one department: its small ones on top, its doctors below. */
export default async function Page({ params }: P): Promise<ReactNode> {
  const [lang, { dept, top, small }] = await Promise.all([currentLang(), params.then((p) => load(p.slug))]);
  const list = await api<PublicDoctor[]>(`/doctors?dept=${dept.slug}`, { revalidate: 60 });
  const t = pickNs(lang, { consult: nsConsult }).consult;
  const name = (d: DoctorDept): string => (lang === 'hi' ? d.nameHi : d.nameEn);
  const crumbs = [
    { name: lang === 'hi' ? 'होम' : 'Home', path: '/' },
    { name: t.title, path: '/doctors' },
    { name: name(dept), path: `/doctors/vibhag/${dept.slug}` },
  ];
  const chip = (d: DoctorDept, label: string): ReactNode => (
    <Link key={d.id} href={`/doctors/vibhag/${d.slug}`} prefetch={false} aria-current={d.id === dept.id ? 'page' : undefined} className={`inline-flex min-h-11 items-center rounded-full border px-4 text-base no-underline ${d.id === dept.id ? 'border-em-700 bg-em-700 font-semibold text-white' : 'border-line-2 bg-card text-ink'}`}>
      {label}
      {d.doctors && d.id !== top.id ? ` · ${d.doctors}` : ''}
    </Link>
  );
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <Breadcrumbs items={crumbs} />
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold">{name(dept)}</h1>
        <JoinButton lang={lang} role="DOCTOR" />
      </div>
      {small.length ? (
        <nav aria-label={name(top)} className="flex flex-wrap gap-2">
          {chip(top, t.whole)}
          {small.map((d) => chip(d, name(d)))}
        </nav>
      ) : null}
      {list.length ? <DoctorList lang={lang} list={list} /> : <p className="fb-card p-4 text-base text-ink-2">{t.noneInDept}</p>}
      <Link href="/doctors" className="inline-flex min-h-11 items-center text-base font-semibold text-em-700">
        {t.allDepts}
      </Link>
    </div>
  );
}
