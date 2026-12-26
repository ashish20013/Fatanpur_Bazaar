import type { SubscriptionView } from '@fb/shared-types';
import { formatDate, rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { plans as nsPlans } from '@/lib/i18n/ns/plans';
import { Badge } from '../ui';

const ddmm = (ymd: string | null): string => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : '—');

/** v2 P5d — one bought plan at a glance (customer list + detail, admin list). */
export function SubSummary({ lang, sub }: { lang: Lang; sub: SubscriptionView }): React.ReactNode {
  const t = pickNs(lang, { plans: nsPlans }).plans;
  const tone = sub.status === 'ACTIVE' ? 'ok' : sub.status === 'PENDING_PAYMENT' ? 'warn' : 'muted';
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-lg font-bold">{lang === 'hi' ? sub.planNameHi : (sub.planNameEn ?? sub.planNameHi)}</p>
        <Badge tone={tone}>{t.status[sub.status] ?? sub.status}</Badge>
      </div>
      <p className="text-sm text-ink-3">{sub.subNumber} · {formatDate(sub.createdAt, lang)}</p>
      <p className="text-base">{t.gap(sub.everyDays)} · {sub.slot === 'MORNING' ? t.morning : t.evening} ({sub.slotLabel}) · {t.done(sub.deliveriesDone, sub.deliveriesTotal)}</p>
      {sub.status === 'ACTIVE' ? <p className="text-base font-semibold text-em-800">{t.next}: {ddmm(sub.nextDate)}</p> : null}
      <p className="text-base">{t.paid}: <span className="fb-price">{rupees(sub.amountPaid)}</span> · {t.used}: <span className="fb-price">{rupees(sub.amountUsed)}</span></p>
      {sub.refundStatus !== 'NONE' ? (
        <p className="text-base font-semibold">
          {sub.refundStatus === 'DONE' ? `${t.refundDone} ${sub.refundMethod === 'WALLET' ? t.refundWallet : t.refundManual}` : t.refundDue}: <span className="fb-price">{rupees(sub.refundDue)}</span>
        </p>
      ) : null}
    </div>
  );
}
