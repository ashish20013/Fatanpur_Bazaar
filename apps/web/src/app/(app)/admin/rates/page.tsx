import type { ReactNode } from 'react';
import type { RateBoardView } from '@fb/shared-types';
import { RatesAdmin } from '@/components/admin/RatesAdmin';
import { authed } from '@/lib/data';
import { SITE_URL } from '@/lib/env';

export const dynamic = 'force-dynamic';

/** v2 P9a (C152) — today's rates (farm, mandi, gold/silver). API gate: rates.manage. */
export default async function Page(): Promise<ReactNode> {
  const boards = await authed<RateBoardView[]>('/admin/rates');
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Today&apos;s rates</h1>
      <p className="text-base text-ink-3">Type the rates you got today. Only changed rows are saved; every change is kept in the history and the audit log.</p>
      <RatesAdmin boards={boards} publicBase={SITE_URL} />
    </div>
  );
}
