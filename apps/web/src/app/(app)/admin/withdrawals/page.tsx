import type { ReactNode } from 'react';
import type { WithdrawalView } from '@fb/shared-types';
import { WithdrawalsBoard } from '@/components/admin/WithdrawalsBoard';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P13 (C181) — wallet money customers want in their bank. */
export default async function Page(): Promise<ReactNode> {
  const [open, done] = await Promise.all([authed<WithdrawalView[]>('/admin/withdrawals'), authed<WithdrawalView[]>('/admin/withdrawals?done=1')]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Wallet to bank</h1>
      <p className="text-base text-ink-3">The amount has already left the customer&apos;s wallet. Send it from your bank first, then record the UTR here. If it cannot be sent, write why — the money goes back to the wallet.</p>
      <WithdrawalsBoard initialOpen={open} initialDone={done} />
    </div>
  );
}
