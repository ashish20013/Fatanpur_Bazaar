'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { ListingView } from '@fb/shared-types';
import { call } from '@/lib/client';
import { buttonClass } from '../ui';
import { useAdminAction } from './admin-client';
import { inputCls } from './form-kit';

const TABS = ['PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED'] as const;

/** v2 P9b-2 (C154) — school / coaching listings: approve, refuse or take down (reason shown to the sender). */
export function ListingsAdmin({ rows, status }: { rows: ListingView[]; status: (typeof TABS)[number] }): React.ReactNode {
  const a = useAdminAction();
  const [why, setWhy] = useState<Record<number, string>>({});
  const act = (l: ListingView, action: 'approve' | 'reject' | 'archive'): void => {
    void a.run(`${action}${l.id}`, () => call(`/admin/listings/${l.id}/${action}`, { method: 'POST', body: action === 'approve' ? {} : { reason: why[l.id] } }), action === 'approve' ? 'Approved — it is public now.' : 'Done — the sender was told.');
  };
  return (
    <div className="space-y-3">
      <nav className="flex flex-wrap gap-2" aria-label="Status">
        {TABS.map((s) => (
          <Link key={s} href={`/admin/listings?status=${s}`} aria-current={s === status ? 'page' : undefined} className={buttonClass(s === status ? 'primary' : 'ghost', 'sm')}>
            {s === 'PENDING' ? 'To review' : s === 'APPROVED' ? 'Live' : s === 'REJECTED' ? 'Refused' : 'Taken down'}
          </Link>
        ))}
      </nav>
      {a.err ? <p role="alert" className="text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-3 text-base text-em-800">{a.ok}</p> : null}
      {rows.length === 0 ? <p className="text-base text-ink-3">Nothing here.</p> : null}
      <ul className="grid gap-2">
        {rows.map((l) => (
          <li key={l.id} className="space-y-2 rounded-xl border border-line bg-card p-3">
            <p className="font-semibold">
              {l.name} <span className="font-normal text-ink-3">· {l.kind === 'SCHOOL' ? 'School' : 'Coaching'} · {l.villageHi ?? l.villageText}</span>
            </p>
            <p className="text-sm text-ink-2">
              Classes: {l.classes}
              {l.medium ? ` · ${l.medium}` : ''}
              {l.feesText ? ` · Fees: ${l.feesText}` : ''}
              {l.timings ? ` · ${l.timings}` : ''}
            </p>
            <p className="text-sm text-ink-3">{l.address}</p>
            {l.about ? <p className="text-sm text-ink-2">{l.about}</p> : null}
            {l.reason ? <p className="text-sm text-danger">Reason: {l.reason}</p> : null}
            <div className="flex flex-wrap items-end gap-2">
              {status !== 'APPROVED' ? (
                <button type="button" className={buttonClass('primary', 'md')} disabled={a.busy !== null} onClick={() => act(l, 'approve')}>
                  Approve
                </button>
              ) : (
                <a href={`/school/${l.slug}`} target="_blank" rel="noopener" className={buttonClass('ghost', 'md')}>
                  Open page
                </a>
              )}
              {status !== 'ARCHIVED' ? (
                <>
                  <label className="block min-w-48 flex-1 text-sm">
                    Reason (sender sees it)
                    <input className={`${inputCls} mt-1`} value={why[l.id] ?? ''} maxLength={300} onChange={(e) => setWhy({ ...why, [l.id]: e.target.value })} />
                  </label>
                  {status === 'PENDING' ? (
                    <button type="button" className={buttonClass('secondary', 'md')} disabled={a.busy !== null || !(why[l.id] ?? '').trim()} onClick={() => act(l, 'reject')}>
                      Refuse
                    </button>
                  ) : null}
                  <button type="button" className={buttonClass('secondary', 'md')} disabled={a.busy !== null || !(why[l.id] ?? '').trim()} onClick={() => act(l, 'archive')}>
                    Take down
                  </button>
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
