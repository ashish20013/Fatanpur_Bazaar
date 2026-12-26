import type { ReactNode } from 'react';
import { SlotsAdmin, type SlotCategory, type SlotSetView } from '@/components/admin/SlotsAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P5a — delivery slots and category slot sets (A38/A54). */
export default async function Page(): Promise<ReactNode> {
  const d = await authed<{ sets: SlotSetView[]; categories: SlotCategory[] }>('/admin/slots');
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Delivery slots</h1>
      <SlotsAdmin sets={d.sets} categories={d.categories} />
    </div>
  );
}
