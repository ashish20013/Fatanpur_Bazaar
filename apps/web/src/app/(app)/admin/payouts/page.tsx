import type { ReactNode } from 'react';
import type { PayoutDue, PayoutRecord } from '@fb/shared-types';
import { PayoutsBoard } from '@/components/admin/PayoutsBoard';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P7b — partner payouts: who is owed, since when, and every payment made (A41, C146). */
export default async function Page(): Promise<ReactNode> {
  const [due, hist] = await Promise.all([authed<PayoutDue[]>('/admin/payouts/due'), authed<PayoutRecord[]>('/admin/payouts')]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Partner payouts</h1>
      <p className="text-base text-ink-3">
        Shops (after commission) and riders, oldest first. Yellow after 12 h, red after 24 h (Settings → Order). Pay from your bank within 24–48 h, then record it here — the
        partner gets a notification and sees it in their statement.
      </p>
      <PayoutsBoard initialDue={due} initialHistory={hist} />
    </div>
  );
}
