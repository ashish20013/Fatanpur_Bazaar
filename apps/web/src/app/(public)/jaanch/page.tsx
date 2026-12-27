import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CARE_TYPES, sayTime, type AddressView, type CareCentreCard, type CareServiceCard } from '@fb/shared-types';
import { Breadcrumbs } from '@/components/list';
import { JoinButton } from '@/components/JoinButton';
import { JsonLd } from '@/components/JsonLd';
import { CareShop } from '@/components/care/CareShop';
import { ApiError, api } from '@/lib/api';
import { authed, getMe, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { care as nsCare } from '@/lib/i18n/ns/care';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'ख़ून की जाँच घर से, एक्स-रे और अल्ट्रासाउंड बुकिंग', description: 'रानीगंज, प्रतापगढ़ में ख़ून-पेशाब की जाँच का सैंपल घर से दें, एक्स-रे और अल्ट्रासाउंड का समय बुक करें। दाम पहले से लिखे हैं, रिपोर्ट मोबाइल पर मिलती है।', path: '/jaanch' });
}

/** v2 P14h (C212) — tests of every verified centre. 404 while it is off. */
export default async function Page(): Promise<ReactNode> {
  const [lang, me, settings] = await Promise.all([currentLang(), getMe(), getSettings()]);
  const m = pickNs(lang, { m: nsCare }).m;
  const [centres, found] = await Promise.all([api<CareCentreCard[]>('/care/centres', { revalidate: 0 }), api<{ items: CareServiceCard[]; total: number }>('/care/services', { revalidate: 0 })]).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  const addresses = me ? await authed<AddressView[]>('/users/me/addresses').catch(() => [] as AddressView[]) : [];
  const crumbs = [{ name: lang === 'hi' ? 'होम' : 'Home', path: '/' }, { name: m.title, path: '/jaanch' }];
  const types = CARE_TYPES.filter((t) => found.items.length < found.total || found.items.some((s) => s.type === t));
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <Breadcrumbs items={crumbs} />
      <div className="flex items-start gap-3">
        <h1 className="text-xl font-bold">{m.title}</h1>
        <JoinButton lang={lang} role="SELLER" slug="jaanch-kendra" label={m.join} />
      </div>
      <p className="text-base text-ink-2">{m.lead}</p>
      <CareShop lang={lang} types={types} initial={found} hasCentres={centres.length > 0} addresses={addresses} loggedIn={Boolean(me)} myName={me?.name ?? ''} daysAhead={Math.min(30, Number(settings.raw.care_days_ahead ?? 7))} />
      {centres.length ? (
        <section aria-labelledby="care-centres" className="space-y-2">
          <h2 id="care-centres" className="text-lg font-bold">{m.centres}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {centres.map((c) => (
              <li key={c.id} className="rounded border border-line bg-card p-3 text-base">
                <b>{c.name}</b>{c.isOpen ? null : <span className="text-ink-3"> · {m.shut}</span>}
                <span className="block text-sm text-ink-2">{m.kinds[c.kind]}{c.address ? ` · ${c.address}` : ''}</span>
                <span className="block text-sm text-ink-2">{m.hours(sayTime(c.openFrom, lang), sayTime(c.openTo, lang))}</span>
                <span className="block text-sm text-ink-2">{m.regNo} {c.regNo} · {c.doctor}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="fb-card bg-au-50 p-3 text-sm text-ink-2">{m.law}</p>
    </div>
  );
}
