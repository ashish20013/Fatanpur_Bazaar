import type { ReactNode } from 'react';
import type { ShelfAdminView } from '@fb/shared-types';
import { ShelfAdmin } from '@/components/admin/ShelfAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P11a (A44) — "For you" row. API gate: products.manage. */
export default async function Page(): Promise<ReactNode> {
  return <ShelfAdmin view={await authed<ShelfAdminView>('/admin/shelf')} />;
}
