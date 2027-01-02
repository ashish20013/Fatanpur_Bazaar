import type { ReactNode } from 'react';

export type EscKind = 'ORDER_RIDER' | 'SELLER_PACK' | 'WORKER_ACCEPT' | 'RIDE' | 'BULK_CONTACT' | 'WORK_REPLY' | 'MED_STORE' | 'MED_RIDER' | 'CARE_ACCEPT' | 'CARE_GO' | 'CARE_REPORT' | 'CHAT_REPLY';
export type EscStats = {
  days: number;
  series: { date: string; counts: Record<EscKind, number> }[];
  kinds: { kind: EscKind; count: number; open: number; avgWaitSec: number | null; avgResolveSec: number | null }[];
  causes: { kind: EscKind; cause: string; count: number }[];
};

// categorical slots 1–5 in fixed order (validated reference palette); identity also carried by the legend + table
export const ESC_KINDS: { kind: EscKind; label: string; color: string }[] = [
  { kind: 'ORDER_RIDER', label: 'Order waiting for a rider', color: '#257de0' },
  { kind: 'SELLER_PACK', label: 'Shop not packing', color: '#f47230' },
  { kind: 'WORKER_ACCEPT', label: 'Worker not accepting', color: '#00b894' },
  { kind: 'RIDE', label: 'Ride not accepted', color: '#f2a600' },
  { kind: 'BULK_CONTACT', label: 'Big order not contacted', color: '#ee7fac' },
  { kind: 'WORK_REPLY', label: 'Worker did not answer', color: '#8a5a2b' },
  { kind: 'MED_STORE', label: 'Medical store did not answer', color: '#0f7c8a' },
  { kind: 'MED_RIDER', label: 'No rider for a medicine', color: '#a8456b' },
  { kind: 'CARE_ACCEPT', label: 'Test centre / hospital did not answer', color: '#7b6fd0' },
  { kind: 'CARE_GO', label: 'Vehicle or sample taker did not leave', color: '#a3a200' },
  { kind: 'CARE_REPORT', label: 'Test report late', color: '#5c6b73' },
  { kind: 'CHAT_REPLY', label: 'Chat not answered', color: '#0b7285' },
];

export const mins = (s: number | null): string => (s === null ? '—' : s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

/**
 * v2 P9c (C155) — escalations per day, stacked by kind. Server-rendered SVG (no chart library); each segment has a
 * native hover title; the legend names the colours and the table below the chart carries the same numbers.
 */
export function EscalationChart({ stats }: { stats: EscStats }): ReactNode {
  const W = 720;
  const H = 220;
  const padL = 28;
  const padB = 28;
  const plotH = H - padB - 8;
  const n = stats.series.length;
  const slot = (W - padL) / n;
  const barW = Math.max(6, Math.min(28, slot * 0.6));
  const totals = stats.series.map((d) => ESC_KINDS.reduce((a, k) => a + (d.counts[k.kind] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const step = max <= 5 ? 1 : max <= 10 ? 2 : Math.ceil(max / 5);
  const top = Math.ceil(max / step) * step;
  const y = (v: number): number => 8 + plotH - (v / top) * plotH;
  const ticks: number[] = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  const label = (d: string): string => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  const every = n > 21 ? 7 : n > 10 ? 2 : 1;
  return (
    <figure className="space-y-2">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2" aria-label="Legend">
        {ESC_KINDS.map((k) => (
          <li key={k.kind} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-3 w-3 rounded-sm" style={{ background: k.color }} />
            {k.label}
          </li>
        ))}
      </ul>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Escalations per day, last ${n} days`} className="h-auto w-full">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={padL} x2={W} y1={y(v)} y2={y(v)} stroke="#e6e2d8" strokeWidth={1} />
            <text x={padL - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#6b6b6b">
              {v}
            </text>
          </g>
        ))}
        {stats.series.map((d, i) => {
          const x = padL + i * slot + (slot - barW) / 2;
          let acc = 0;
          const segs = ESC_KINDS.filter((k) => (d.counts[k.kind] ?? 0) > 0);
          return (
            <g key={d.date}>
              {segs.map((k, j) => {
                const v = d.counts[k.kind];
                const y0 = y(acc);
                const y1 = y(acc + v);
                acc += v;
                const last = j === segs.length - 1;
                const h = Math.max(1, y0 - y1 - (last ? 0 : 2)); // 2px surface gap between stacked segments
                return (
                  <rect key={k.kind} x={x} y={y1} width={barW} height={h} rx={last ? 4 : 0} fill={k.color}>
                    <title>{`${label(d.date)} · ${k.label}: ${v}`}</title>
                  </rect>
                );
              })}
              {i % every === 0 || i === n - 1 ? (
                <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#6b6b6b">
                  {label(d.date)}
                </text>
              ) : null}
            </g>
          );
        })}
        <line x1={padL} x2={W} y1={y(0)} y2={y(0)} stroke="#9c9c9c" strokeWidth={1} />
      </svg>
      <figcaption className="text-sm text-ink-3">Escalations opened per day (IST). Hover a bar for the number; the same numbers are in the table below.</figcaption>
    </figure>
  );
}
