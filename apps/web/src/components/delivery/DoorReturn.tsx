'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReturnReason } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { complaint as nsComplaint } from '@/lib/i18n/ns/complaint';
import { buttonClass } from '../ui';

const REASONS: ReturnReason[] = ['DAMAGED', 'WRONG_ITEM', 'NOT_WANTED', 'QUALITY'];

/**
 * v2 P8a (A42) — at the door, before the OTP: the customer opens the parcel and hands items back. The bill goes
 * down (A16 rules) and the rider sees the new amount to collect. Collapsed until the rider needs it.
 */
export function DoorReturn({ lang, assignmentId, items }: { lang: Lang; assignmentId: number; items: { itemId?: number; name: string; quantity: string; unit: string }[] }): React.ReactNode {
  const t = pickNs(lang, { complaint: nsComplaint }).complaint;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<ReturnReason>('DAMAGED');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const rows = items.filter((i) => i.itemId);
  if (!rows.length) return null;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={buttonClass('secondary', 'sm')}>
        {t.doorTitle}
      </button>
    );
  async function send(): Promise<void> {
    const chosen = Object.entries(pick).filter(([, q]) => q > 0).map(([id, q]) => ({ itemId: Number(id), quantity: q }));
    if (!chosen.length) return setErr(t.pickItem);
    setBusy(true);
    setErr(null);
    try {
      const r = await call<{ finalGrandTotal?: string }>(`/delivery/assignments/${assignmentId}/return-items`, { method: 'POST', body: { items: chosen, reason } });
      setMsg(t.doorDone(r.finalGrandTotal ?? ''));
      setPick({});
      router.refresh();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="w-full space-y-2 rounded border border-au-200 bg-au-50 p-3">
      <p className="font-semibold">{t.doorTitle}</p>
      <p className="text-sm text-ink-2">{t.doorHelp}</p>
      {rows.map((i) => {
        const have = Math.round(Number(i.quantity));
        const q = pick[i.itemId!] ?? 0;
        return (
          <div key={i.itemId} className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex min-h-12 items-center gap-2 text-base">
              <input type="checkbox" className="size-5" checked={q > 0} onChange={(e) => setPick((p) => ({ ...p, [i.itemId!]: e.target.checked ? have : 0 }))} />
              {i.name} — {i.unit} × {i.quantity}
            </label>
            {q > 0 && have > 1 ? (
              <select aria-label={t.qty} className="h-11 rounded border border-line-2 bg-card px-2" value={q} onChange={(e) => setPick((p) => ({ ...p, [i.itemId!]: Number(e.target.value) }))}>
                {Array.from({ length: have }, (_, k) => k + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        );
      })}
      <select aria-label={t.reason} className="h-12 w-full rounded border border-line-2 bg-card px-3" value={reason} onChange={(e) => setReason(e.target.value as ReturnReason)}>
        {REASONS.map((r) => (
          <option key={r} value={r}>
            {t.doorReasons[r]}
          </option>
        ))}
      </select>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {msg ? <p role="status" className="text-base font-semibold text-em-700">{msg}</p> : null}
      <button type="button" disabled={busy} onClick={() => void send()} className={buttonClass('primary', 'sm')}>
        {t.doorSend}
      </button>
    </div>
  );
}
