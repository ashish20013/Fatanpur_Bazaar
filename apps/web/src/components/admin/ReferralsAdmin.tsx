'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReferralFunnel, ReferralRow } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { buttonClass } from '../ui';

const STEP: Record<ReferralFunnel['steps'][number]['event'], string> = { LINK_OPEN: 'Link opened', SIGNUP: 'Account made', FIRST_ORDER: 'First order', DELIVERED: 'Delivered', REWARDED: 'Reward paid', FLAGGED: 'Flagged' };
const STAGE: Record<ReferralRow['stage'], string> = { SIGNED_UP: 'Joined', ORDERED: 'Ordered', DELIVERED: 'Delivered', REWARDED: 'Rewarded', FLAGGED: 'Flagged', REJECTED: 'Rejected' };
const FILTERS = ['ALL', 'PENDING', 'FLAGGED', 'REWARDED'] as const;
const d = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : '—');

/** v2 P8b (A43) — Refer & earn: the funnel, every referral and how far it got, flagged ones to approve or reject. */
export function ReferralsAdmin({ funnel, rows, status }: { funnel: ReferralFunnel; rows: ReferralRow[]; status: string }): React.ReactNode {
  const router = useRouter();
  const [note, setNote] = useState<Record<number, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const act = async (id: number, what: 'approve' | 'reject'): Promise<void> => {
    setBusy(id);
    setErr(null);
    try {
      await call(`/admin/referrals/${id}/${what}`, { method: 'POST', body: what === 'reject' ? { note: note[id]?.trim() } : {} });
      router.refresh();
    } catch (e) {
      setErr(errText(e, 'en'));
    } finally {
      setBusy(null);
    }
  };
  const first = funnel.steps[0]!.count || 1;
  return (
    <div className="space-y-4">
      <section className="fb-card space-y-2 p-4">
        <h2 className="text-lg font-bold">Last {funnel.days} days</h2>
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {funnel.steps.map((s) => (
            <li key={s.event} className={`rounded border p-3 ${s.event === 'FLAGGED' ? 'border-au-300 bg-au-50' : 'border-line'}`}>
              <p className="text-xl font-bold tabular-nums">{s.count}</p>
              <p className="text-sm text-ink-2">{STEP[s.event]}</p>
              {s.event !== 'LINK_OPEN' && s.event !== 'FLAGGED' ? <p className="text-sm text-ink-3">{Math.round((s.count * 100) / first)}% of opens</p> : null}
            </li>
          ))}
        </ol>
        <p className="text-base">
          Paid in rewards: <span className="font-bold tabular-nums">₹{funnel.paid}</span>
        </p>
        {funnel.top.length ? (
          <p className="text-sm text-ink-2">
            Top: {funnel.top.slice(0, 5).map((x) => `${x.name ?? '#' + x.userId} (${x.signups} joined, ${x.rewarded} paid)`).join(' · ')}
          </p>
        ) : null}
      </section>
      <div role="tablist" className="flex flex-wrap gap-x-1 border-b border-line">
        {FILTERS.map((f) => (
          <Link key={f} href={`/admin/referrals?status=${f}`} role="tab" aria-selected={status === f} className={`-mb-px flex h-11 items-center border-b-2 px-3 text-base font-semibold no-underline ${status === f ? 'border-em-700 text-em-800' : 'border-transparent text-ink-2'}`}>
            {f.charAt(0) + f.slice(1).toLowerCase()}
          </Link>
        ))}
      </div>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {rows.length === 0 ? <p className="fb-card p-4 text-base text-ink-2">No referrals here.</p> : null}
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className={`fb-card space-y-1 p-3 ${r.stage === 'FLAGGED' ? 'ring-2 ring-au-300' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                {r.referrer.name ?? '—'} <span className="font-normal text-ink-3">({r.referrer.code} · {r.linkOpens} link opens)</span> → {r.referred.name ?? '—'}
              </p>
              <span className={`rounded-full px-3 py-1 text-sm font-semibold ${r.stage === 'REWARDED' ? 'bg-em-50 text-em-700' : r.stage === 'FLAGGED' ? 'bg-au-50 text-au-700' : r.stage === 'REJECTED' ? 'bg-paper-2 text-danger' : 'bg-paper-2 text-ink-2'}`}>{STAGE[r.stage]}</span>
            </div>
            <p className="text-sm text-ink-2 tabular-nums">
              {r.referrer.phone} → {r.referred.phone} · {r.source === 'LINK' ? 'via link' : 'typed code'} · joined {d(r.createdAt)} · first order {r.firstOrder ?? '—'} · delivered {d(r.deliveredAt)}
              {r.reward ? ` · ₹${r.reward} on ${d(r.rewardedAt)}` : ''}
            </p>
            {r.flagReason ? <p className="text-sm text-au-700">Why flagged: {r.flagReason}</p> : null}
            {r.stage === 'FLAGGED' ? (
              <div className="flex flex-wrap items-end gap-2 pt-1">
                <button type="button" disabled={busy !== null} onClick={() => void act(r.id, 'approve')} className={buttonClass('primary', 'sm')}>
                  Approve &amp; pay
                </button>
                <input aria-label="Reason to reject" placeholder="Reason to reject" maxLength={255} className="h-11 min-w-48 flex-1 rounded border border-line-2 bg-card px-2" value={note[r.id] ?? ''} onChange={(e) => setNote((n) => ({ ...n, [r.id]: e.target.value }))} />
                <button type="button" disabled={busy !== null || (note[r.id] ?? '').trim().length < 3} onClick={() => void act(r.id, 'reject')} className={buttonClass('secondary', 'sm')}>
                  Reject
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
