'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ChatView } from '@fb/shared-types';
import { talkOpenPath, talkWords, type TalkCan, type TalkWhat } from '@fb/shared-types/dist/talk';
import { startCall } from '@/lib/call-bus';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';

/**
 * C301 — chat and call with the other person of an order, a ride, a booking. The server says which of the two buttons
 * there is (the owner's rules); `base` is where this side reads its chats.
 */
export function TalkButtons({ lang, what, refNo, base, label, callOnly = false }: { lang: Lang; what: TalkWhat; refNo: string; base: string; label?: string; /** the chat has its own button on this page */ callOnly?: boolean }): React.ReactNode {
  const w = talkWords[lang];
  const router = useRouter();
  const [can, setCan] = useState<TalkCan>({ chat: false, call: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => void call<TalkCan>(`/chats/can/${what}/${refNo}`).then(setCan, () => undefined), [what, refNo]);

  async function open(then: (id: number) => void): Promise<void> {
    setBusy(true);
    setErr(null);
    try {
      then((await call<ChatView>(talkOpenPath(what, refNo), { method: 'POST', body: {} })).id);
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  const chat = can.chat && !callOnly;
  if (!chat && !can.call) return null;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        {chat ? (
          <button type="button" disabled={busy} className={buttonClass('secondary', 'md')} onClick={() => void open((id) => router.push(`${base}/${id}`))}>
            {label ?? w.chatBtn}
          </button>
        ) : null}
        {can.call ? (
          <button type="button" disabled={busy} className={buttonClass('secondary', 'md')} onClick={() => void open((id) => startCall({ conversationId: id }))}>
            {w.callBtn}
          </button>
        ) : null}
      </div>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
    </div>
  );
}
