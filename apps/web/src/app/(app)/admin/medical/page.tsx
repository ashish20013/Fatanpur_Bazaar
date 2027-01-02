import type { ReactNode } from 'react';
import type { MedItemMine, MedOrderListItem } from '@fb/shared-types';
import { notFound } from 'next/navigation';
import { MedicalAdmin, type AdminMedStore } from '@/components/admin/MedicalAdmin';
import { ApiError } from '@/lib/api';
import { authed, getMe } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P14g — medical stores (medstore.manage). */
export default async function Page(): Promise<ReactNode> {
  const [stores, items, orders] = await Promise.all([authed<AdminMedStore[]>('/admin/med/stores'), authed<{ items: MedItemMine[]; total: number }>('/admin/med/items'), authed<{ items: MedOrderListItem[]; total: number }>('/admin/med/orders')]).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  });
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Medical stores</h1>
      <MedicalAdmin stores={stores} items={items} orders={orders} owner={(await getMe())?.isGlobalAdmin === true} />
    </div>
  );
}
