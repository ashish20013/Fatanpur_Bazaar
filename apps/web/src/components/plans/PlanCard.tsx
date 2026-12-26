'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { AddressView, PlanSlot, PlanView, SubscriptionView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { planEdit as nsEdit } from '@/lib/i18n/ns/planEdit';
import { plans as nsPlans } from '@/lib/i18n/ns/plans';
import { buttonClass } from '../ui';
import { PlanItems, perDelivery, type PlanLine } from './PlanItems';

/** v2 P5d — one plan: items (his own list if he wants, C180), "every N days", morning/evening, one button (pay first, Cashfree). */
export function PlanCard({ lang, plan, loggedIn, addresses, slots }: { lang: Lang; plan: PlanView; loggedIn: boolean; addresses: AddressView[]; slots: { morning: string; evening: string } }): React.ReactNode {
  const t = pickNs(lang, { plans: nsPlans }).plans;
  const router = useRouter();
  const [gap, setGap] = useState(plan.options[0]?.everyDays ?? 1);
  const [slot, setSlot] = useState<PlanSlot>('MORNING');
  const def = addresses.find((a) => (a as { isDefault?: boolean }).isDefault) ?? addresses[0];
  const [addressId, setAddressId] = useState<number | null>(def?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const opt = plan.options.find((o) => o.everyDays === gap) ?? plan.options[0];
  const name = lang === 'hi' ? plan.nameHi : (plan.nameEn ?? plan.nameHi);
  const desc = lang === 'hi' ? plan.descriptionHi : (plan.descriptionEn ?? plan.descriptionHi);
  const te = pickNs(lang, { e: nsEdit }).e;
  // C180 — null = the plan as it is; otherwise the customer's own list
  const [own, setOwn] = useState<PlanLine[] | null>(null);
  const per = own ? perDelivery(own) : Number(plan.perDelivery);
  const unavailable = own ? !own.length : plan.items.some((i) => !i.available);

  const buy = async (): Promise<void> => {
    if (!loggedIn) return router.push('/login?next=/plans');
    if (!addressId || !opt) return;
    setBusy(true);
    setErr(null);
    try {
      const sub = await call<SubscriptionView>(`/plans/${plan.id}/subscribe`, { method: 'POST', body: { addressId, slot, everyDays: opt.everyDays, items: own?.map((i) => ({ productId: i.productId, quantity: i.quantity })) } });
      try {
        const m = await call<{ gateway: boolean }>('/payments/methods');
        if (!m.gateway) throw new Error('online payment off');
        const r = await call<{ paymentSessionId: string; mode: string }>(`/users/me/plans/${sub.subNumber}/pay`, { method: 'POST', body: {} });
        router.push(`/pay/s?sid=${encodeURIComponent(r.paymentSessionId)}&m=${r.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(sub.subNumber)}`);
      } catch {
        router.push(`/mera/plans/${sub.subNumber}`); // the plan waits there with a "pay" button
      }
    } catch (e) {
      setErr(errText(e, lang));
      setBusy(false);
    }
  };

  return (
    <article className="fb-card space-y-3 p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">{name}</h2>
        <span className="rounded bg-em-50 px-2 py-0.5 text-sm font-semibold text-em-800">{plan.period === 'WEEKLY' ? t.weekly : t.monthly} · {t.days(plan.days)}</span>
      </header>
      {desc ? <p className="text-base text-ink-2">{desc}</p> : null}
      <div>
        <p className="text-sm font-semibold text-ink-3">{t.items}</p>
        {own ? <PlanItems lang={lang} items={own} onChange={setOwn} /> : <ul className="mt-1 grid gap-1 text-base sm:grid-cols-2">
          {plan.items.map((i) => (
            <li key={i.productId} className="flex justify-between gap-2">
              <span>{lang === 'hi' ? (i.nameHi ?? i.name) : i.name} <span className="text-ink-3">· {`${i.unitValue === null ? '' : String(Number(i.unitValue))} ${i.unit ?? ''}`.trim()} × {i.quantity}</span></span>
              {i.available ? null : <span className="text-sm text-danger">{t.outOfStock}</span>}
            </li>
          ))}
        </ul>}
        <p className="mt-1 text-sm text-ink-3">{t.perDelivery}: <span className="fb-price">{rupees(per)}</span> · {t.freeDelivery}</p>
        <button type="button" onClick={() => setOwn(own ? null : plan.items.filter((i) => i.available))} className={`${buttonClass('secondary', 'md')} mt-2`}>{own ? te.close : te.change}</button>
      </div>

      <fieldset>
        <legend className="text-sm font-semibold text-ink-3">{t.how}</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {plan.options.map((o) => (
            <label key={o.everyDays} className={`flex min-h-12 cursor-pointer flex-col justify-center rounded-lg border px-3 py-1 ${o.everyDays === gap ? 'border-em-700 bg-em-50' : 'border-line'}`}>
              <input type="radio" name={`gap-${plan.id}`} className="sr-only" checked={o.everyDays === gap} onChange={() => setGap(o.everyDays)} />
              <span className="text-base font-semibold">{t.gap(o.everyDays)}</span>
              <span className="text-sm text-ink-3">{t.deliveries(o.deliveries)} · {rupees(own ? per * o.deliveries : o.total)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-ink-3">{t.when}</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {(['MORNING', 'EVENING'] as const).map((s) => (
            <label key={s} className={`flex min-h-12 cursor-pointer items-center rounded-lg border px-3 ${s === slot ? 'border-em-700 bg-em-50' : 'border-line'}`}>
              <input type="radio" name={`slot-${plan.id}`} className="sr-only" checked={s === slot} onChange={() => setSlot(s)} />
              <span className="text-base font-semibold">{s === 'MORNING' ? `${t.morning} · ${slots.morning}` : `${t.evening} · ${slots.evening}`}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {loggedIn && addresses.length > 1 ? (
        <label className="block">
          <span className="text-sm font-semibold text-ink-3">{t.address}</span>
          <select value={addressId ?? ''} onChange={(e) => setAddressId(Number(e.target.value))} className="mt-1 h-12 w-full rounded border border-line bg-card px-3 text-base">
            {addresses.map((a) => (
              <option key={a.id} value={a.id}>{a.line1}{a.villageNameHi || a.villageName ? `, ${lang === 'hi' ? (a.villageNameHi ?? a.villageName) : (a.villageName ?? a.villageNameHi)}` : ''}</option>
            ))}
          </select>
        </label>
      ) : null}

      <p className="text-sm text-ink-3">{t.priceLocked}. {t.outNote}.</p>
      {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
      {loggedIn && !addresses.length ? (
        <Link href="/mera/addresses" className={buttonClass('secondary', 'md')}>{t.addAddress}</Link>
      ) : (
        <button type="button" disabled={busy || unavailable || !opt} onClick={() => void buy()} className={`${buttonClass('primary', 'lg')} w-full`}>
          {loggedIn ? t.buy(rupees(own ? per * (opt?.deliveries ?? 0) : (opt?.total ?? '0'))) : t.loginFirst}
        </button>
      )}
    </article>
  );
}
