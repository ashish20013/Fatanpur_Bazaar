'use client';

import { useEffect, useState } from 'react';
import type { PlanItemView } from '@fb/shared-types';
import { call } from '@/lib/client';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { planEdit as nsEdit } from '@/lib/i18n/ns/planEdit';
import { Icon } from '../icons';

export type PlanLine = Pick<PlanItemView, 'productId' | 'name' | 'nameHi' | 'unit' | 'unitValue' | 'unitPrice' | 'quantity'>;
const MAX_LINES = 40;
const size = (i: PlanLine): string => `${i.unitValue === null ? '' : String(Number(i.unitValue))} ${i.unit ?? ''}`.trim();
/** One delivery in rupees, counted in paise. The server counts it again before anything is saved. */
export const perDelivery = (items: PlanLine[]): number => items.reduce((s, i) => s + Math.round(Number(i.unitPrice) * 100) * i.quantity, 0) / 100;

/** C180 — the plan's list in the customer's hands: − / + on each line (− at 1 removes it), and a search to add. */
export function PlanItems({ lang, items, onChange }: { lang: Lang; items: PlanLine[]; onChange: (x: PlanLine[]) => void }): React.ReactNode {
  const t = pickNs(lang, { e: nsEdit }).e;
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PlanItemView[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setFound(null);
    let live = true;
    const h = setTimeout(() => void call<PlanItemView[]>(`/plans/goods?q=${encodeURIComponent(q.trim())}`).then((r) => live && setFound(r), () => live && setFound([])), 300);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [q]);
  const name = (i: PlanLine): string => (lang === 'hi' ? (i.nameHi ?? i.name) : i.name);
  const set = (id: number, n: number): void => onChange(n < 1 ? items.filter((i) => i.productId !== id) : items.map((i) => (i.productId === id ? { ...i, quantity: Math.min(50, n) } : i)));
  const add = (g: PlanItemView): void => {
    const has = items.find((i) => i.productId === g.productId);
    if (has) set(g.productId, has.quantity + 1);
    else onChange([...items, { ...g, quantity: 1 }]);
    setQ('');
  };
  const step = 'grid h-12 w-12 shrink-0 place-items-center rounded-lg border border-line-2 bg-card text-em-800';
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-line">
        {items.map((i) => (
          <li key={i.productId} className="flex items-center gap-2 py-2">
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold">{name(i)}</span>
              <span className="block text-sm text-ink-3">{size(i)} · <span className="tabular-nums">{rupees(i.unitPrice)}</span></span>
            </span>
            <button type="button" aria-label={t.less(name(i))} onClick={() => set(i.productId, i.quantity - 1)} className={step}><Icon name={i.quantity === 1 ? 'trash' : 'minus'} size={18} /></button>
            <span className="w-8 text-center text-lg font-bold tabular-nums">{i.quantity}</span>
            <button type="button" aria-label={t.more(name(i))} onClick={() => set(i.productId, i.quantity + 1)} className={step}><Icon name="plus" size={18} /></button>
          </li>
        ))}
      </ul>
      {items.length ? null : <p className="text-base text-danger">{t.empty}</p>}
      {items.length < MAX_LINES ? (
        <label className="block">
          <span className="text-sm font-semibold text-ink-3">{t.add}</span>
          <input type="search" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body" />
        </label>
      ) : null}
      {found ? (
        found.length ? (
          <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded border border-line bg-card">
            {found.map((g) => (
              <li key={g.productId}>
                <button type="button" aria-label={t.addOne(name(g))} onClick={() => add(g)} className="flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left hover:bg-paper-2">
                  <span className="min-w-0 flex-1 text-base">{name(g)} <span className="text-sm text-ink-3">· {size(g)}</span></span>
                  <span className="fb-price">{rupees(g.unitPrice)}</span>
                  <Icon name="plus" size={18} className="text-em-700" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-base text-ink-2">{t.none}</p>
        )
      ) : null}
    </div>
  );
}
