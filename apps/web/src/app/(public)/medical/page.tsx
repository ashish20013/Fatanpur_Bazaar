import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { AddressView, MedItemCard, MedStoreCard } from '@fb/shared-types';
import { Breadcrumbs } from '@/components/list';
import { JoinButton } from '@/components/JoinButton';
import { JsonLd } from '@/components/JsonLd';
import { MedShop, SendParchi } from '@/components/medical/MedShop';
import { ApiError, api } from '@/lib/api';
import { authed, getMe } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'मेडिकल स्टोर से दवा घर मंगाएँ', description: 'रानीगंज, प्रतापगढ़ की लाइसेंस वाली मेडिकल दुकानों से दवा घर मंगाएँ। डॉक्टर की पर्ची की फ़ोटो भेजें या सूची से चुनें। बिल पर बैच और एक्सपायरी लिखी मिलती है।', path: '/medical' });
}

/** v2 P14g (C204, C205) — medicines of verified stores, and a prescription for whichever store has it. 404 while it is off. */
export default async function Page(): Promise<ReactNode> {
  const [lang, me] = await Promise.all([currentLang(), getMe()]);
  const m = pickNs(lang, { m: nsMed }).m;
  const [stores, found] = await Promise.all([api<MedStoreCard[]>('/med/stores', { revalidate: 0 }), api<{ items: MedItemCard[]; total: number }>('/med/items', { revalidate: 0 })]).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  const addresses = me ? await authed<AddressView[]>('/users/me/addresses').catch(() => [] as AddressView[]) : [];
  const crumbs = [{ name: lang === 'hi' ? 'होम' : 'Home', path: '/' }, { name: m.title, path: '/medical' }];
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <Breadcrumbs items={crumbs} />
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold">{m.title}</h1>
        <JoinButton lang={lang} role="SELLER" slug="medical-store" label={m.join} />
      </div>
      <p className="text-base text-ink-2">{m.lead}</p>
      <MedShop lang={lang} stores={stores} initial={found} addresses={addresses} loggedIn={Boolean(me)}>
        <SendParchi lang={lang} addresses={addresses} loggedIn={Boolean(me)} />
      </MedShop>
      {stores.length ? (
        <section aria-labelledby="med-stores" className="space-y-2">
          <h2 id="med-stores" className="text-lg font-bold">{m.stores}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {stores.map((s) => (
              <li key={s.id} className="rounded border border-line bg-card p-3 text-base">
                <b>{s.name}</b>
                {s.isOpen ? null : <span className="text-ink-3"> · {m.shut}</span>}
                {s.address ? <span className="block text-sm text-ink-2">{s.address}</span> : null}
                <span className="block text-sm text-ink-2">{m.licence} {s.licenceNo} · {m.pharmacist} {s.pharmacist}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="fb-card bg-au-50 p-3 text-sm text-ink-2">{m.emergency}</p>
      <p className="text-sm text-ink-3">{m.notSeller}</p>
    </div>
  );
}
