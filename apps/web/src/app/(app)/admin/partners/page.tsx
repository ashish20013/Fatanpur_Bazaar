import type { ReactNode } from 'react';
import { LoadError } from '@/components/admin/form-kit';
import { PartnersAdmin, type PartnerAppRow } from '@/components/admin/PartnersAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

const STATUSES = new Set(['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN']);

/** v2 P2.1 — seller / worker / rider applications. The API gate is @Roles('ADMIN') + partners.review. */
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }): Promise<ReactNode> {
  const raw = (await searchParams).status ?? 'PENDING';
  const status = raw === 'ALL' || STATUSES.has(raw) ? raw : 'PENDING';
  const q = status === 'ALL' ? '' : `?status=${status}`;
  const [res, shops] = await Promise.all([
    authed<{ items: PartnerAppRow[]; meta: { total: number } }>(`/admin/partners${q}`).catch(() => null),
    // v2 P7c — shops without a login, to link an applicant to instead of making a new shop
    authed<{ id: number; name: string; isDefault: boolean; owner?: unknown }[]>('/admin/sellers?perPage=100').catch(() => []),
  ]);
  const free = shops.filter((s) => !s.isDefault && !s.owner).map((s) => ({ id: s.id, name: s.name }));
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Partner applications</h1>
      {res ? <PartnersAdmin rows={res.items} status={status} total={res.meta.total} freeShops={free} /> : <LoadError what="applications" href="/admin/partners" />}
    </div>
  );
}
