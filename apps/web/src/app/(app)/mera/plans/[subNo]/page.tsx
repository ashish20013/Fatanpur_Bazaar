import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type SubscriptionView } from '@fb/shared-types';
import { PlanChange } from '@/components/plans/PlanChange';
import { PlanActions } from '@/components/plans/PlanActions';
import { SubSummary } from '@/components/plans/SubSummary';
import { authed, getSettings } from '@/lib/data';
import { formatDate, rupees } from '@/lib/format';
import { pickNs } from '@/lib/i18n/pick';
import { plans as nsPlans } from '@/lib/i18n/ns/plans';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P5d — one plan: what comes, when, money, deliveries so far; pay / check / stop. */
export default async function PlanDetailPage({ params, searchParams }: { params: Promise<{ subNo: string }>; searchParams: Promise<{ check?: string }> }): Promise<ReactNode> {
  const [{ subNo }, sp, lang, settings] = await Promise.all([params, searchParams, currentLang(), getSettings()]);
  if (!isFeatureOn(settings.raw, 'plans')) notFound();
  const sub = await authed<SubscriptionView>(`/users/me/plans/${encodeURIComponent(subNo)}`).catch(() => null);
  if (!sub) notFound();
  const t = pickNs(lang, { plans: nsPlans }).plans;
  return (
    <div className="space-y-4">
      <Link href="/mera/plans" className="text-base text-em-700">← {t.mine}</Link>
      <section className="fb-card p-4">
        <SubSummary lang={lang} sub={sub} />
      </section>
      {sub.status === 'ACTIVE' ? <PlanChange key={sub.items.map((i) => `${i.productId}x${i.quantity}`).join()} lang={lang} sub={sub} autoCheck={sp.check === '1'} /> : null}
      <PlanActions lang={lang} sub={sub} autoCheck={sp.check === '1'} />
      <section className="fb-card p-4">
        <h2 className="mb-2 text-base font-bold">{t.items}</h2>
        <ul className="space-y-1 text-base">
          {sub.items.map((i, n) => (
            <li key={n} className="flex justify-between gap-2">
              <span>{lang === 'hi' ? (i.nameHi ?? i.name) : i.name} · {`${i.unitValue === null ? '' : String(Number(i.unitValue))} ${i.unit ?? ''}`.trim()} × {i.quantity}</span>
              <span className="fb-price">{rupees(i.unitPrice)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-ink-3">{t.priceLocked}. {t.outNote}.</p>
      </section>
      {sub.deliveries?.length ? (
        <section className="fb-card p-4">
          <h2 className="mb-2 text-base font-bold">{t.history}</h2>
          <ul className="divide-y divide-line">
            {sub.deliveries.map((d) => (
              <li key={d.orderNumber}>
                <Link href={`/mera/order/${d.orderNumber}`} className="flex justify-between gap-2 py-2 no-underline">
                  <span>{d.orderNumber} · {formatDate(d.placedAt, lang)}</span>
                  <span className="fb-price">{rupees(d.total)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
