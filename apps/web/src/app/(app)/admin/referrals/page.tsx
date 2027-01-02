import type { ReactNode } from 'react';
import type { ReferralFunnel, ReferralRow } from '@fb/shared-types';
import { ReferralsAdmin } from '@/components/admin/ReferralsAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P8b — Refer & earn funnel and list (A43). API gate: customers.manage. */
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }): Promise<ReactNode> {
  const raw = (await searchParams).status ?? 'ALL';
  const status = ['ALL', 'PENDING', 'FLAGGED', 'REWARDED'].includes(raw) ? raw : 'ALL';
  const [funnel, rows] = await Promise.all([authed<ReferralFunnel>('/admin/referrals/funnel?days=30'), authed<ReferralRow[]>(`/admin/referrals${status === 'ALL' ? '' : `?status=${status}`}`)]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Refer &amp; earn</h1>
      <p className="text-base text-ink-3">Reward amount, minimum order and daily cap: Settings. A reward is paid only after the friend&apos;s first order is delivered and paid, and every anti-abuse check passes; anything odd waits here as Flagged.</p>
      <ReferralsAdmin funnel={funnel} rows={rows} status={status} />
    </div>
  );
}
