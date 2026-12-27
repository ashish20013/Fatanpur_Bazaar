import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { AddressView, WorkAdCard, WorkType } from '@fb/shared-types';
import { JoinButton } from '@/components/JoinButton';
import { JsonLd } from '@/components/JsonLd';
import { WorkList } from '@/components/work/WorkList';
import { ApiError, api } from '@/lib/api';
import { authed, getMe } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { work as nsWork } from '@/lib/i18n/ns/work';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

type Listed = { type: WorkType; items: WorkAdCard[]; total: number };
const load = (slug: string): Promise<Listed> =>
  api<Listed>(`/work/types/${encodeURIComponent(slug)}`, { revalidate: 0 }).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { type, total } = await load((await params).slug);
  const m = buildMetadata({ title: `${type.nameHi} — रानीगंज, प्रतापगढ़`, description: `${type.nameHi} के लिए आसपास के गाँवों के लोग — दाम देखें, दिन और समय चुनें, फतनपुर बाज़ार पर बुक करें।`, path: `/sevayen/${type.slug}` });
  return total ? m : { ...m, robots: { index: false, follow: true } }; // an empty page is not offered to search engines
}

/** v2 P14e (C195) — people for one kind of work, newest update first. */
export default async function Page({ params }: { params: Promise<{ slug: string }> }): Promise<ReactNode> {
  const [lang, data, me] = await Promise.all([currentLang(), params.then((p) => load(p.slug)), getMe()]);
  const w = pickNs(lang, { w: nsWork }).w;
  const name = lang === 'hi' ? data.type.nameHi : data.type.nameEn;
  const addresses = me ? await authed<AddressView[]>('/users/me/addresses').catch(() => [] as AddressView[]) : [];
  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <JsonLd data={breadcrumbLd([{ name: lang === 'hi' ? 'होम' : 'Home', path: '/' }, { name: w.title, path: '/sevayen' }, { name, path: `/sevayen/${data.type.slug}` }])} />
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold">{name}</h1>
        <JoinButton lang={lang} role="WORKER" slug="sevayen" />
      </div>
      <WorkList lang={lang} slug={data.type.slug} initial={data.items} total={data.total} addresses={addresses} loggedIn={!!me} />
    </div>
  );
}
