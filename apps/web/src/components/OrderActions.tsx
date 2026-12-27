'use client';

import { ContactLinks } from './ContactLinks';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { OrderDetail } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { order as nsOrder } from '@/lib/i18n/ns/order';
import { Icon } from './icons';
import { buttonClass } from './ui';

/** Cancel / reorder — dono actions server pe validate hote hain (A15 §PERMISSIONS). */
export function OrderActions({ lang, order }: { lang: Lang; order: OrderDetail; supportPhone?: string }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, order: nsOrder });
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run(fn: () => Promise<void>): Promise<void> {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      {order.canCancel ? (
        <button
          type="button"
          disabled={busy}
          className={buttonClass('danger', 'sm')}
          onClick={() =>
            void run(async () => {
              if (!window.confirm(t.order.cancelConfirm)) return;
              await call(`/orders/${order.orderNumber}/cancel`, { method: 'POST', body: { reason: 'customer' } });
            })
          }
        >
          {t.order.cancel}
        </button>
      ) : null}

      <button
        type="button"
        disabled={busy}
        className={buttonClass('secondary', 'sm')}
        onClick={() =>
          void run(async () => {
            await call(`/orders/${order.orderNumber}/reorder`, { method: 'POST', body: {} });
            router.push('/cart');
          })
        }
      >
        <Icon name="refresh" size={16} /> {t.order.reorder}
      </button>

      <ContactLinks lang={lang} />

      {err ? <p className="w-full text-base text-danger">{err}</p> : null}
    </div>
  );
}
