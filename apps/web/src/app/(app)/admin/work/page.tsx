import type { ReactNode } from 'react';
import { WorkAdmin, type AdminWorker, type AdminWorkType } from '@/components/admin/WorkAdmin';
import { authed, getMe } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P14e — services: workers with their papers and jobs, and the kinds of work (partners.review). */
export default async function Page(): Promise<ReactNode> {
  const [workers, types] = await Promise.all([authed<{ items: AdminWorker[]; total: number }>('/admin/work/workers'), authed<AdminWorkType[]>('/admin/work/types')]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Services</h1>
      <WorkAdmin workers={workers} types={types} owner={(await getMe())?.isGlobalAdmin === true} />
    </div>
  );
}
