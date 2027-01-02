'use client';

import { useState } from 'react';
import { call } from '@/lib/client';
import { buttonClass } from '../ui';
import type { AdminAction } from './admin-client';
import { inputCls } from './form-kit';

export interface Listed {
  subject: 'MED_ITEM' | 'CARE_SERVICE' | 'WORK_AD';
  id: number;
  name: string;
  /** null = the price is settled by talking */
  price: string | null;
  stockQty?: number;
  rxRequired?: boolean;
}

/** C314 — the owner corrects or takes away what somebody else has listed; that person is told. Nobody else gets these buttons. */
export function ListedEdit({ it, a, onDone }: { it: Listed; a: AdminAction; onDone?: () => Promise<void> }): React.ReactNode {
  const start = { name: it.name, price: it.price ?? '', stock: String(it.stockQty ?? ''), rx: it.rxRequired ?? false };
  const [f, setF] = useState<typeof start | null>(null);
  const [why, setWhy] = useState('');
  const path = `/admin/listed/${it.subject}/${it.id}`;
  if (!f) return <button type="button" aria-label={`Edit ${it.name}`} onClick={() => setF(start)} className={buttonClass('ghost', 'sm')}>Edit or delete</button>;
  const save = (): void =>
    void a
      .run(`l${it.id}`, async () => {
        await call(path, {
          method: 'PATCH',
          body: {
            ...(f.name.trim() !== it.name ? { name: f.name.trim() } : {}),
            ...(f.price !== start.price ? { price: f.price } : {}),
            ...(it.stockQty !== undefined && f.stock !== start.stock ? { stockQty: Number(f.stock) } : {}),
            ...(it.rxRequired !== undefined && f.rx !== start.rx ? { rxRequired: f.rx } : {}),
          },
        });
        await onDone?.();
        return true;
      }, 'Saved. The seller is told.')
      .then((ok) => ok && setF(null));
  const same = f.name.trim() === it.name && f.price === start.price && f.stock === start.stock && f.rx === start.rx;
  return (
    <div className="w-full space-y-2 rounded border border-line p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block">Name<input className={inputCls} maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        {it.price !== null ? <label className="block">Price (₹)<input className={inputCls} inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value.replace(/[^\d.]/g, '') })} /></label> : null}
        {it.stockQty !== undefined ? <label className="block">Stock<input className={inputCls} inputMode="numeric" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value.replace(/\D/g, '').slice(0, 5) })} /></label> : null}
      </div>
      {it.rxRequired !== undefined ? (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5" checked={f.rx} onChange={(e) => setF({ ...f, rx: e.target.checked })} /> Prescription needed
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={a.busy !== null || same || f.name.trim().length < 2} onClick={save} className={buttonClass('primary', 'sm')}>Save</button>
        <button type="button" onClick={() => setF(null)} className={buttonClass('ghost', 'sm')}>Close</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
        <input aria-label={`Reason to delete ${it.name}`} placeholder="Reason to delete (the seller sees it)" maxLength={200} className={`${inputCls} max-w-80`} value={why} onChange={(e) => setWhy(e.target.value)} />
        <button
          type="button"
          disabled={a.busy !== null || why.trim().length < 3}
          onClick={() =>
            void a.run(`l${it.id}`, async () => {
              await call(`${path}/remove`, { method: 'POST', body: { reason: why.trim() } });
              await onDone?.();
            }, 'Deleted. The seller is told.')
          }
          className={buttonClass('danger', 'sm')}
        >
          Delete
        </button>
      </div>
    </div>
  );
}
