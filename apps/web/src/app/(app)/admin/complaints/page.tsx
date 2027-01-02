import type { ReactNode } from 'react';
import type { ComplaintView } from '@fb/shared-types';
import { ComplaintsAdmin } from '@/components/admin/ComplaintsAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P8a — complaints after delivery (A42). API gate: support.manage. */
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }): Promise<ReactNode> {
  const raw = (await searchParams).status ?? 'OPEN';
  const status = ['OPEN', 'REFUNDED', 'REJECTED', 'ALL'].includes(raw) ? raw : 'OPEN';
  const rows = await authed<ComplaintView[]>(`/admin/complaints?status=${status}`);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Complaints</h1>
      <p className="text-base text-ink-3">Damaged / wrong / missing goods reported within the window after delivery (Settings → Order). Refund goes to the customer&apos;s wallet; a shop&apos;s share comes off its account.</p>
      <ComplaintsAdmin rows={rows} status={status} />
    </div>
  );
}
