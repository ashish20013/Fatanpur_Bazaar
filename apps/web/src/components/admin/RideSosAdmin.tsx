'use client';

import { useEffect, useState } from 'react';
import { call, errText } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { buttonClass } from '../ui';
import { Notice, inputCls } from './form-kit';

export type RideSos = {
  id: number;
  rideNumber: string;
  rideStatus: string;
  role: 'CUSTOMER' | 'RIDER';
  name: string | null;
  note: string | null;
  at: string;
  point: { lat: string; lng: string } | null;
  riderLast: { lat: string; lng: string; at: string | null } | null;
  handledAt: string | null;
  handledBy: string | null;
  handledNote: string | null;
};
const osm = (p: { lat: string; lng: string }): string => `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=17/${p.lat}/${p.lng}`;

/** v2 P10c (C164) — ride SOS for customer care / rides.verify: open ones first (refresh every 20 s), mark handled with a note. */
export function RideSosAdmin({ initial }: { initial: RideSos[] }): React.ReactNode {
  const [rows, setRows] = useState(initial);
  const [all, setAll] = useState(false);
  const [note, setNote] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = async (everything = all): Promise<void> => setRows(await call<RideSos[]>(`/admin/ride-sos?open=${everything ? '0' : '1'}`));
  useEffect(() => {
    const i = setInterval(() => void load().catch(() => undefined), 20_000);
    return () => clearInterval(i);
  });

  return (
    <div className="space-y-3">
      <Notice err={msg && !msg.ok ? msg.text : null} ok={msg?.ok ? msg.text : null} />
      <label className="flex min-h-11 items-center gap-2 text-base">
        <input
          type="checkbox"
          checked={all}
          onChange={(e) => {
            setAll(e.target.checked);
            void load(e.target.checked);
          }}
        />
        Show handled ones too
      </label>
      {rows.length === 0 ? <p className="rounded border border-line bg-card p-4 text-base">No open SOS. 🙏</p> : null}
      {rows.map((x) => (
        <section key={x.id} className={`space-y-1 rounded border bg-card p-4 text-base ${x.handledAt ? 'border-line' : 'border-danger'}`} aria-label={`SOS ${x.id}`}>
          <p className={x.handledAt ? 'font-semibold' : 'font-bold text-danger'}>
            🚨 {x.rideNumber} · {x.role === 'CUSTOMER' ? 'Customer' : 'Rider'} {x.name ?? ''} · {formatDate(x.at)}
          </p>
          <p>Ride now: {x.rideStatus}</p>
          {x.note ? <p>“{x.note}”</p> : null}
          <p className="flex flex-wrap gap-x-4">
            {x.point ? (
              <a href={osm(x.point)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-em-700">
                Where SOS was pressed
              </a>
            ) : (
              <span className="text-ink-3">Phone gave no position</span>
            )}
            {x.riderLast ? (
              <a href={osm(x.riderLast)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-em-700">
                Rider’s last position{x.riderLast.at ? ` (${formatDate(x.riderLast.at)})` : ''}
              </a>
            ) : null}
          </p>
          <p className="text-sm text-ink-2">Use customer care chat / in-app call to reach them. If life is in danger, call 112.</p>
          {x.handledAt ? (
            <p className="text-ink-2">
              Handled by {x.handledBy ?? '—'} · {formatDate(x.handledAt)} · {x.handledNote}
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input aria-label="What was done" placeholder="What was done" className={`${inputCls} max-w-80`} value={note[x.id] ?? ''} onChange={(e) => setNote({ ...note, [x.id]: e.target.value })} maxLength={255} />
              <button
                type="button"
                disabled={busy || (note[x.id] ?? '').trim().length < 3}
                className={buttonClass('primary')}
                onClick={() => {
                  setBusy(true);
                  setMsg(null);
                  call(`/admin/ride-sos/${x.id}/handle`, { method: 'POST', body: { note: (note[x.id] ?? '').trim() } })
                    .then(() => load())
                    .then(() => setMsg({ ok: true, text: 'Marked handled' }))
                    .catch((e: unknown) => setMsg({ ok: false, text: errText(e, 'en') }))
                    .finally(() => setBusy(false));
                }}
              >
                Mark handled
              </button>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
