import { isFeatureOn } from '@fb/shared-types';
import type { ReactNode } from 'react';
import type { AssignmentView, AvailableOrder } from '@fb/shared-types';
import { RiderMedTrips, type MedBoard } from '@/components/delivery/RiderMedTrips';
import { RiderPanel } from '@/components/delivery/RiderPanel';
import { StatCard } from '@/components/admin/table';
import { authed, getSettings } from '@/lib/data';
import { rupees } from '@/lib/format';
import { dict } from '@/lib/i18n';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

interface Earnings {
  walletBalance: string;
  codInHand: string;
  totalDeliveries: number;
  rating: string;
  onDuty: boolean;
  rideOnly: boolean;
  today: { deliveries: number; earning: string };
}

export default async function Page(): Promise<ReactNode> {
  const [lang, assignments, pool, earnings, med, s] = await Promise.all([
    staffLang(),
    authed<AssignmentView[]>('/delivery/assignments').catch(() => [] as AssignmentView[]),
    authed<AvailableOrder[]>('/delivery/pool').catch(() => [] as AvailableOrder[]),
    authed<Earnings>('/delivery/earnings'),
    authed<MedBoard>('/rider/med/trips').catch(() => ({ offers: [], active: [] }) as MedBoard),
    getSettings(),
  ]);
  const t = dict(lang);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t.staff.dashboard}</h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t.staff.todayOrders} value={earnings.today.deliveries} />
        <StatCard label={t.staff.earnings} value={rupees(earnings.today.earning)} />
        <StatCard label={t.staff.codInHand} value={rupees(earnings.codInHand)} tone={Number(earnings.codInHand) > 3000 ? 'danger' : 'default'} />
        <StatCard label={t.account.wallet} value={rupees(earnings.walletBalance)} href="/delivery/earnings" />
      </div>
      <RiderMedTrips lang={lang} initial={med} map={s.map} chatOn={isFeatureOn(s.raw, 'support_chat')} />
      <RiderPanel map={s.map} chatOn={isFeatureOn(s.raw, 'support_chat')} lang={lang} assignments={assignments} pool={pool} onDuty={earnings.onDuty} rideOnly={earnings.rideOnly} />
    </div>
  );
}
