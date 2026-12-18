'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupportMessage, SupportThreadView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { formatDate } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { support as nsSupport } from '@/lib/i18n/ns/support';
import { useLive } from '@/lib/use-live';
import { buttonClass } from '../ui';

/** v2 P6a — the person's own chat with customer care (customer, seller, worker, rider). */
export function SupportChat({ lang, welcome, hours }: { lang: Lang; welcome: string; hours: string }): React.ReactNode {
  const t = pickNs(lang, { support: nsSupport }).support;
  const [msgs, setMsgs] = useState<SupportMessage[]>([]);
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await call<SupportThreadView>('/support/thread');
      setMsgs(r.messages);
      setMore(r.hasMore);
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setLoaded(true);
    }
  }, [lang]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [msgs.length]);
  useLive(
    {
      'support.message': (p) => {
        const m = (p as { message?: SupportMessage }).message;
        if (m) setMsgs((x) => (x.some((y) => y.id === m.id) ? x : [...x, m]));
      },
    },
    () => void load(),
  );

  const older = async (): Promise<void> => {
    if (!msgs[0]) return;
    const r = await call<SupportThreadView>(`/support/thread?before=${msgs[0].id}`);
    setMsgs((x) => [...r.messages, ...x]);
    setMore(r.hasMore);
  };
  const send = async (): Promise<void> => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const m = await call<SupportMessage>('/support/messages', { method: 'POST', body: { body } });
      setMsgs((x) => (x.some((y) => y.id === m.id) ? x : [...x, m]));
      setText('');
    } catch (e) {
      setErr(typeof navigator !== 'undefined' && !navigator.onLine ? t.offline : errText(e, lang) || t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="fb-card flex flex-col gap-3 p-4">
      <header>
        <h1 className="text-xl font-bold">{t.title}</h1>
        <p className="text-sm text-ink-3">{t.hours(hours)} · {t.noNumbers}</p>
      </header>
      <div className="max-h-[60dvh] min-h-[240px] space-y-2 overflow-y-auto rounded-lg bg-paper p-3" aria-live="polite">
        {more ? (
          <button type="button" onClick={() => void older()} className={buttonClass('ghost', 'sm')}>{t.older}</button>
        ) : null}
        <p className="mr-auto max-w-[85%] rounded-xl rounded-tl-sm bg-card px-3 py-2 text-base text-ink ring-1 ring-line">{welcome}</p>
        {loaded && !msgs.length ? <p className="text-center text-sm text-ink-3">{t.empty}</p> : null}
        {msgs.map((m) => (
          <div key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 ${m.side === 'USER' ? 'ml-auto rounded-tr-sm bg-em-700 text-white' : 'mr-auto rounded-tl-sm bg-card text-ink ring-1 ring-line'}`}>
            <p className="whitespace-pre-wrap break-words text-base">{m.body}</p>
            <p className={`mt-0.5 text-xs ${m.side === 'USER' ? 'text-white/75' : 'text-ink-3'}`}>{m.side === 'USER' ? t.you : t.care} · {formatDate(m.createdAt, lang)}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="sr-only" htmlFor="support-text">{t.placeholder}</label>
        <textarea id="support-text" value={text} onChange={(e) => setText(e.target.value.slice(0, 1000))} rows={2} maxLength={1000} placeholder={t.placeholder} className="min-h-12 flex-1 resize-none rounded-lg border border-line bg-card px-3 py-2 text-base" />
        <button type="submit" disabled={busy || !text.trim()} className={buttonClass('primary', 'md')}>{busy ? t.sending : t.send}</button>
      </form>
    </section>
  );
}
