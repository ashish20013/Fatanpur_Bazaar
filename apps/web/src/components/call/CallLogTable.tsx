import type { CallLogRow } from '@fb/shared-types';
import { formatDate } from '@/lib/format';

const KIND: Record<string, string> = { SUPPORT: 'Customer care', ORDER_RIDER: 'Rider ↔ customer', ORDER_SELLER: 'Shop (old)', RIDE: 'Ride' };

/** v2 P6b — who called whom, when, how long. Never the audio; never a phone number. */
export function CallLogTable({ rows }: { rows: CallLogRow[] }): React.ReactNode {
  if (!rows.length) return <p className="fb-card p-4 text-base text-ink-3">No calls yet.</p>;
  return (
    <div className="fb-card overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-base">
        <thead className="text-sm text-ink-3">
          <tr>
            <th className="px-3 py-2 font-semibold">When</th>
            <th className="px-3 py-2 font-semibold">From</th>
            <th className="px-3 py-2 font-semibold">To</th>
            <th className="px-3 py-2 font-semibold">Type</th>
            <th className="px-3 py-2 font-semibold">Result</th>
            <th className="px-3 py-2 font-semibold">Voice</th>
            <th className="px-3 py-2 text-right font-semibold">Length</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line">
              <td className="whitespace-nowrap px-3 py-2">{formatDate(r.at, 'en')}</td>
              <td className="px-3 py-2">{r.callerName}</td>
              <td className="px-3 py-2">{r.calleeName ?? 'Customer care (nobody picked up)'}</td>
              <td className="px-3 py-2">{KIND[r.kind] ?? r.kind}</td>
              <td className="px-3 py-2">{r.status}{r.endReason ? ` · ${r.endReason}` : ''}</td>
              {/* answered but not confirmed = most likely the network or the relay settings (or a call from before this was recorded) */}
              <td className="px-3 py-2">{r.durationSec === null ? '—' : r.connected ? (r.via === 'RELAY' ? 'Joined · relay' : r.via === 'DIRECT' ? 'Joined · direct' : 'Joined') : 'Not confirmed'}</td>
              <td className="px-3 py-2 text-right tabular-nums">{r.durationSec === null ? '—' : `${Math.floor(r.durationSec / 60)}:${String(r.durationSec % 60).padStart(2, '0')}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
