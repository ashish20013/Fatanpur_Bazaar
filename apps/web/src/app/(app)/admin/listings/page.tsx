import type { ReactNode } from 'react';
import type { ListingView } from '@fb/shared-types';
import { ListingsAdmin } from '@/components/admin/ListingsAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P9b-2 (C154) — school / coaching listings to review. API gate: content.manage. */
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }): Promise<ReactNode> {
  const sp = await searchParams;
  const status = sp.status === 'APPROVED' || sp.status === 'REJECTED' || sp.status === 'ARCHIVED' ? sp.status : 'PENDING';
  const rows = await authed<ListingView[]>(`/admin/listings?status=${status}&perPage=100`);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Schools &amp; coaching</h1>
      <p className="text-base text-ink-3">Listings people sent. Only approved ones are public (while &quot;Schools &amp; coaching&quot; is on in Features). Phone numbers are refused by the server.</p>
      <ListingsAdmin rows={rows} status={status} />
    </div>
  );
}
