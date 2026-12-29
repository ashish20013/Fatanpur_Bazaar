import { Trail } from '@/components/Trail';
import { JoinButton } from '@/components/JoinButton';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { AddressView, RideOptionsView, RideVehicleCard } from '@fb/shared-types';
import { RideBook } from '@/components/RideBook';
import { RideLater } from '@/components/deals/RideLater';
import { api } from '@/lib/api';
import { authed, getMe, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return { ...buildMetadata({ title: 'सवारी बुक करें — बाइक, रिक्शा, कार, बोलेरो', description: 'फतनपुर बाज़ार से बाइक, स्कूटी, बैटरी रिक्शा, कार या बोलेरो — अभी के लिए या आगे के किसी दिन के लिए।', path: '/sawari' }), robots: { index: false, follow: true } };
}

/** v2 P10b (C163) — book a bike / auto / taxi ride (flag `rides` + at least one vehicle type on). */
export default async function Page(): Promise<ReactNode> {
  const [lang, opts, me] = await Promise.all([currentLang(), api<RideOptionsView>('/rides/options', { revalidate: 0 }).catch(() => null), getMe()]);
  if (!opts?.on) notFound();
  const addresses = me ? await authed<AddressView[]>('/users/me/addresses').catch(() => [] as AddressView[]) : [];
  const cards = await api<RideVehicleCard[]>('/ride-later/vehicles', { revalidate: 0 }).catch(() => null);
  const r = pickNs(lang, { r: nsRides }).r;
  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <Trail lang={lang} at={[{ name: r.title, path: '/sawari' }]} />
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold">{r.title}</h1>
        <JoinButton lang={lang} role="DELIVERY_BOY" />
      </div>
      <p className="text-base text-ink-2">{r.intro}</p>
      <RideBook lang={lang} options={opts} addresses={addresses} loggedIn={!!me} map={(await getSettings()).map} />
      {cards ? <RideLater lang={lang} cards={cards} loggedIn={!!me} /> : null}
    </div>
  );
}
