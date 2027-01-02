'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AddressView, ChatView, DealView, WorkAdCard } from '@fb/shared-types';
import { talkWords } from '@fb/shared-types/dist/talk';
import { startCall } from '@/lib/call-bus';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { work as nsWork } from '@/lib/i18n/ns/work';
import { OfferForm } from '../deals/DealRoom';
import { CardPhoto, CardVideo } from '../service/CardPhoto';
import { ServiceReviews } from '../service/ServiceReviews';
import { buttonClass } from '../ui';

const istDay = (d: Date | string): string => new Date(new Date(d).getTime() + 330 * 60_000).toISOString().slice(0, 10);
const NONE = { pickup: null, drop: null, startsAt: null, price: null, note: null };

/** "आज अपडेट" or the day it was last touched. */
export function updatedText(w: (typeof nsWork)['hi'], iso: string, lang: Lang): string {
  return istDay(iso) === istDay(new Date()) ? w.today : w.updated(new Date(iso).toLocaleDateString(lang === 'en' ? 'en-IN' : 'hi-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', numberingSystem: 'latn' }));
}

/** v2 P14e (C195) — a listed price is booked here and paid next; a price by talk opens the chat with that person. */
export function WorkList({ lang, slug, initial, total, addresses, loggedIn }: { lang: Lang; slug: string; initial: WorkAdCard[]; total: number; addresses: AddressView[]; loggedIn: boolean }): React.ReactNode {
  const w = pickNs(lang, { w: nsWork }).w;
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ id: number; text: string } | null>(null);

  async function go(id: number, fn: () => Promise<DealView>): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      router.push(`/mera/deals/${(await fn()).dealNumber}`);
    } catch (e) {
      setErr({ id, text: errText(e, lang) });
      setBusy(false);
    }
  }
  const tap = (a: WorkAdCard): void => {
    if (!loggedIn) return router.push(`/login?next=${encodeURIComponent(`/sevayen/${slug}`)}`);
    if (a.priceMode === 'FIXED') return setOpen(open === a.id ? null : a.id);
    void go(a.id, () => call<DealView>('/deals', { method: 'POST', body: { adId: a.id } }));
  };

  /** C301 — his card has a call button: the talk about this job is opened, and rung from here. */
  async function ring(a: WorkAdCard): Promise<void> {
    if (!loggedIn) return router.push(`/login?next=${encodeURIComponent(`/sevayen/${slug}`)}`);
    setErr(null);
    setBusy(true);
    try {
      const d = await call<DealView>('/deals', { method: 'POST', body: { adId: a.id } });
      startCall({ conversationId: (await call<ChatView>(`/chats/deal/${d.dealNumber}`, { method: 'POST', body: {} })).id });
    } catch (e) {
      setErr({ id: a.id, text: errText(e, lang) });
    } finally {
      setBusy(false);
    }
  }
  const t = talkWords[lang];

  if (!items.length) return <p className="rounded border border-line bg-card p-4 text-base">{w.noneYet}</p>;
  return (
    <>
      <ul className="space-y-2">
        {items.map((a) => (
          <li key={a.id} className="space-y-2 rounded border border-line bg-card p-3">
            <div className="flex gap-3">
              <CardPhoto photo={a.photo} alt={a.title} />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <b className="text-body">{a.title}</b>
                  {a.price ? (
                    <span className="text-base text-ink-2">
                      <b className="text-xl tabular-nums text-ink">₹{Number(a.price)}</b> {w.unit[a.unit]}
                    </span>
                  ) : (
                    <b className="text-base text-em-700">{w.talkPrice}</b>
                  )}
                </p>
                {a.about ? <p className="text-base text-ink-2">{a.about}</p> : null}
                <p className="text-base">
                  <b>{a.workerName}</b>
                  {a.village ? ` · ${a.village}` : ''} · {w.done(a.jobsDone)}
                  <span className="block text-sm text-ink-3">{updatedText(w, a.updatedAt, lang)}</span>
                </p>
              </div>
            </div>
            <CardVideo video={a.video} name={a.title} lang={lang} />
            <ServiceReviews lang={lang} subject="WORKER" id={a.workerId} rating={a.rating} />
            <button type="button" disabled={busy} aria-expanded={a.priceMode === 'FIXED' ? open === a.id : undefined} onClick={() => tap(a)} className={buttonClass(a.priceMode === 'FIXED' ? 'primary' : 'secondary', 'md', true)}>
              {open === a.id ? w.close : a.priceMode === 'FIXED' ? w.book : a.talk?.chat === false ? w.askPrice : w.talk}
            </button>
            {(a.talk?.chat && a.priceMode === 'FIXED') || a.talk?.call ? (
              <div className="flex gap-2">
                {a.talk.chat && a.priceMode === 'FIXED' ? (
                  <button type="button" disabled={busy} onClick={() => (loggedIn ? void go(a.id, () => call<DealView>('/deals', { method: 'POST', body: { adId: a.id } })) : router.push(`/login?next=${encodeURIComponent(`/sevayen/${slug}`)}`))} className={`${buttonClass('secondary', 'md')} flex-1`}>{t.chatBtn}</button>
                ) : null}
                {a.talk.call ? <button type="button" disabled={busy} onClick={() => void ring(a)} className={`${buttonClass('secondary', 'md')} flex-1`}>{t.callBtn}</button> : null}
              </div>
            ) : null}
            {open === a.id && a.price ? <OfferForm lang={lang} v={NONE} job fixed={{ price: Number(a.price), qtyLabel: w.qty[a.unit], one: a.unit === 'JOB' }} addresses={addresses} busy={busy} onSend={(b) => void go(a.id, () => call<DealView>('/deals/book', { method: 'POST', body: { ...(b as object), adId: a.id } }))} /> : null}
            {err?.id === a.id ? (
              <p role="alert" className="text-base text-danger">
                {err.text}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      {items.length < total ? (
        <button
          type="button"
          onClick={() =>
            void call<{ items: WorkAdCard[] }>(`/work/types/${slug}?page=${Math.floor(items.length / 24) + 1}`).then(
              (x) => setItems((p) => [...p, ...x.items.filter((n) => !p.some((o) => o.id === n.id))]),
              () => undefined,
            )
          }
          className={buttonClass('ghost', 'md', true)}
        >
          {w.more}
        </button>
      ) : null}
    </>
  );
}
