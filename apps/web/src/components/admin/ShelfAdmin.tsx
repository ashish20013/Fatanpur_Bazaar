'use client';

import { useState } from 'react';
import type { ShelfAdminView, ShelfSeason } from '@fb/shared-types';
import { call } from '@/lib/client';
import { Badge, buttonClass } from '../ui';
import { nul, useAdminAction } from './admin-client';

type Hit = { id: number; name: string; nameHi: string | null; itemType: string };
type Draft = { labelHi: string; labelEn: string; startsOn: string; endsOn: string; isActive: boolean; products: { id: number; name: string }[] };
const blank: Draft = { labelHi: '', labelEn: '', startsOn: '', endsOn: '', isActive: true, products: [] };
const from = (s: ShelfSeason): Draft => ({ labelHi: s.labelHi, labelEn: s.labelEn ?? '', startsOn: s.startsOn, endsOn: s.endsOn, isActive: s.isActive, products: s.products.map((p) => ({ id: p.id, name: p.nameHi ?? p.name })) });
const input = 'h-12 w-full rounded border border-line bg-card px-3 text-base';
const dmy = (d: string): string => d.split('-').reverse().join('/');

function SeasonForm({ id, initial, onDone }: { id: number | null; initial: Draft; onDone: () => void }): React.ReactNode {
  const a = useAdminAction();
  const [d, setD] = useState<Draft>(initial);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]): void => setD({ ...d, [k]: v });
  const search = (): void => {
    if (q.trim().length < 2) return;
    void a.run('find', () => call<Hit[]>(`/admin/products?q=${encodeURIComponent(q.trim())}&perPage=10`).then((r) => setHits(r.filter((h) => h.itemType === 'PRODUCT'))));
  };
  const save = (): void =>
    void a
      .run(
        'save',
        () =>
          call(id ? `/admin/shelf/seasons/${id}` : '/admin/shelf/seasons', {
            method: id ? 'PUT' : 'POST',
            body: { labelHi: d.labelHi.trim(), labelEn: nul(d.labelEn), startsOn: d.startsOn, endsOn: d.endsOn, isActive: d.isActive, productIds: d.products.map((p) => p.id) },
          }),
        'Saved',
      )
      .then((r) => r && onDone());
  return (
    <div className="space-y-3 rounded-lg border border-line bg-paper p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          Name (Hindi)
          <input className={input} value={d.labelHi} onChange={(e) => set('labelHi', e.target.value)} />
        </label>
        <label className="block text-sm">
          Name (English)
          <input className={input} value={d.labelEn} onChange={(e) => set('labelEn', e.target.value)} />
        </label>
        <label className="block text-sm">
          First day
          <input type="date" className={input} value={d.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
        </label>
        <label className="block text-sm">
          Last day
          <input type="date" className={input} value={d.endsOn} onChange={(e) => set('endsOn', e.target.value)} />
        </label>
      </div>
      <label className="flex min-h-12 items-center gap-2 text-base">
        <input type="checkbox" className="h-5 w-5" checked={d.isActive} onChange={(e) => set('isActive', e.target.checked)} /> On
      </label>
      <ul className="flex flex-wrap gap-2">
        {d.products.map((p) => (
          <li key={p.id}>
            <button type="button" aria-label={`Remove ${p.name}`} className={buttonClass('secondary', 'sm')} onClick={() => set('products', d.products.filter((x) => x.id !== p.id))}>
              {p.name} ✕
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <input
          className={input}
          aria-label="Find a product"
          placeholder="Find a product (e.g. aloo)"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            search();
          }}
        />
        <button type="button" className={buttonClass('secondary', 'md')} onClick={search}>
          Search
        </button>
      </div>
      {hits?.length === 0 ? <p className="text-base text-ink-3">Nothing found.</p> : null}
      <ul className="flex flex-wrap gap-2">
        {(hits ?? [])
          .filter((h) => !d.products.some((p) => p.id === h.id))
          .map((h) => (
            <li key={h.id}>
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => set('products', [...d.products, { id: h.id, name: h.nameHi ?? h.name }])}>
                + {h.nameHi ?? h.name}
              </button>
            </li>
          ))}
      </ul>
      {a.err ? <p role="alert" className="text-base font-semibold text-danger">{a.err}</p> : null}
      <div className="flex gap-2">
        <button type="button" className={buttonClass('primary', 'md')} disabled={a.busy !== null || !d.labelHi.trim() || !d.startsOn || !d.endsOn || !d.products.length} onClick={save}>
          Save
        </button>
        <button type="button" className={buttonClass('ghost', 'md')} onClick={onDone}>
          Close
        </button>
      </div>
    </div>
  );
}

/** v2 P11a (C166, A44) — "For you" row: how many people have one, when it was worked out, and the festival / season lists. */
export function ShelfAdmin({ view }: { view: ShelfAdminView }): React.ReactNode {
  const a = useAdminAction();
  const [open, setOpen] = useState<number | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">For you row</h1>
      <p className="text-base text-ink-2">
        Shown on the home page to a signed-in customer, from his own delivered orders. Worked out every night at 3:20. Medicines are never shown. On / off: Features. How many items and how many days: Settings → Catalog.
      </p>
      <p className="flex flex-wrap items-center gap-2 text-base">
        <Badge tone={view.on ? 'ok' : 'muted'}>{view.on ? 'On' : 'Off'}</Badge>
        {view.customers} customers have a row
        {view.computedAt ? ` · last worked out ${new Date(view.computedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}` : ' · never worked out yet'}
      </p>
      <button type="button" className={buttonClass('secondary', 'md')} disabled={!view.on || a.busy !== null} onClick={() => void a.run('now', () => call<{ customers: number }>('/admin/shelf/recompute', { method: 'POST', body: {} }), (r) => `Done — ${r.customers} customers`)}>
        Work it out now
      </button>
      {a.err ? <p role="alert" className="text-base font-semibold text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="text-base text-em-700">{a.ok}</p> : null}
      <h2 className="text-lg font-bold">Festivals and seasons</h2>
      <p className="text-base text-ink-2">Goods listed here come forward in the row between the two dates (e.g. Holi colours). Takes effect after the next night, or press the button above.</p>
      {open === 'new' ? (
        <SeasonForm id={null} initial={blank} onDone={() => setOpen(null)} />
      ) : (
        <button type="button" className={buttonClass('primary', 'md')} onClick={() => setOpen('new')}>
          + Add a season
        </button>
      )}
      {view.seasons.length === 0 ? <p className="text-base text-ink-3">None yet.</p> : null}
      <ul className="space-y-2">
        {view.seasons.map((s) => (
          <li key={s.id} className="fb-card space-y-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-base">{s.labelHi}</b>
              <span className="text-base text-ink-2">
                {dmy(s.startsOn)} – {dmy(s.endsOn)}
              </span>
              <Badge tone={s.live ? 'ok' : 'muted'}>{s.live ? 'Running now' : s.isActive ? 'Not in dates' : 'Off'}</Badge>
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => setOpen(open === s.id ? null : s.id)}>
                Edit
              </button>
            </div>
            <p className="text-base text-ink-2">{s.products.map((p) => p.nameHi ?? p.name).join(', ')}</p>
            {open === s.id ? <SeasonForm id={s.id} initial={from(s)} onDone={() => setOpen(null)} /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
