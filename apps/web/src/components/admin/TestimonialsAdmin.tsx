'use client';

import { useState } from 'react';
import { call } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { Badge, buttonClass } from '../ui';
import { useAdminAction } from './admin-client';

export interface TestimonialRow {
  id: number;
  name: string;
  village: string | null;
  textHi: string;
  textEn: string | null;
  rating: number | null;
  isActive: boolean;
  sortOrder: number;
}

type Draft = { name: string; village: string; textHi: string; textEn: string; rating: string; sortOrder: string };
const empty: Draft = { name: '', village: '', textHi: '', textEn: '', rating: '', sortOrder: '0' };
const toBody = (d: Draft): Record<string, unknown> => ({
  name: d.name.trim(),
  village: d.village.trim() || null,
  textHi: d.textHi.trim(),
  textEn: d.textEn.trim() || null,
  rating: d.rating ? Number(d.rating) : null,
  sortOrder: Number(d.sortOrder) || 0,
});

/** v2 P3d — customers' words above the footer: add, edit, switch off/on, order. */
export function TestimonialsAdmin({ lang, rows }: { lang: Lang; rows: TestimonialRow[] }): React.ReactNode {
  const t = pickNs(lang, { staff: nsStaff }).staff;
  const a = useAdminAction();
  const [d, setD] = useState<Draft>(empty);
  return (
    <div className="space-y-4">
      <p className="text-base text-ink-3">{t.testimonialsHelp}</p>
      {a.err ? <p role="alert" className="rounded bg-danger-bg p-3 text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-3 text-base text-em-800">{a.ok}</p> : null}
      <form
        className="grid gap-2 rounded-xl border border-line bg-card p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run('add', () => call('/admin/content/testimonials', { method: 'POST', body: toBody(d) }), t.saved).then((r) => { if (r) setD(empty); });
        }}
      >
        <Fields t={t} d={d} set={setD} />
        <button type="submit" disabled={a.busy !== null} className={buttonClass('primary', 'sm')}>
          {t.tAdd}
        </button>
      </form>
      {rows.length === 0 ? <p className="text-base text-ink-3">{t.tNone}</p> : null}
      <ul className="grid gap-2">
        {rows.map((r) => (
          <Row key={r.id} r={r} t={t} busy={a.busy !== null} save={(body) => void a.run(`t${r.id}`, () => call(`/admin/content/testimonials/${r.id}`, { method: 'PATCH', body }), t.saved)} />
        ))}
      </ul>
    </div>
  );
}

type T = ReturnType<typeof pickNs<{ staff: typeof nsStaff }>>['staff'];

function Fields({ t, d, set }: { t: T; d: Draft; set: (d: Draft) => void }): React.ReactNode {
  const f = (k: keyof Draft, label: string, extra: Record<string, unknown> = {}): React.ReactNode => (
    <label className="grid gap-1 text-base">
      {label}
      <input className="h-11 rounded border border-line px-3 text-body" value={d[k]} onChange={(e) => set({ ...d, [k]: e.target.value })} {...extra} />
    </label>
  );
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {f('name', t.tName, { required: true, maxLength: 80 })}
      {f('village', t.tVillage, { maxLength: 80 })}
      <label className="grid gap-1 text-base sm:col-span-2">
        {t.tTextHi}
        <textarea required minLength={5} maxLength={400} rows={2} className="rounded border border-line p-3 text-body" value={d.textHi} onChange={(e) => set({ ...d, textHi: e.target.value })} />
      </label>
      <label className="grid gap-1 text-base sm:col-span-2">
        {t.tTextEn}
        <textarea maxLength={400} rows={2} className="rounded border border-line p-3 text-body" value={d.textEn} onChange={(e) => set({ ...d, textEn: e.target.value })} />
      </label>
      {f('rating', t.tRating, { inputMode: 'numeric', pattern: '[1-5]?' })}
      {f('sortOrder', t.tOrder, { inputMode: 'numeric' })}
    </div>
  );
}

function Row({ r, t, busy, save }: { r: TestimonialRow; t: T; busy: boolean; save: (b: Record<string, unknown>) => void }): React.ReactNode {
  const [d, setD] = useState<Draft>({ name: r.name, village: r.village ?? '', textHi: r.textHi, textEn: r.textEn ?? '', rating: r.rating ? String(r.rating) : '', sortOrder: String(r.sortOrder) });
  return (
    <li className="grid gap-2 rounded-xl border border-line bg-card p-3">
      <div className="flex items-center gap-2">
        <Badge tone={r.isActive ? 'ok' : 'muted'}>{r.isActive ? t.tOn : t.tOff}</Badge>
        <span className="font-semibold">{r.name}</span>
      </div>
      <Fields t={t} d={d} set={setD} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={buttonClass('primary', 'sm')} onClick={() => save(toBody(d))}>
          {t.tSave}
        </button>
        <button type="button" disabled={busy} className={buttonClass('secondary', 'sm')} onClick={() => save({ isActive: !r.isActive })}>
          {r.isActive ? t.tTurnOff : t.tTurnOn}
        </button>
      </div>
    </li>
  );
}
