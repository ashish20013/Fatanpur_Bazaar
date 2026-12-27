import Link from 'next/link';
import type { ReactNode } from 'react';
import { isFeatureOn, type MeResponse, type OrderSummary } from '@fb/shared-types';
import { EmptyState, Badge, buttonClass } from '@/components/ui';
import { Icon } from '@/components/icons';
import { authed, getMe, getSettings } from '@/lib/data';
import { formatDate, rupees } from '@/lib/format';
import { dict } from '@/lib/i18n';
import { currentLang } from '@/lib/session';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { care as nsCare } from '@/lib/i18n/ns/care';
import { pickNs } from '@/lib/i18n/pick';
import { bulk as nsBulk } from '@/lib/i18n/ns/bulk';
import { voiceGuide as nsVoiceGuide } from '@/lib/i18n/ns/voiceGuide';
import { GuideSwitch } from '@/components/GuideSwitch';
import { plans as nsPlans } from '@/lib/i18n/ns/plans';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { work as nsWork } from '@/lib/i18n/ns/work';

export const dynamic = 'force-dynamic';

interface Paged<T> {
  items?: T[];
}

export default async function MeraPage(): Promise<ReactNode> {
  const [lang, me, settings] = await Promise.all([currentLang(), getMe(), getSettings()]);
  const t = dict(lang);
  const user = me as MeResponse;
  const [orders, wallet] = await Promise.all([
    authed<OrderSummary[] | Paged<OrderSummary>>('/orders?perPage=5').catch(() => [] as OrderSummary[]),
    authed<{ balance: string }>('/users/me/wallet').catch(() => ({ balance: '0.00' })),
  ]);
  const list = Array.isArray(orders) ? orders : (orders.items ?? []);
  const tb = pickNs(lang, { b: nsBulk }).b; // v2 P11d
  const tm = pickNs(lang, { m: nsMed }).m; // v2 P14g
  const tl = pickNs(lang, { m: nsCare }).m; // v2 P14h
  const tv = pickNs(lang, { v: nsVoiceGuide }).v; // v2 P11c
  const showReferral = isFeatureOn(settings.raw, 'referral');
  const showPlans = isFeatureOn(settings.raw, 'plans'); // v2 P5d
  const tp = pickNs(lang, { plans: nsPlans }).plans;
  const tc = pickNs(lang, { consult: nsConsult }).consult; // v2 P9d-2
  const tr = pickNs(lang, { r: nsRides }).r;
  const tw = pickNs(lang, { w: nsWork }).w;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t.account.title}</h1>

      <div className={`grid gap-3 ${showReferral ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <Link href="/mera/wallet" className="fb-card p-3 no-underline">
          <p className="text-sm text-ink-3">{t.account.balance}</p>
          <p className="fb-price text-lg">{rupees(wallet.balance)}</p>
        </Link>
        {showReferral ? (
          <Link href="/mera/refer" className="fb-card p-3 no-underline">
            <p className="text-sm text-ink-3">{t.account.referralCode}</p>
            <p className="text-lg font-bold tracking-wider">{user.referralCode ?? '—'}</p>
          </Link>
        ) : null}
      </div>

      {isFeatureOn(settings.raw, 'voice_guide') ? <GuideSwitch label={tv.auto} help={tv.settingHelp} /> : null}

      {isFeatureOn(settings.raw, 'doctor') ? (
        <Link href="/mera/consultations" className="fb-card flex items-center gap-3 p-3 no-underline">
          <Icon name="stethoscope" size={24} className="shrink-0 text-em-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{tc.mine}</span>
            <span className="block text-base text-ink-2">{tc.title}</span>
          </span>
          <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3" />
        </Link>
      ) : null}

      {isFeatureOn(settings.raw, 'medstore') ? (
        <Link href="/mera/dawa" className="fb-card flex items-center gap-3 p-3 no-underline">
          <Icon name="stethoscope" size={24} className="shrink-0 text-em-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{tm.mine}</span>
            <span className="block text-base text-ink-2">{tm.title}</span>
          </span>
          <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3" />
        </Link>
      ) : null}
      {isFeatureOn(settings.raw, 'labs') || isFeatureOn(settings.raw, 'hospital') ? (
        <Link href="/mera/jaanch" className="fb-card flex items-center gap-3 p-3 no-underline">
          <Icon name="clipboard-check" size={24} className="shrink-0 text-em-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{tl.mine}</span>
            <span className="block text-base text-ink-2">{tl.reports}</span>
          </span>
          <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3" />
        </Link>
      ) : null}

      {isFeatureOn(settings.raw, 'bulk_order') ? (
        <Link href="/mera/bada-order" className="fb-card flex items-center gap-3 p-3 no-underline">
          <Icon name="gift" size={24} className="shrink-0 text-em-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{tb.mine}</span>
            <span className="block text-base text-ink-2">{tb.title}</span>
          </span>
          <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3" />
        </Link>
      ) : null}

      {isFeatureOn(settings.raw, 'work_booking') ? (
        <Link href="/mera/sevayen" className="fb-card flex items-center gap-3 p-3 no-underline">
          <Icon name="users" size={24} className="shrink-0 text-em-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{tw.mine}</span>
            <span className="block text-base text-ink-2">{tw.title}</span>
          </span>
          <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3" />
        </Link>
      ) : null}

      {isFeatureOn(settings.raw, 'rides') ? (
        <Link href="/mera/rides" className="fb-card flex items-center gap-3 p-3 no-underline">
          <Icon name="motorbike" size={24} className="shrink-0 text-em-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{tr.mine}</span>
            <span className="block text-base text-ink-2">{tr.title}</span>
          </span>
          <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3" />
        </Link>
      ) : null}

      {showPlans ? (
        <Link href="/mera/plans" className="fb-card flex items-center gap-3 p-3 no-underline">
          <Icon name="calendar" size={24} className="shrink-0 text-em-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink">{tp.mine}</span>
            <span className="block text-base text-ink-2">{tp.title}</span>
          </span>
          <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3" />
        </Link>
      ) : null}

      <section>
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-lg">{t.order.myOrders}</h2>
          <Link href="/mera/orders" className="text-base font-semibold text-g-700">
            {t.common.more}
          </Link>
        </div>
        {list.length ? (
          <ul className="space-y-2">
            {list.map((o) => (
              <li key={o.orderNumber}>
                <Link href={`/mera/order/${o.orderNumber}`} className="fb-card flex items-center justify-between gap-3 p-3 no-underline">
                  <span className="min-w-0">
                    <span className="block text-body font-semibold text-ink">{o.orderNumber}</span>
                    <span className="block text-sm text-ink-3">{formatDate(o.placedAt, lang)}</span>
                  </span>
                  <span className="text-right">
                    <Badge tone={o.status === 'DELIVERED' || o.status === 'COMPLETED' ? 'ok' : o.status === 'CANCELLED' ? 'danger' : 'info'}>{o.statusLabelHi}</Badge>
                    <span className="fb-price mt-1 block text-body">{rupees(o.payable)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon="package"
            title={t.order.none}
            action={
              <Link href="/sabzi" className={buttonClass('primary', 'sm')}>
                {t.cart.emptyCta}
              </Link>
            }
          />
        )}
      </section>
    </div>
  );
}
