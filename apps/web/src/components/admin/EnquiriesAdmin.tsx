'use client';

import Link from 'next/link';
import { useState } from 'react';
import { call } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { Badge, buttonClass } from '../ui';
import { useAdminAction } from './admin-client';

export interface EnquiryRow {
  id: number;
  name: string | null;
  village: string | null;
  message: string;
  status: 'NEW' | 'IN_PROGRESS' | 'DONE';
  staffNote: string | null;
  phone: string | null;
  product: { id: number; name: string; nameHi: string | null; slug: string } | null;
  createdAt: string;
}

/** MASTER §6 — "पूछताछ करें" questions; P6 moves these into the customer-care threads. */
export function EnquiriesAdmin({ lang, rows }: { lang: Lang; rows: EnquiryRow[] }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const a = useAdminAction();
  const label = { NEW: t.staff.enqNew, IN_PROGRESS: t.staff.enqProgress, DONE: t.staff.enqDone };
  return (
    <div className="space-y-3">
      <p className="text-base text-ink-3">{t.staff.enquiriesHelp}</p>
      {a.err ? <p role="alert" className="rounded bg-danger-bg p-3 text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-3 text-base text-em-800">{a.ok}</p> : null}
      {rows.length === 0 ? <p className="text-base text-ink-3">{t.staff.noEnquiries}</p> : null}
      <ul className="grid gap-2">
        {rows.map((r) => (
          <Row key={r.id} r={r} label={label} lang={lang} busy={a.busy !== null} save={(body) => void a.run(`e${r.id}`, () => call(`/admin/enquiries/${r.id}`, { method: 'PATCH', body }), t.staff.saved)} />
        ))}
      </ul>
    </div>
  );
}

function Row({ r, label, lang, busy, save }: { r: EnquiryRow; label: Record<EnquiryRow['status'], string>; lang: Lang; busy: boolean; save: (b: Record<string, unknown>) => void }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const [note, setNote] = useState(r.staffNote ?? '');
  return (
    <li className="grid gap-2 rounded-xl border border-line bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={r.status === 'NEW' ? 'warn' : r.status === 'DONE' ? 'ok' : 'muted'}>{label[r.status]}</Badge>
        <span className="font-semibold">{r.name ?? '—'}</span>
        {r.village ? <span className="text-ink-3">· {r.village}</span> : null}
        {r.phone ? <a href={`tel:${r.phone}`} className="text-em-700 underline">{r.phone}</a> : null}
        <span className="ml-auto text-sm text-ink-3">{new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</span>
      </div>
      {r.product ? <Link href={`/admin/products/${r.product.id}`} className="text-base font-semibold text-em-700">{lang === 'hi' ? (r.product.nameHi ?? r.product.name) : r.product.name}</Link> : null}
      <p className="whitespace-pre-wrap text-body">{r.message}</p>
      <label className="grid gap-1 text-base">{t.staff.enqNote}<input maxLength={500} className="h-11 rounded border border-line px-3 text-body" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        {r.status !== 'IN_PROGRESS' ? <button type="button" disabled={busy} onClick={() => save({ status: 'IN_PROGRESS', staffNote: note || null })} className={buttonClass('secondary', 'sm')}>{label.IN_PROGRESS}</button> : null}
        {r.status !== 'DONE' ? <button type="button" disabled={busy} onClick={() => save({ status: 'DONE', staffNote: note || null })} className={buttonClass('primary', 'sm')}>{label.DONE}</button> : null}
        {note !== (r.staffNote ?? '') ? <button type="button" disabled={busy} onClick={() => save({ staffNote: note || null })} className={buttonClass('secondary', 'sm')}>{t.common.save}</button> : null}
      </div>
    </li>
  );
}
