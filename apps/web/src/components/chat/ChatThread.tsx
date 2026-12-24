'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatView, SupportMessage } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { chatTime } from '@fb/shared-types/dist/chat-time';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { support as nsSupport } from '@/lib/i18n/ns/support';
import { useLive } from '@/lib/use-live';
import { startCall } from '@/lib/call-bus';
import { call as nsCall } from '@/lib/i18n/ns/call';
import { buttonClass } from '../ui';

/** ✓ sent · ✓✓ delivered · blue ✓✓ read (like WhatsApp — owner 19 Dec). */
export function Ticks({ m, label, light = false }: { m: SupportMessage; label: { sent: string; delivered: string; read: string }; light?: boolean }): React.ReactNode {
  if (!m.mine) return null;
  const state = m.read ? 'read' : m.delivered ? 'delivered' : 'sent';
  return (
    <span role="img" aria-label={label[state]} title={label[state]} className={`ml-1 inline-flex align-middle ${state === 'read' ? (light ? 'text-sky-700' : 'text-sky-300') : light ? 'text-ink-3' : 'text-white/75'}`}>
      <svg width={state === 'sent' ? 12 : 18} height="12" viewBox={state === 'sent' ? '0 0 12 12' : '0 0 18 12'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M1.5 6.5 4.5 9.5 10.5 2.5" />
        {state === 'sent' ? null : <path d="M7.5 9.5 16.5 2.5" />}
      </svg>
    </span>
  );
}

/**
 * v2 P6a-2 — one conversation (customer care, shop ↔ customer, rider ↔ customer). `source` = the API path that
 * returns the ChatView (`/chats/support` or `/chats/<id>`). Online dot, read ticks, blocked reasons; live over the
 * socket, polling as the fallback. Nobody's phone number is anywhere in it.
 */
export function ChatThread({ lang, source, welcome, hours, initialText = '' }: { lang: Lang; source: string; welcome?: string; hours?: string; initialText?: string }): React.ReactNode {
  const t = pickNs(lang, { support: nsSupport }).support;
  const tc = pickNs(lang, { call: nsCall }).call;
  const [v, setV] = useState<ChatView | null>(null);
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const vRef = useRef<ChatView | null>(null);
  vRef.current = v;

  const load = useCallback(async () => {
    try {
      const r = await call<ChatView>(source);
      // keep older pages the person already opened
      setV((old) => (old && old.id === r.id ? { ...r, messages: [...old.messages.filter((m) => m.id < (r.messages[0]?.id ?? Number.MAX_SAFE_INTEGER)), ...r.messages] } : r));
      setErr(null);
    } catch (e) {
      setErr(errText(e, lang));
    }
  }, [source, lang]);
  useEffect(() => {
    void load();
  }, [load]);
  // customer care can come online (or go) after he opened the chat: no live event says so, and his box stayed shut
  useEffect(() => {
    const i = setInterval(() => document.visibilityState === 'visible' && void load(), 15_000);
    return () => clearInterval(i);
  }, [load]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [v?.messages.length]);
  useLive(
    {
      'chat.message': (p) => {
        const e = p as { conversationId: number; message: SupportMessage };
        const cur = vRef.current;
        if (!cur || e.conversationId !== cur.id) return;
        setV({ ...cur, messages: cur.messages.some((m) => m.id === e.message.id) ? cur.messages : [...cur.messages, e.message] });
        if (!e.message.mine) void call(`/chats/${cur.id}/ack`, { method: 'POST', body: { upTo: e.message.id, read: document.visibilityState === 'visible' } }).catch(() => undefined);
      },
      'chat.receipt': (p) => {
        const e = p as { conversationId: number; upTo: number; state: 'delivered' | 'read' };
        const cur = vRef.current;
        if (!cur || e.conversationId !== cur.id) return;
        setV({ ...cur, messages: cur.messages.map((m) => (m.mine && m.id <= e.upTo ? { ...m, delivered: true, read: m.read || e.state === 'read' } : m)) });
      },
    },
    () => void load(),
    10_000,
  );

  const older = async (): Promise<void> => {
    if (!v?.messages[0]) return;
    const r = await call<ChatView>(`${source}${source.includes('?') ? '&' : '?'}before=${v.messages[0].id}`);
    setV({ ...v, messages: [...r.messages, ...v.messages], hasMore: r.hasMore });
  };
  const send = async (): Promise<void> => {
    const body = text.trim();
    if (!body || busy || !v) return;
    setBusy(true);
    setErr(null);
    try {
      const m = await call<SupportMessage>(`/chats/${v.id}/messages`, { method: 'POST', body: { body } });
      setV((cur) => (cur ? { ...cur, messages: cur.messages.some((y) => y.id === m.id) ? cur.messages : [...cur.messages, m] } : cur));
      setText('');
    } catch (e) {
      setErr(errText(e, lang) || t.failed);
      void load(); // the other side may have gone offline / the order ended
    } finally {
      setBusy(false);
    }
  };

  const mineBubble = 'ml-auto rounded-tr-sm bg-em-700 text-white';
  const theirBubble = 'mr-auto rounded-tl-sm bg-card text-ink ring-1 ring-line';
  return (
    <section className="fb-card flex flex-col gap-3 p-4">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">{v?.peerName ?? t.title}</h1>
          <p className="text-sm text-ink-3">
            {v?.orderNumber ? `${t.order(v.orderNumber)} · ` : ''}
            {hours ? `${t.hours(hours)} · ` : ''}
            {t.noNumbers}
          </p>
        </div>
        {v ? (
          <div className="flex shrink-0 flex-col items-end gap-2">
            <span className={`flex items-center gap-1 text-sm font-semibold ${v.peerOnline ? 'text-em-700' : 'text-ink-3'}`}>
              <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${v.peerOnline ? 'bg-em-600' : 'bg-ink-3/40'}`} />
              {v.peerOnline ? t.online : t.offline}
            </span>
            {v.canCall ? (
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => startCall({ conversationId: v.id })}>
                {tc.call}
              </button>
            ) : null}
          </div>
        ) : null}
      </header>
      <div className="max-h-[60dvh] min-h-[240px] space-y-2 overflow-y-auto rounded-lg bg-paper p-3" aria-live="polite">
        {v?.hasMore ? (
          <button type="button" onClick={() => void older()} className={buttonClass('ghost', 'sm')}>{t.older}</button>
        ) : null}
        {welcome ? <p className={`max-w-[85%] rounded-xl px-3 py-2 text-base ${theirBubble}`}>{welcome}</p> : null}
        {v && !v.messages.length ? <p className="text-center text-sm text-ink-3">{t.empty}</p> : null}
        {v?.messages.map((m) => (
          <div key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 ${m.mine ? mineBubble : theirBubble}`}>
            <p className={`mb-0.5 text-xs ${m.mine ? 'text-white/85' : 'text-ink-3'}`}>
              {m.mine ? t.you : v.peerName} · <time dateTime={m.createdAt}>{chatTime(m.createdAt, lang)}</time>
              <Ticks m={m} label={t} />
            </p>
            <p className="whitespace-pre-wrap break-words text-base">{m.body}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
      {v && !v.canSend ? <p role="status" className="rounded bg-a-100 px-3 py-2 text-base">{v.blocked === 'ORDER_OVER' ? t.blockedOver : t.blockedOffline}</p> : null}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="sr-only" htmlFor="chat-text">{t.placeholder}</label>
        <textarea id="chat-text" value={text} onChange={(e) => setText(e.target.value.slice(0, 1000))} rows={2} maxLength={1000} placeholder={t.placeholder} disabled={!v?.canSend} className="min-h-12 flex-1 resize-none rounded-lg border border-line bg-card px-3 py-2 text-base disabled:opacity-60" />
        <button type="submit" disabled={busy || !text.trim() || !v?.canSend} className={buttonClass('primary', 'md')}>{busy ? t.sending : t.send}</button>
      </form>
    </section>
  );
}
