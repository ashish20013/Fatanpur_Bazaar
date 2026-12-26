import Link from 'next/link';
import type { ReactNode } from 'react';
import { ConsultsAdmin, type AdminConsult } from '@/components/admin/ConsultsAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

const STATUSES = ['CONFIRMED', 'PENDING_PAYMENT', 'COMPLETED', 'CANCELLED', 'EXPIRED'] as const;

/** v2 P9d-2 (C158) — consultations. API gate: doctors.verify. */
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }): Promise<ReactNode> {
  const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status : 'CONFIRMED';
  const r = await authed<{ items: AdminConsult[]; total: number }>(`/admin/consultations?status=${status}`);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Doctor consultations</h1>
      <p className="text-base text-ink-3">A consultation still open hours after its time is marked overdue and you are alerted: ask the doctor, or cancel it here — the patient gets the whole fee back.</p>
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin/consultations?status=${s}`} aria-current={s === status ? 'page' : undefined} className={`inline-flex min-h-11 items-center rounded-full border px-3 text-sm font-semibold ${s === status ? 'border-em-700 bg-em-700 text-white' : 'border-line'}`}>
            {s}
          </Link>
        ))}
      </div>
      <ConsultsAdmin rows={r.items} />
    </div>
  );
}
