import type { ReactNode } from 'react';
import { RideSosAdmin, type RideSos } from '@/components/admin/RideSosAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P10c — ride SOS (customer care or rides.verify). */
export default async function Page(): Promise<ReactNode> {
  const rows = await authed<RideSos[]>('/admin/ride-sos?open=1');
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Ride SOS</h1>
      <RideSosAdmin initial={rows} />
    </div>
  );
}
