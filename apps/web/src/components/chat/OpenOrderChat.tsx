'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ChatView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';

/** v2 P6a-2 — the rider / shop opens the chat with the customer of an active order (only they start it — C130). */
export function OpenOrderChat({ lang, orderNumber, as, label, base }: { lang: Lang; orderNumber: string; as: 'rider' | 'seller'; label: string; base: string }): React.ReactNode {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        disabled={busy}
        className={buttonClass('secondary', 'sm')}
        onClick={() => {
          setBusy(true);
          setErr(null);
          call<ChatView>(`/chats/order/${orderNumber}/${as}`, { method: 'POST', body: {} })
            .then((v) => router.push(`${base}/${v.id}`))
            .catch((e: unknown) => {
              setErr(errText(e, lang));
              setBusy(false);
            });
        }}
      >
        {label}
      </button>
      {err ? <span role="alert" className="text-sm text-danger">{err}</span> : null}
    </span>
  );
}
