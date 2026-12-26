import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import type { BulkView } from '@fb/shared-types';
import { BulkDetail } from '@/components/BulkDetail';
import { ApiError } from '@/lib/api';
import { authed } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P11d — one big order (own only; the API answers 404 for anyone else's). */
export default async function Page({ params, searchParams }: { params: Promise<{ no: string }>; searchParams: Promise<{ check?: string }> }): Promise<ReactNode> {
  const [{ no }, sp, lang] = await Promise.all([params, searchParams, currentLang()]);
  if (!/^BK-\d{8}-\d{4,6}$/.test(no)) notFound();
  let c: BulkView;
  try {
    c = await authed<BulkView>(`/bulk-requests/${no}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const wallet = await authed<{ balance: string }>('/users/me/wallet').catch(() => ({ balance: '0.00' }));
  return <BulkDetail key={`${c.status}-${c.quoteVersion}`} lang={lang} initial={c} balance={wallet.balance} check={sp.check === '1'} />;
}
