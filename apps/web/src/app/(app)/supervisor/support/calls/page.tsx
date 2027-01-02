import Link from 'next/link';
import type { ReactNode } from 'react';
import type { CallLogRow } from '@fb/shared-types';
import { CallLogTable } from '@/components/call/CallLogTable';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P6b — call log (C136: no recording, only who / when / how long). */
export default async function Page(): Promise<ReactNode> {
  const rows = await authed<CallLogRow[]>('/admin/support/calls?perPage=100').catch(() => [] as CallLogRow[]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Call log</h1>
        <Link href="/supervisor/support" className="text-base">← Customer care</Link>
      </div>
      <p className="text-base text-ink-3">Calls are never recorded — only who called whom, when, and for how long. Max length: Settings → Communication.</p>
      <CallLogTable rows={rows} />
    </div>
  );
}
