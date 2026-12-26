'use client';

import { useState } from 'react';
import { call } from '@/lib/client';
import { Badge, buttonClass } from '../ui';
import { useAdminAction } from './admin-client';

export interface SlotView {
  id: number;
  labelHi: string;
  labelEn: string;
  minMinutes: number;
  maxMinutes: number;
  fee: string | null;
  isDefault: boolean;
  isActive: boolean;
  requiresAdmin: boolean;
  sortOrder: number;
}
export interface SlotSetView {
  id: number;
  code: string;
  nameHi: string;
  nameEn: string;
  isDefault: boolean;
  slots: SlotView[];
}
export interface SlotCategory {
  id: number;
  name: string;
  nameHi: string | null;
  parentId: number | null;
  slotSetId: number | null;
}

type Draft = { labelHi: string; labelEn: string; minMinutes: string; maxMinutes: string; fee: string; isDefault: boolean; isActive: boolean; requiresAdmin: boolean; sortOrder: string };
const fromView = (s: SlotView): Draft => ({ labelHi: s.labelHi, labelEn: s.labelEn, minMinutes: String(s.minMinutes), maxMinutes: String(s.maxMinutes), fee: s.fee ?? '', isDefault: s.isDefault, isActive: s.isActive, requiresAdmin: s.requiresAdmin, sortOrder: String(s.sortOrder) });
const empty: Draft = { labelHi: '', labelEn: '', minMinutes: '60', maxMinutes: '120', fee: '', isDefault: false, isActive: true, requiresAdmin: false, sortOrder: '9' };
const body = (d: Draft): Record<string, unknown> => ({
  labelHi: d.labelHi.trim(),
  labelEn: d.labelEn.trim(),
  minMinutes: Number(d.minMinutes) || 0,
  maxMinutes: Number(d.maxMinutes) || 0,
  fee: d.fee.trim() === '' ? null : d.fee.trim(),
  isDefault: d.isDefault,
  isActive: d.isActive,
  requiresAdmin: d.requiresAdmin,
  sortOrder: Number(d.sortOrder) || 0,
});

/**
 * v2 P5a — Admin → Delivery slots (A38/A54). Each set's slots are edited in place; a category picks
 * another set (building material → 8 h / 24 h). Fee blank = the area's normal delivery fee.
 */
export function SlotsAdmin({ sets, categories }: { sets: SlotSetView[]; categories: SlotCategory[] }): React.ReactNode {
  const a = useAdminAction();
  const roots = categories.filter((c) => c.parentId === null);
  return (
    <div className="space-y-5">
      <p className="text-base text-ink-3">
        Only slots that can be kept for the customer's village and items are shown at checkout. Fee blank = the area's normal delivery fee; a number replaces it (0 = free). &quot;Needs admin&quot; flags the order for you to schedule.
      </p>
      {a.err ? <p role="alert" className="rounded bg-danger-bg p-3 text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-3 text-base text-em-800">{a.ok}</p> : null}
      {sets.map((set) => (
        <section key={set.id} className="space-y-2">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            {set.nameEn} · {set.nameHi} {set.isDefault ? <Badge tone="ok">default set</Badge> : null}
          </h2>
          <ul className="grid gap-2">
            {set.slots.map((s) => (
              <SlotRow key={s.id} s={s} busy={a.busy !== null} save={(b) => void a.run(`s${s.id}`, () => call(`/admin/slots/${s.id}`, { method: 'PATCH', body: b }), 'Saved')} />
            ))}
          </ul>
          <AddSlot busy={a.busy !== null} add={(b) => a.run(`add${set.id}`, () => call('/admin/slots', { method: 'POST', body: { slotSetId: set.id, ...b } }), 'Added')} />
        </section>
      ))}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">Which categories use which set</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {roots.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-card p-3">
              <span>{c.nameHi ?? c.name}</span>
              <select
                aria-label={`Slot set for ${c.name}`}
                defaultValue={c.slotSetId ?? ''}
                disabled={a.busy !== null}
                onChange={(e) => void a.run(`c${c.id}`, () => call(`/admin/categories/${c.id}/slot-set`, { method: 'PATCH', body: { slotSetId: e.target.value ? Number(e.target.value) : null } }), 'Saved')}
                className="h-11 rounded border border-line px-2 text-body"
              >
                <option value="">Default set</option>
                {sets.filter((s) => !s.isDefault).map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
              </select>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Fields({ d, set }: { d: Draft; set: (d: Draft) => void }): React.ReactNode {
  const inp = (k: keyof Draft, label: string, extra: Record<string, unknown> = {}): React.ReactNode => (
    <label className="grid gap-1 text-sm">
      {label}
      <input className="h-11 rounded border border-line px-2 text-body" value={String(d[k])} onChange={(e) => set({ ...d, [k]: e.target.value })} {...extra} />
    </label>
  );
  const chk = (k: 'isDefault' | 'isActive' | 'requiresAdmin', label: string): React.ReactNode => (
    <label className="flex min-h-11 items-center gap-2 text-base">
      <input type="checkbox" className="h-5 w-5 accent-em-700" checked={d[k]} onChange={(e) => set({ ...d, [k]: e.target.checked })} />
      {label}
    </label>
  );
  return (
    <div className="grid gap-2 sm:grid-cols-4">
      {inp('labelHi', 'Label (Hindi)', { required: true, maxLength: 60 })}
      {inp('labelEn', 'Label (English)', { required: true, maxLength: 60 })}
      {inp('minMinutes', 'From (min)', { inputMode: 'numeric' })}
      {inp('maxMinutes', 'Up to (min)', { inputMode: 'numeric' })}
      {inp('fee', 'Fee ₹ (blank = normal)', { inputMode: 'decimal' })}
      {inp('sortOrder', 'Order', { inputMode: 'numeric' })}
      {chk('isDefault', 'Default')}
      {chk('isActive', 'On')}
      {chk('requiresAdmin', 'Needs admin')}
    </div>
  );
}

function SlotRow({ s, busy, save }: { s: SlotView; busy: boolean; save: (b: Record<string, unknown>) => void }): React.ReactNode {
  const [d, setD] = useState<Draft>(fromView(s));
  return (
    <li className="grid gap-2 rounded-xl border border-line bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{s.labelHi}</span>
        <Badge tone={s.isActive ? 'ok' : 'muted'}>{s.isActive ? 'On' : 'Off'}</Badge>
        {s.isDefault ? <Badge tone="ok">Default</Badge> : null}
      </div>
      <Fields d={d} set={setD} />
      <button type="button" disabled={busy} onClick={() => save(body(d))} className={`${buttonClass('primary', 'sm')} justify-self-start`}>
        Save
      </button>
    </li>
  );
}

function AddSlot({ busy, add }: { busy: boolean; add: (b: Record<string, unknown>) => Promise<unknown> }): React.ReactNode {
  const [d, setD] = useState<Draft>(empty);
  return (
    <details className="rounded-xl border border-dashed border-line p-3">
      <summary className="cursor-pointer text-base font-semibold">+ Add a slot</summary>
      <form
        className="mt-2 grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add(body(d)).then((r) => {
            if (r) setD(empty);
          });
        }}
      >
        <Fields d={d} set={setD} />
        <button type="submit" disabled={busy} className={`${buttonClass('primary', 'sm')} justify-self-start`}>
          Add
        </button>
      </form>
    </details>
  );
}
