import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { WORK_GROUPS, type WorkType } from '@fb/shared-types';
import { JoinButton } from '@/components/JoinButton';
import { JsonLd } from '@/components/JsonLd';
import { Icon } from '@/components/icons';
import { ApiError, api } from '@/lib/api';
import { pickNs } from '@/lib/i18n/pick';
import { work as nsWork } from '@/lib/i18n/ns/work';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const revalidate = 120;

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'मिस्त्री और मज़दूर बुक करें', description: 'रानीगंज, प्रतापगढ़ के गाँवों में बिजली मिस्त्री, प्लंबर, राजमिस्त्री, लेबर और धान-गेहूँ के काम के लिए आदमी — दाम देखें, समय चुनें।', path: '/sevayen' });
}

/** v2 P14e (C195) — kinds of work, by group. 404 while the owner keeps services off (the API says so). */
export default async function Page(): Promise<ReactNode> {
  const lang = await currentLang();
  const w = pickNs(lang, { w: nsWork }).w;
  const types = await api<WorkType[]>('/work/types', { revalidate: 60 }).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd([{ name: lang === 'hi' ? 'होम' : 'Home', path: '/' }, { name: w.title, path: '/sevayen' }])} />
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold">{w.title}</h1>
        <JoinButton lang={lang} role="WORKER" slug="sevayen" />
      </div>
      <p className="text-base text-ink-2">{w.lead}</p>
      {WORK_GROUPS.map((g) => {
        const list = types.filter((t) => t.group === g);
        return list.length ? (
          <section key={g} aria-labelledby={`g-${g}`}>
            <h2 id={`g-${g}`} className="mb-2 text-lg font-bold">{w.group[g]}</h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {list.map((t) => {
                const hint = lang === 'hi' ? t.hintHi : t.hintEn;
                return (
                  <li key={t.id}>
                    <Link href={`/sevayen/${t.slug}`} prefetch={false} className="flex min-h-14 items-center gap-3 rounded border border-line bg-card px-3 py-2 no-underline">
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-semibold text-ink">{lang === 'hi' ? t.nameHi : t.nameEn}</span>
                        {hint ? <span className="block text-sm text-ink-2">{hint}</span> : null}
                      </span>
                      <span className={`shrink-0 text-sm ${t.people ? 'font-semibold text-em-700' : 'text-ink-3'}`}>{w.people(t.people)}</span>
                      <Icon name="chevron-right" size={18} className="shrink-0 text-ink-3" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null;
      })}
    </div>
  );
}
