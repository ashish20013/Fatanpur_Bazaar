'use client';

import { useCallback, useEffect, useState } from 'react';
import { inWindow, istNow } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { Badge, buttonClass } from '../ui';

interface Win {
  id: number;
  start: string;
  end: string;
  daysMask: number;
  isActive: boolean;
  labelHi: string | null;
  labelEn: string | null;
}

/**
 * A31 — "COD बंद रहने का समय". In these IST windows the checkout offers online payment only and says
 * until when. Shows "COD now: on / off (till 22:00)" from the same rule the server uses.
 */
export function CodWindowsAdmin({ lang }: { lang: Lang }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const [list, setList] = useState<Win[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState({ start: '20:00', end: '22:00', label: '' });

  const load = useCallback(async () => {
    try {
      setList(await call<Win[]>('/admin/cod-windows'));
    } catch (e) {
      setErr(errText(e, lang));
    }
  }, [lang]);
  useEffect(() => void load(), [load]);

  async function run(fn: () => Promise<unknown>): Promise<void> {
    setErr(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(errText(e, lang));
    }
  }

  const now = istNow();
  const active = list?.find((w) => w.isActive && inWindow(now, { start: w.start, end: w.end, daysMask: w.daysMask }));
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t.staff.codWindows}</h1>
      <p className="text-base text-ink-2">{t.staff.codWindowsHelp}</p>
      <p className="text-body">
        {t.staff.codNow}: {active ? <Badge tone="danger">{`${t.staff.off} → ${active.end}`}</Badge> : <Badge tone="ok">{t.staff.on}</Badge>}
      </p>
      <ul className="space-y-2">
        {list?.length === 0 ? <li className="text-base text-ink-3">{t.staff.noneYet}</li> : null}
        {list?.map((w) => (
          <li key={w.id} className="fb-card flex flex-wrap items-center gap-3 p-3">
            <span className="text-lg font-semibold tabular-nums">
              {w.start} – {w.end}
            </span>
            <span className="min-w-0 flex-1 text-base text-ink-2">{(lang === 'hi' ? w.labelHi : w.labelEn) ?? ''}</span>
            <button type="button" onClick={() => void run(() => call(`/admin/cod-windows/${w.id}`, { method: 'PATCH', body: { start: w.start, end: w.end, daysMask: w.daysMask, isActive: !w.isActive, labelHi: w.labelHi, labelEn: w.labelEn } }))} className={buttonClass(w.isActive ? 'secondary' : 'primary', 'sm')}>
              {w.isActive ? t.staff.on : t.staff.off}
            </button>
            <button type="button" onClick={() => void run(() => call(`/admin/cod-windows/${w.id}`, { method: 'DELETE' }))} className={buttonClass('ghost', 'sm')}>
              {t.staff.remove}
            </button>
          </li>
        ))}
      </ul>
      <div className="fb-card flex flex-wrap items-end gap-2 p-3">
        <label className="text-sm">
          <span className="block text-ink-2">From</span>
          <input type="time" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} className="h-11 rounded border border-line-2 px-2 text-body" />
        </label>
        <label className="text-sm">
          <span className="block text-ink-2">To</span>
          <input type="time" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} className="h-11 rounded border border-line-2 px-2 text-body" />
        </label>
        <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="रात / Night" aria-label="Label" className="h-11 w-full min-w-0 rounded border border-line-2 px-3 text-body sm:w-auto sm:flex-1" />
        <button type="button" onClick={() => void run(() => call('/admin/cod-windows', { method: 'POST', body: { start: draft.start, end: draft.end, labelHi: draft.label || null, labelEn: draft.label || null } }))} className={buttonClass('primary', 'sm')}>
          + {t.staff.addWindow}
        </button>
      </div>
      {err ? <p className="text-base text-danger">{err}</p> : null}
    </div>
  );
}
