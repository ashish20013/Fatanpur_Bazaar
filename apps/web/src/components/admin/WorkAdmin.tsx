'use client';

import { useState } from 'react';
import { WORK_GROUPS, type WorkAdCard, type WorkGroup, type WorkType } from '@fb/shared-types';
import { call } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { Badge, buttonClass } from '../ui';
import { AdminKycDocs } from './AdminKycDocs';
import { useAdminAction } from './admin-client';
import { Notice, inputCls } from './form-kit';
import { ListedEdit } from './ListedEdit';

type Ad = Omit<WorkAdCard, 'workerName' | 'village' | 'jobsDone'> & { type: string; on: boolean; hiddenReason: string | null };
export type AdminWorker = { id: number; name: string | null; active: boolean; available: boolean; village: string | null; jobsDone: number; papersWaiting: number; missing: string[]; ads: Ad[] };
export type AdminWorkType = WorkType & { active: boolean; sortOrder: number };
const GROUP: Record<WorkGroup, string> = { HOME: 'Home', BUILD: 'Building', FARM: 'Farm', OTHER: 'Other' };

/** v2 P14e — workers (those with papers to check first), their jobs with hide / show, and the kinds of work. */
export function WorkAdmin({ workers, types, owner }: { workers: { items: AdminWorker[]; total: number }; types: AdminWorkType[]; owner: boolean }): React.ReactNode {
  const [tab, setTab] = useState<'workers' | 'types'>('workers');
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex gap-2">
        {(['workers', 'types'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-11 rounded border px-4 text-base ${tab === k ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}>
            {k === 'workers' ? `Workers (${workers.total})` : `Kinds of work (${types.length})`}
          </button>
        ))}
      </div>
      {tab === 'workers' ? <Workers items={workers.items} owner={owner} /> : <Types types={types} />}
    </div>
  );
}

function Workers({ items, owner }: { items: AdminWorker[]; owner: boolean }): React.ReactNode {
  const a = useAdminAction();
  const [why, setWhy] = useState<Record<number, string>>({});
  if (!items.length) return <p className="fb-card p-4 text-base">No workers yet. They register from the Services page and appear under Partner applications.</p>;
  return (
    <div className="space-y-3">
      <Notice err={a.err} ok={a.ok} />
      {items.map((w) => (
        <section key={w.id} className="fb-card space-y-2 p-4 text-base" aria-label={w.name ?? `Worker ${w.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              <b>{w.name ?? '—'}</b> {w.village ? `· ${w.village}` : ''} · {w.jobsDone} jobs done
            </p>
            <Badge tone={w.missing.length ? 'warn' : w.available && w.active ? 'ok' : 'muted'}>{!w.active ? 'Account off' : w.missing.length ? `Needs ${w.missing.join(', ')}` : w.available ? 'Taking work' : 'Not taking work'}</Badge>
          </div>
          {w.papersWaiting ? <p className="font-semibold text-danger">{w.papersWaiting} paper(s) to check</p> : null}
          <AdminKycDocs path={`/admin/work/workers/${w.id}/documents`} />
          {w.ads.map((x) => (
            <div key={x.id} className="space-y-2 border-t border-line pt-2">
              <p>
                <b>{x.title}</b> · {x.type} · {x.price ? `₹${x.price} / ${x.unit.toLowerCase()}` : 'price by talk'}
                <span className="text-sm text-ink-3"> · updated {formatDate(x.updatedAt, 'en')}{x.on ? '' : ' · paused by the worker'}</span>
              </p>
              {x.about ? <p className="text-ink-2">{x.about}</p> : null}
              {x.hiddenReason ? (
                <p className="flex flex-wrap items-center gap-2 text-danger">
                  Hidden: {x.hiddenReason}
                  <button type="button" disabled={a.busy !== null} onClick={() => void a.run(`h${x.id}`, () => call(`/admin/work/ads/${x.id}/hide`, { method: 'POST', body: { reason: null } }), 'Shown again.')} className={buttonClass('secondary', 'sm')}>
                    Show again
                  </button>
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <input aria-label={`Reason to hide ${x.title}`} placeholder="Reason to hide (the worker sees it)" maxLength={255} className={`${inputCls} max-w-80`} value={why[x.id] ?? ''} onChange={(e) => setWhy({ ...why, [x.id]: e.target.value })} />
                  <button type="button" disabled={a.busy !== null || (why[x.id] ?? '').trim().length < 3} onClick={() => void a.run(`h${x.id}`, () => call(`/admin/work/ads/${x.id}/hide`, { method: 'POST', body: { reason: why[x.id]!.trim() } }), 'Hidden from customers.')} className={buttonClass('ghost', 'sm')}>
                    Hide
                  </button>
                </div>
              )}
              {owner ? <ListedEdit it={{ subject: 'WORK_AD', id: x.id, name: x.title, price: x.price }} a={a} /> : null}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

const NEW: AdminWorkType = { id: 0, slug: '', group: 'HOME', nameHi: '', nameEn: '', hintHi: null, hintEn: null, people: 0, active: true, sortOrder: 50 };

function Types({ types }: { types: AdminWorkType[] }): React.ReactNode {
  const a = useAdminAction();
  const [f, setF] = useState<AdminWorkType | null>(null);
  const body = (t: AdminWorkType): unknown => ({ group: t.group, name: t.nameEn.trim(), nameHi: t.nameHi.trim(), hint: t.hintEn?.trim() || undefined, hintHi: t.hintHi?.trim() || undefined, active: t.active, sortOrder: t.sortOrder });
  const save = (t: AdminWorkType, msg: string): void => void a.run(`t${t.id}`, () => call(t.id ? `/admin/work/types/${t.id}` : '/admin/work/types', { method: t.id ? 'PUT' : 'POST', body: body(t) }), msg).then(() => setF(null));
  return (
    <div className="space-y-3">
      <Notice err={a.err} ok={a.ok} />
      {f ? (
        <form
          className="fb-card grid gap-3 p-4 text-base sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save(f, 'Saved.');
          }}
        >
          <label>Name (Hindi)<input className={inputCls} required minLength={2} maxLength={80} value={f.nameHi} onChange={(e) => setF({ ...f, nameHi: e.target.value })} /></label>
          <label>Name (English)<input className={inputCls} required minLength={2} maxLength={80} value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} /></label>
          <label>Small line (Hindi)<input className={inputCls} maxLength={160} value={f.hintHi ?? ''} onChange={(e) => setF({ ...f, hintHi: e.target.value })} /></label>
          <label>Small line (English)<input className={inputCls} maxLength={160} value={f.hintEn ?? ''} onChange={(e) => setF({ ...f, hintEn: e.target.value })} /></label>
          <label>
            Group
            <select className={inputCls} value={f.group} onChange={(e) => setF({ ...f, group: e.target.value as WorkGroup })}>
              {WORK_GROUPS.map((g) => (
                <option key={g} value={g}>{GROUP[g]}</option>
              ))}
            </select>
          </label>
          <label>Order<input className={inputCls} type="number" min={0} max={9999} value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: Number(e.target.value) })} /></label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={a.busy !== null} className={buttonClass('primary', 'sm')}>Save</button>
            <button type="button" onClick={() => setF(null)} className={buttonClass('ghost', 'sm')}>Close</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setF(NEW)} className={buttonClass('primary', 'sm')}>Add a kind of work</button>
      )}
      <ul className="space-y-2">
        {types.map((t) => (
          <li key={t.id} className="fb-card flex flex-wrap items-center justify-between gap-2 p-3 text-base">
            <span>
              <b>{t.nameHi}</b> · {t.nameEn} · {GROUP[t.group]} · {t.people} people{t.active ? '' : ' · OFF'}
            </span>
            <span className="flex gap-2">
              <button type="button" onClick={() => setF(t)} className={buttonClass('ghost', 'sm')}>Edit</button>
              <button type="button" disabled={a.busy !== null} onClick={() => save({ ...t, active: !t.active }, t.active ? 'Turned off.' : 'Turned on.')} className={buttonClass('secondary', 'sm')}>{t.active ? 'Turn off' : 'Turn on'}</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
