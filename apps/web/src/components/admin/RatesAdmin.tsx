'use client';

import { useState } from 'react';
import type { RateBoardView, RateItemView } from '@fb/shared-types';
import { call } from '@/lib/client';
import { buttonClass } from '../ui';
import { useAdminAction } from './admin-client';
import { inputCls } from './form-kit';

const RATE = /^\d{1,10}(\.\d{1,2})?$/;
const blank = { nameHi: '', nameEn: '', unitHi: '', unitEn: '' };

/**
 * v2 P9a (C152) — today's rates: one screen per board (farm inputs, mandi, gold/silver). Type the new rates, one
 * "Save today's rates" press; only changed rows are written (history + audit). Admin and supervisor (rates.manage).
 * A board that is switched off can be filled first; the global admin turns it on in Features.
 */
export function RatesAdmin({ boards, publicBase }: { boards: RateBoardView[]; publicBase: string }): React.ReactNode {
  const [slug, setSlug] = useState(boards[0]?.slug ?? '');
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [add, setAdd] = useState(blank);
  const [edit, setEdit] = useState<{ id: number; nameHi: string; nameEn: string; unitHi: string; unitEn: string; noteHi: string } | null>(null);
  const a = useAdminAction();
  const b = boards.find((x) => x.slug === slug) ?? boards[0];
  if (!b) return <p className="fb-card p-4 text-base text-ink-2">No rate boards.</p>;
  const active = b.items.filter((i) => i.isActive);
  const archived = b.items.filter((i) => !i.isActive);
  const changes = active
    .map((i) => ({ itemId: i.id, rate: (draft[i.id] ?? '').trim() }))
    .filter((r) => r.rate !== '' && RATE.test(r.rate));
  const bad = active.some((i) => (draft[i.id] ?? '').trim() !== '' && !RATE.test((draft[i.id] ?? '').trim()));

  const save = (): void => {
    void a.run('save', () => call<{ changed: number }>(`/admin/rates/${b.id}/rates`, { method: 'PUT', body: { rates: changes } }), (r) => {
      setDraft({});
      return r.changed ? `Saved ${r.changed} rate${r.changed > 1 ? 's' : ''} for today.` : 'Nothing changed.';
    });
  };
  const addItem = (): void => {
    void a.run('add', () => call(`/admin/rates/${b.id}/items`, { method: 'POST', body: add }), () => {
      setAdd(blank);
      return 'Item added.';
    });
  };
  const archive = (i: RateItemView, on: boolean): void => {
    void a.run(`arch-${i.id}`, () => call(`/admin/rates/items/${i.id}`, { method: 'PATCH', body: { isActive: on } }), on ? 'Back on the list.' : 'Hidden from the public page.');
  };
  const saveEdit = (): void => {
    if (!edit) return;
    const { id, ...body } = edit;
    void a.run(`edit-${id}`, () => call(`/admin/rates/items/${id}`, { method: 'PATCH', body: { ...body, noteHi: body.noteHi.trim() || null } }), () => {
      setEdit(null);
      return 'Saved.';
    });
  };
  const inr = (v: string | null): string => (v == null ? '—' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);

  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-x-1 border-b border-line">
        {boards.map((x) => (
          <button
            key={x.slug}
            type="button"
            role="tab"
            aria-selected={x.slug === b.slug}
            onClick={() => {
              setSlug(x.slug);
              setDraft({});
              setEdit(null);
            }}
            className={`-mb-px flex h-11 items-center border-b-2 px-3 text-base font-semibold ${x.slug === b.slug ? 'border-em-700 text-em-800' : 'border-transparent text-ink-2'}`}
          >
            {x.nameEn}
          </button>
        ))}
      </div>
      <p className="text-base text-ink-2">
        {b.enabled ? (
          <>
            Live on the website and app:{' '}
            <a href={`${publicBase}/bhav/${b.slug}`} target="_blank" rel="noopener">
              /bhav/{b.slug}
            </a>
          </>
        ) : (
          <>Switched off — the public does not see this board. Fill it, then the global admin turns on &quot;{b.nameEn}&quot; in Features.</>
        )}
        {b.updatedOn ? <span className="text-ink-3"> · last change {b.updatedOn}</span> : null}
      </p>
      {a.err ? <p role="alert" className="text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="fb-card bg-em-50 p-3 text-base text-em-700">{a.ok}</p> : null}

      {active.length === 0 ? <p className="fb-card p-4 text-base text-ink-2">No items yet — add the first one below.</p> : null}
      <ul className="space-y-2">
        {active.map((i) => (
          <li key={i.id} className="fb-card space-y-2 p-3">
            {edit?.id === i.id ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {(['nameHi', 'nameEn', 'unitHi', 'unitEn', 'noteHi'] as const).map((k) => (
                  <label key={k} className="block text-sm">
                    {{ nameHi: 'Name (Hindi)', nameEn: 'Name (English)', unitHi: 'Unit (Hindi)', unitEn: 'Unit (English)', noteHi: 'Note (Hindi, optional)' }[k]}
                    <input className={`${inputCls} mt-1`} value={edit[k]} maxLength={k === 'noteHi' ? 200 : k.startsWith('unit') ? 40 : 120} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
                  </label>
                ))}
                <div className="flex gap-2 sm:col-span-2">
                  <button type="button" className={buttonClass('primary', 'md')} disabled={a.busy !== null} onClick={saveEdit}>
                    Save
                  </button>
                  <button type="button" className={buttonClass('secondary', 'md')} onClick={() => setEdit(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {i.nameHi} <span className="font-normal text-ink-3">· {i.nameEn}</span>
                  </p>
                  <p className="text-sm text-ink-3">
                    Now <span className="tabular-nums text-ink">{inr(i.rate)}</span> per {i.unitEn}
                    {i.rateDate ? ` · ${i.rateDate}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="sr-only" htmlFor={`r-${i.id}`}>
                    New rate for {i.nameEn}
                  </label>
                  <input
                    id={`r-${i.id}`}
                    inputMode="decimal"
                    className={`${inputCls} !w-32 tabular-nums`}
                    placeholder={i.rate ?? '0'}
                    value={draft[i.id] ?? ''}
                    onChange={(e) => setDraft({ ...draft, [i.id]: e.target.value.replace(/[^\d.]/g, '') })}
                    aria-invalid={(draft[i.id] ?? '') !== '' && !RATE.test(draft[i.id] ?? '')}
                  />
                  <button type="button" className={buttonClass('ghost', 'md')} onClick={() => setEdit({ id: i.id, nameHi: i.nameHi, nameEn: i.nameEn, unitHi: i.unitHi, unitEn: i.unitEn, noteHi: i.noteHi ?? '' })}>
                    Edit
                  </button>
                  <button type="button" className={buttonClass('ghost', 'md')} disabled={a.busy !== null} onClick={() => archive(i, false)}>
                    Hide
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {active.length ? (
        <div className="space-y-1">
          {bad ? <p className="text-base text-danger">A rate must be a number, up to 2 decimals.</p> : null}
          <button type="button" className={buttonClass('primary', 'lg')} disabled={a.busy !== null || bad || changes.length === 0} onClick={save}>
            Save today&apos;s rates{changes.length ? ` (${changes.length})` : ''}
          </button>
        </div>
      ) : null}

      <div className="fb-card space-y-2 p-3">
        <p className="font-semibold">Add an item</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {(['nameHi', 'nameEn', 'unitHi', 'unitEn'] as const).map((k) => (
            <label key={k} className="block text-sm">
              {{ nameHi: 'Name (Hindi) — e.g. गेहूँ', nameEn: 'Name (English) — e.g. Wheat', unitHi: 'Unit (Hindi) — e.g. क्विंटल', unitEn: 'Unit (English) — e.g. quintal' }[k]}
              <input className={`${inputCls} mt-1`} value={add[k]} maxLength={k.startsWith('unit') ? 40 : 120} onChange={(e) => setAdd({ ...add, [k]: e.target.value })} />
            </label>
          ))}
        </div>
        <button type="button" className={buttonClass('secondary', 'md')} disabled={a.busy !== null || Object.values(add).some((v) => !v.trim())} onClick={addItem}>
          Add
        </button>
      </div>

      {archived.length ? (
        <details className="fb-card p-3">
          <summary className="cursor-pointer font-semibold">Hidden items ({archived.length})</summary>
          <ul className="mt-2 space-y-1">
            {archived.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2">
                <span>
                  {i.nameHi} · {i.nameEn}
                </span>
                <button type="button" className={buttonClass('ghost', 'md')} disabled={a.busy !== null} onClick={() => archive(i, true)}>
                  Show again
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
