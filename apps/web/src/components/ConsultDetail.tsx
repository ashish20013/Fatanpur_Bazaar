'use client';

import { sayTime } from '@fb/shared-types';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import Link from 'next/link';
import { startCall } from '@/lib/call-bus';
import { RateService } from './service/RateService';
import { OpenOrderChat } from './chat/OpenOrderChat';
import { useContact } from './ContactContext';
import { support as nsSupport } from '@/lib/i18n/ns/support';
import { Badge, buttonClass } from './ui';

export type ConsultView = {
  number: string;
  status: string;
  date: string;
  start: string;
  end: string;
  doctor: { id: number; name: string; qualification: string; speciality: string; regNo: string; council: string };
  patientName: string;
  patientAge: number;
  patientGender: string;
  problem: string;
  fee: string;
  amountPaid: string;
  refunded: string;
  cancelReason: string | null;
  canPay: boolean;
  canCancel: boolean;
  cancelHours: number;
  hasRx?: boolean;
};
const TONE: Record<string, 'ok' | 'warn' | 'danger' | 'muted'> = { PENDING_PAYMENT: 'warn', CONFIRMED: 'ok', COMPLETED: 'ok', CANCELLED: 'danger', EXPIRED: 'muted' };

/** v2 P9d-2 (C158) — one consultation for the patient: status, pay / check, cancel in time. */
export function ConsultDetail({ lang, initial, check }: { lang: Lang; initial: ConsultView; check: boolean }): React.ReactNode {
  const t = pickNs(lang, { consult: nsConsult }).consult;
  const router = useRouter();
  const contact = useContact();
  const [c, setC] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<ConsultView | void>): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fn();
      if (r) setC(r);
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  };
  // v2 P9d-3 — is the video room open (checked every 30 s while the page is open)
  const [room, setRoom] = useState<{ open: boolean; opensAt: string } | null>(null);
  useEffect(() => {
    if (c.status !== 'CONFIRMED') return;
    const load = (): void => void call<{ open: boolean; opensAt: string }>(`/consultations/${c.number}/room`).then(setRoom, () => undefined);
    load();
    const i = setInterval(load, 30_000);
    return () => clearInterval(i);
  }, [c.number, c.status]);
  useEffect(() => {
    if (check && initial.status === 'PENDING_PAYMENT') void run(() => call<ConsultView>(`/consultations/${initial.number}/check`, { method: 'POST', body: {} }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{c.number}</h1>
        <Badge tone={TONE[c.status] ?? 'muted'}>{t.status[c.status] ?? c.status}</Badge>
      </div>
      <div className="fb-card space-y-1 p-4">
        <p className="text-body font-semibold">{c.doctor.name}</p>
        <p className="text-base text-ink-2">
          {c.doctor.qualification} · {c.doctor.speciality}
        </p>
        <p className="text-sm text-ink-3">{t.reg(c.doctor.council, c.doctor.regNo)}</p>
        <p className="pt-1 text-body font-semibold tabular-nums">{t.when(c.date, c.start)}</p>
        <p className="text-base tabular-nums">{t.fee(c.fee)}</p>
      </div>
      <div className="fb-card space-y-1 p-4 text-base text-ink-2">
        <p>
          {c.patientName} · {c.patientAge} · {t[c.patientGender as 'F' | 'M' | 'O']}
        </p>
        <p>{c.problem}</p>
      </div>
      {c.status === 'CONFIRMED' ? (
        <div className="fb-card space-y-2 bg-em-50 p-3">
          <p className="text-base text-em-700">{room?.open ? t.videoNow : t.videoHelp(sayTime(room ? new Date(Date.parse(room.opensAt) + 5.5 * 3_600_000).toISOString().slice(11, 16) : c.start, lang))}</p>
          <button type="button" disabled={!room?.open} className={buttonClass('primary', 'md', true)} onClick={() => startCall({ consultNumber: c.number })}>
            {t.video}
          </button>
          {contact.chat ? <OpenOrderChat lang={lang} orderNumber={c.number} endpoint={`/chats/consult/${c.number}`} base="/mera/chats" label={pickNs(lang, { s: nsSupport }).s.talkDoctor} /> : null}
        </div>
      ) : null}
      {c.status === 'COMPLETED' ? <RateService lang={lang} refNo={c.number} /> : null}
      {c.hasRx ? (
        <Link href={`/mera/consultations/${c.number}/parchi`} prefetch={false} className={buttonClass('secondary', 'md', true)}>
          {t.rx}
        </Link>
      ) : null}
      {Number(c.refunded) > 0 ? <p className="fb-card p-3 text-base text-ok">{t.refunded(c.refunded)}</p> : null}
      {c.cancelReason ? <p className="text-sm text-ink-3">{c.cancelReason}</p> : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {c.canPay ? (
        <div className="space-y-2">
          <button
            type="button"
            disabled={busy}
            className={buttonClass('primary', 'md', true)}
            onClick={() =>
              void run(async () => {
                const s = await call<{ paymentSessionId: string; mode: string }>(`/consultations/${c.number}/pay`, { method: 'POST', body: {} });
                router.push(`/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(c.number)}`);
              })
            }
          >
            {t.payNow}
          </button>
          <button type="button" disabled={busy} className={buttonClass('secondary', 'md', true)} onClick={() => void run(() => call<ConsultView>(`/consultations/${c.number}/check`, { method: 'POST', body: {} }))}>
            {t.checkPay}
          </button>
        </div>
      ) : null}
      {c.canCancel ? (
        <div className="space-y-1">
          <button type="button" disabled={busy} className={buttonClass('ghost', 'md', true)} onClick={() => void run(() => call<ConsultView>(`/consultations/${c.number}/cancel`, { method: 'POST', body: {} }))}>
            {t.cancel}
          </button>
          <p className="text-sm text-ink-3">{t.cancelHelp(c.cancelHours)}</p>
        </div>
      ) : null}
    </div>
  );
}
