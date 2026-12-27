import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import type { MedOrderListItem, MedStoreMine } from '@fb/shared-types';
import { MedDesk } from '@/components/medical/MedDesk';
import { ApiError } from '@/lib/api';
import { authed } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P14g — the medical store's desk (404 for a shop that is not one). */
export default async function Page(): Promise<ReactNode> {
  const lang = await staffLang();
  const data = await Promise.all([authed<MedStoreMine>('/seller/med/store'), authed<MedOrderListItem[]>('/seller/med/orders')]).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  });
  return <MedDesk lang={lang} initial={data[0]} orders={data[1]} />;
}
