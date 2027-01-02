import type { ReactNode } from 'react';
import { BulkScreen } from '@/components/admin/BulkScreen';

export const dynamic = 'force-dynamic';

/** v2 P11d (C169) — big orders. API gate: bulk.manage. */
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string; no?: string }> }): Promise<ReactNode> {
  return <BulkScreen base="/supervisor/bulk" sp={await searchParams} />;
}
