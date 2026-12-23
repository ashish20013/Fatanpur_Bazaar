import type { ReactNode } from 'react';
import { EscalationsBoard, type EscRow } from '@/components/admin/EscalationsBoard';
import type { EscStats } from '@/components/admin/EscalationChart';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P9c (C155) — escalation record + chart. API gate: orders.view. */
export default async function Page({ searchParams }: { searchParams: Promise<{ days?: string; open?: string }> }): Promise<ReactNode> {
  const sp = await searchParams;
  const days = [7, 14, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 14;
  const open = sp.open === '1';
  const [stats, rows] = await Promise.all([authed<EscStats>(`/admin/escalations/stats?days=${days}`), authed<EscRow[]>(`/admin/escalations?perPage=50${open ? '&open=1' : ''}`)]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Escalations</h1>
      <p className="text-base text-ink-3">Every time an order, a shop or a worker kept people waiting and the admin was called — how long it waited, and how it was solved.</p>
      <EscalationsBoard stats={stats} rows={rows} base="/supervisor/escalations" open={open} days={days} />
    </div>
  );
}
