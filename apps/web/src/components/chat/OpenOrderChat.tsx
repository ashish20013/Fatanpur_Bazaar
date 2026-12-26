'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ChatView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';

/** v2 P6a-2 — rider ↔ customer of an active delivery: either side opens the chat (C135). There is no shop ↔ customer chat. */
export function OpenOrderChat({ lang, orderNumber, label, base, endpoint }: { lang: Lang; orderNumber: string; label: string; base: string; /** v2 P10c — a ride's chat (`/chats/ride/RD-…`) */ endpoint?: string }): React.ReactNode {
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
          call<ChatView>(endpoint ?? `/chats/order/${orderNumber}/rider`, { method: 'POST', body: {} })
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
