import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type RideVehicle } from '@fb/shared-types';
import { RideVehicles } from '@/components/delivery/RideVehicles';
import { authed, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { rideVehicles as nsRide } from '@/lib/i18n/ns/rideVehicles';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P10a — the rider's ride vehicles and papers (flag `rides`). */
export default async function Page(): Promise<ReactNode> {
  const [lang, s] = await Promise.all([staffLang(), getSettings()]);
  if (!isFeatureOn(s.raw, 'rides')) notFound();
  const list = await authed<RideVehicle[]>('/rider/ride-vehicles').catch(() => [] as RideVehicle[]);
  const t = pickNs(lang, { r: nsRide }).r;
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.title}</h1>
      <RideVehicles lang={lang} initial={list} />
    </div>
  );
}
