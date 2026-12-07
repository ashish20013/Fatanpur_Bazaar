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
  const res = await authed<{ items: PartnerAppRow[]; meta: { total: number } }>(`/admin/partners${q}`).catch(() => null);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Partner applications</h1>
      {res ? <PartnersAdmin rows={res.items} status={status} total={res.meta.total} /> : <LoadError what="applications" href="/admin/partners" />}
    </div>
  );
}
