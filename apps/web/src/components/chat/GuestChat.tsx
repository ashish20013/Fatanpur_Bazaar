'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { support as nsSupport } from '@/lib/i18n/ns/support';
import { loginHref } from '@/lib/safe-next';
import { buttonClass } from '../ui';
import { ChatLog } from './ChatLog';

type Reply = { chat: ChatView | null };

/**
 * C232 (owner 27 Dec) — customer care without an account: a name, then the conversation. There is no live line without a
 * login, so the page asks: every 5 seconds while people are writing, every 20 after two quiet minutes, never when hidden.
 */
export function GuestChat({ lang, welcome, hours, initialText = '', boxed = false }: { lang: Lang; welcome?: string; hours?: string; initialText?: string; boxed?: boolean }): React.ReactNode {
  const t = pickNs(lang, { support: nsSupport }).support;
  const [v, setV] = useState<ChatView | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const active = useRef(0);
  const count = useRef(0);
  const put = useCallback((c: ChatView | null) => {
    const n = c?.messages.length ?? 0;
    if (n !== count.current) active.current = Date.now();
    count.current = n;
    setV(c);
  }, []);
  const load = useCallback(() => call<Reply>('/chats/guest').then((r) => put(r.chat), () => setV((x) => x ?? null)), [put]);
  useEffect(() => {
    void load();
    let tick = 0;
    const timer = setInterval(() => {
      tick++;
      const quiet = Date.now() - active.current > 120_000;
      if (document.visibilityState === 'visible' && count.current && (!quiet || tick % 4 === 0)) void load();
    }, 5_000);
    const back = (): void => void (document.visibilityState === 'visible' && load());
    document.addEventListener('visibilitychange', back);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [load]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [v?.messages.length]);

  const send = async (): Promise<void> => {
    if (busy || !text.trim()) return;
    if (!v && name.trim().length < 2) return setErr(t.nameFirst);
    setBusy(true);
    setErr(null);
    try {
      put((await call<Reply>('/chats/guest', { method: 'POST', body: { name: name.trim(), body: text.trim() } })).chat);
      setText('');
    } catch (e) {
      setErr(errText(e, lang) || t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section data-chat className={boxed ? 'fb-care-in' : 'fb-card flex flex-col gap-3 p-4'}>
      <header>
        <h1 className="text-xl font-bold">{t.care}</h1>
        {hours ? <p className="text-sm text-ink-3">{t.hours(hours)}</p> : null}
      </header>
      <div className={`${boxed ? 'min-h-0 flex-1' : 'max-h-[55dvh] min-h-[200px]'} space-y-2 overflow-y-auto rounded-lg bg-paper p-3`} aria-live="polite">
        {welcome ? <p className="mr-auto w-fit max-w-[85%] rounded-lg rounded-tl-sm bg-card px-3 py-2 text-base ring-1 ring-line">{welcome}</p> : null}
        {v ? <ChatLog messages={v.messages} lang={lang} right={(m) => m.mine === true} ticks={t} /> : null}
        <div ref={end} />
      </div>
      {v && !v.peerOnline ? <p role="status" className="text-sm text-ink-3">{t.careLater}</p> : null}
      {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {v === null ? (
          <label className="block text-base font-semibold">
            {t.yourName}
            <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} autoComplete="name" maxLength={60} className="mt-1 h-12 w-full rounded-lg border border-line bg-card px-3 text-base font-normal" />
          </label>
        ) : null}
        <div className="flex items-end gap-2">
          <label className="sr-only" htmlFor="guest-text">{t.placeholder}</label>
          <textarea id="guest-text" value={text} onChange={(e) => setText(e.target.value.slice(0, 1000))} rows={2} maxLength={1000} placeholder={t.placeholder} className="min-h-12 flex-1 resize-none rounded-lg border border-line bg-card px-3 py-2 text-base" />
          <button type="submit" disabled={busy || !text.trim() || v === undefined} className={buttonClass('primary', 'md')}>{busy ? t.sending : t.send}</button>
        </div>
      </form>
      <p className="text-sm text-ink-3">
        {t.guestHint} <Link href="/login" onClick={(e) => { const top = window.top ?? window; e.preventDefault(); top.location.assign(loginHref(top)); }} target={boxed ? '_top' : undefined} className="font-semibold">{t.login}</Link>
      </p>
    </section>
  );
}
