'use client';

import { useEffect, useState } from 'react';
import type { ComplaintReason, ComplaintWindow, OrderItemView } from '@fb/shared-types';
import { call } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { complaint as nsComplaint } from '@/lib/i18n/ns/complaint';
import { bffFile } from './KycDocs';
import { buttonClass } from './ui';

const REASONS: ComplaintReason[] = ['DAMAGED', 'WRONG_ITEM', 'MISSING', 'QUALITY', 'OTHER'];

/**
 * v2 P8a (A42) — "शिकायत करें" on a delivered order, only inside the window the server says (default 3 min after
 * delivery), photo required; afterwards the complaint and its outcome. The server re-checks everything.
 */
export function ComplaintBox({ lang, orderNumber, items, policy }: { lang: Lang; orderNumber: string; items: OrderItemView[]; policy: string | null }): React.ReactNode {
  const t = pickNs(lang, { complaint: nsComplaint }).complaint;
  const [w, setW] = useState<ComplaintWindow | null>(null);
  const [pick, setPick] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<ComplaintReason>('DAMAGED');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const load = (): void => void call<ComplaintWindow>(`/orders/${encodeURIComponent(orderNumber)}/complaint`).then(setW).catch(() => setW(null));
  useEffect(load, [orderNumber]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  if (!w) return null;
  const live = items.filter((i) => !i.isRemoved);
  const open = w.open && w.closesAt !== null && new Date(w.closesAt).getTime() > now;

  if (w.complaint) {
    const c = w.complaint;
    return (
      <section className="fb-card space-y-1 p-4" aria-label={t.yourComplaint}>
        <p className="font-semibold">
          {t.yourComplaint}: {t.reasons[c.reason]} · <span className={c.status === 'REFUNDED' ? 'text-em-700' : c.status === 'REJECTED' ? 'text-danger' : 'text-ink-2'}>{t.status[c.status]}</span>
        </p>
        <p className="text-base text-ink-2">{c.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</p>
        {c.status === 'REFUNDED' && c.refundAmount ? <p className="text-base font-semibold text-em-700">{t.refunded(c.refundAmount)}</p> : null}
        {c.resolutionNote ? <p className="text-base text-ink-2">{c.resolutionNote}</p> : null}
        <a href={bffFile(c.photoUrl)} className="text-sm font-semibold text-em-700">
          {t.viewPhoto}
        </a>
      </section>
    );
  }
  if (!open) return w.closesAt ? <p className="text-sm text-ink-3">{t.closed}</p> : null;

  async function send(): Promise<void> {
    setErr(null);
    const chosen = Object.entries(pick).filter(([, q]) => q > 0).map(([id, q]) => ({ orderItemId: Number(id), quantity: q }));
    if (!chosen.length) return setErr(t.pickItem);
    if (!photo) return setErr(t.photoNeed);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('data', JSON.stringify({ reason, note: note.trim() || undefined, items: chosen }));
      fd.append('photo', photo);
      const res = await fetch(`/api/bff/orders/${encodeURIComponent(orderNumber)}/complaint`, { method: 'POST', body: fd, headers: { 'x-requested-with': 'fb-web' }, credentials: 'same-origin' });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: { message: string } } | null;
      if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? '—');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : '—');
    } finally {
      setBusy(false);
    }
  }

  const closes = new Date(w.closesAt!).toLocaleTimeString(lang === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  return (
    <section className="fb-card space-y-3 p-4" aria-labelledby="cmp-t">
      <h2 id="cmp-t" className="text-lg font-bold">{t.title}</h2>
      <p className="text-base font-semibold text-au-700">{t.open(closes)}</p>
      {policy ? <p className="text-sm text-ink-3">{policy}</p> : null}
      <fieldset className="space-y-2">
        <legend className="text-base font-semibold">{t.which}</legend>
        {live.map((i) => {
          const have = Math.round(Number(i.finalQuantity ?? i.quantity));
          const q = pick[i.id] ?? 0;
          return (
            <div key={i.id} className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex min-h-12 items-center gap-2 text-base">
                <input type="checkbox" className="size-5" checked={q > 0} onChange={(e) => setPick((p) => ({ ...p, [i.id]: e.target.checked ? have : 0 }))} />
                {(lang === 'hi' && i.nameHi) || i.name}
              </label>
              {q > 0 && have > 1 ? (
                <label className="flex items-center gap-2 text-sm">
                  {t.qty}
                  <select className="h-11 rounded border border-line-2 bg-card px-2" value={q} onChange={(e) => setPick((p) => ({ ...p, [i.id]: Number(e.target.value) }))}>
                    {Array.from({ length: have }, (_, k) => k + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          );
        })}
      </fieldset>
      <label className="flex flex-col gap-1 text-base font-semibold">
        {t.reason}
        <select className="h-12 rounded border border-line-2 bg-card px-3 font-normal" value={reason} onChange={(e) => setReason(e.target.value as ComplaintReason)}>
          {REASONS.map((r) => (
            <option key={r} value={r}>
              {t.reasons[r]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-base">
        {t.note}
        <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="rounded border border-line-2 bg-card px-3 py-2" />
      </label>
      <label className={`${buttonClass('secondary', 'md')} cursor-pointer`}>
        {photo ? `✓ ${photo.name.slice(0, 24)}` : t.photo}
        <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
      </label>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      <button type="button" disabled={busy} onClick={() => void send()} className={buttonClass('primary', 'md')}>
        {t.send}
      </button>
    </section>
  );
}
