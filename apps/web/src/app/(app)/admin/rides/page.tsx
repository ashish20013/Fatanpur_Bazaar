import type { ReactNode } from 'react';
import Link from 'next/link';
import { RidesAdmin, type AdminRide } from '@/components/admin/RidesAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P10b — every ride (rides.verify): waiting ones first; assign a ready rider or cancel with a full refund. */
export default async function Page(): Promise<ReactNode> {
  const [data, sos] = await Promise.all([authed<{ items: AdminRide[]; total: number }>('/admin/rides'), authed<unknown[]>('/admin/ride-sos?open=1').catch(() => [] as unknown[])]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Rides</h1>
      {sos.length ? (
        <Link href="ride-sos" className="block rounded border border-danger bg-card p-3 text-base font-bold text-danger">
          🚨 {sos.length} open ride SOS — open
        </Link>
      ) : null}
      <RidesAdmin initial={data} />
    </div>
  );
}
