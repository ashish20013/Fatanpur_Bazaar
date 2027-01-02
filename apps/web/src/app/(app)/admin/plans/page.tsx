import type { ReactNode } from 'react';
import type { PlanView, SubscriptionView } from '@fb/shared-types';
import { PlansAdmin } from '@/components/admin/PlansAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P5d — weekly / monthly plans (C122–C126). */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }): Promise<ReactNode> {
  const sp = await searchParams;
  const tab = ['plans', 'active', 'refunds', 'all'].includes(sp.tab ?? '') ? (sp.tab as string) : 'plans';
  const q = tab === 'active' ? '?status=ACTIVE' : tab === 'refunds' ? '?refund=1' : '';
  const [plans, subs] = await Promise.all([
    authed<PlanView[]>('/admin/plans'),
    tab === 'plans' ? Promise.resolve([] as SubscriptionView[]) : authed<SubscriptionView[] | { items: SubscriptionView[] }>(`/admin/subscriptions${q}`).then((r) => (Array.isArray(r) ? r : r.items)),
  ]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Weekly / monthly plans</h1>
      <PlansAdmin plans={plans} subs={subs} tab={tab} />
    </div>
  );
}
