import Link from 'next/link';
import type { ReactNode } from 'react';
import { ESC_KINDS, EscalationChart, mins, type EscStats } from './EscalationChart';

export type EscRow = { id: number; kind: string; refType: string; refLabel: string; cause: string; openedAt: string; waitSec: number; resolvedAt: string | null; resolution: string | null; resolveSec: number | null };

const name = (k: string): string => ESC_KINDS.find((x) => x.kind === k)?.label ?? k;
const when = (s: string): string => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** v2 P9c (C155, owner 22 Dec) — escalation record: chart, per-kind totals, causes, and the list (open first view). */
export function EscalationsBoard({ stats, rows, base, open, days }: { stats: EscStats; rows: EscRow[]; base: string; open: boolean; days: number }): ReactNode {
  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-2 text-base" aria-label="Range">
        {[7, 14, 30, 90].map((d) => (
          <Link key={d} href={`${base}?days=${d}${open ? '&open=1' : ''}`} aria-current={d === days ? 'page' : undefined} className={`inline-flex min-h-11 items-center rounded-full border px-4 ${d === days ? 'border-em-700 bg-em-700 text-white' : 'border-line bg-card text-ink-2'}`}>
            {d} days
          </Link>
        ))}
      </nav>
      <section className="rounded-xl border border-line bg-card p-3">
        <EscalationChart stats={stats} />
      </section>
      <section className="overflow-x-auto rounded-xl border border-line bg-card">
        <table className="w-full min-w-[520px] text-left text-base">
          <caption className="sr-only">Escalations by kind, last {days} days</caption>
          <thead className="text-sm text-ink-3">
            <tr>
              <th className="p-2">Kind</th>
              <th className="p-2 text-right">Escalated</th>
              <th className="p-2 text-right">Still open</th>
              <th className="p-2 text-right">Avg wait before</th>
              <th className="p-2 text-right">Avg time to solve</th>
            </tr>
          </thead>
          <tbody>
            {stats.kinds.map((k) => (
              <tr key={k.kind} className="border-t border-line">
                <td className="p-2">
                  <span aria-hidden="true" className="mr-2 inline-block h-3 w-3 rounded-sm align-middle" style={{ background: ESC_KINDS.find((x) => x.kind === k.kind)?.color }} />
                  {name(k.kind)}
                </td>
                <td className="p-2 text-right tabular-nums">{k.count}</td>
                <td className={`p-2 text-right tabular-nums ${k.open ? 'font-semibold text-danger' : ''}`}>{k.open}</td>
                <td className="p-2 text-right tabular-nums">{mins(k.avgWaitSec)}</td>
                <td className="p-2 text-right tabular-nums">{mins(k.avgResolveSec)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {stats.causes.length ? (
        <section className="space-y-1">
          <h2 className="text-lg font-bold">Why</h2>
          <ul className="flex flex-wrap gap-2 text-sm">
            {stats.causes.map((c) => (
              <li key={`${c.kind}${c.cause}`} className="rounded-full bg-paper-2 px-3 py-1">
                {name(c.kind)} · {c.cause.replace(/_/g, ' ').toLowerCase()} · <span className="tabular-nums">{c.count}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold">{open ? 'Open now' : 'Latest'}</h2>
          <Link href={`${base}?days=${days}${open ? '' : '&open=1'}`} className="text-base text-em-700">
            {open ? 'Show all' : 'Only open'}
          </Link>
        </div>
        {rows.length === 0 ? <p className="text-base text-ink-3">{open ? 'Nothing is waiting — good.' : 'No escalations yet.'}</p> : null}
        <ul className="grid gap-2">
          {rows.map((r) => (
            <li key={r.id} className="rounded-xl border border-line bg-card p-3 text-base">
              <p className="font-semibold">
                {name(r.kind)} ·{' '}
                {r.refType === 'order' || r.refType === 'order_seller_task' ? <Link href={`/admin/orders/${r.refLabel}`}>{r.refLabel}</Link> : r.refLabel}
              </p>
              <p className="text-sm text-ink-3">
                {when(r.openedAt)} · {r.cause.replace(/_/g, ' ').toLowerCase()} · waited {mins(r.waitSec)} before
                {r.resolvedAt ? ` · ${String(r.resolution).toLowerCase()} after ${mins(r.resolveSec)}` : ''}
              </p>
              {!r.resolvedAt ? <p className="text-sm font-semibold text-danger">Still waiting</p> : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
