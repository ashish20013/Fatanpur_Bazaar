import type { ShelfReason } from '@fb/shared-types';

/**
 * A44 — which goods to put in front of THIS customer. Pure: his own purchase days, what other people usually buy together
 * with his goods, and the season's list. No names, no other customer's order ever enters or leaves here.
 */
export interface ShelfInput {
  /** today, IST, as a day number (days since epoch) */
  today: number;
  /** productId → the days he bought it (any order; repeats of the same day are fine) */
  bought: ReadonlyMap<number, readonly number[]>;
  /** productId → goods often in the same basket (already limited to pairs several different customers bought) */
  together: ReadonlyMap<number, readonly { id: number; customers: number }[]>;
  seasonal: ReadonlySet<number>;
  limit: number;
}
export interface ShelfPick {
  id: number;
  reason: ShelfReason;
  score: number;
}

/** Bought within this many days with no known rhythm → he still has it at home. */
const JUST_BOUGHT_DAYS = 7;

export function medianGap(days: readonly number[]): number | null {
  const d = [...new Set(days)].sort((a, b) => a - b);
  if (d.length < 2) return null;
  const gaps = d.slice(1).map((x, i) => x - d[i]!).sort((a, b) => a - b);
  const m = gaps.length >> 1;
  return Math.max(1, gaps.length % 2 ? gaps[m]! : (gaps[m - 1]! + gaps[m]!) / 2);
}

export function rankShelf(i: ShelfInput): ShelfPick[] {
  const out = new Map<number, ShelfPick>();
  const has = new Set<number>(); // he has it at home now: never shown, whatever else speaks for it
  const put = (id: number, reason: ShelfReason, score: number): void => {
    const cur = out.get(id);
    if (!cur || score > cur.score) out.set(id, { id, reason, score });
  };
  for (const [id, days] of i.bought) {
    if (!days.length) continue;
    const since = i.today - Math.max(...days);
    const times = new Set(days).size;
    const gap = medianGap(days);
    const ratio = gap === null ? null : since / gap;
    if (ratio === null ? since < JUST_BOUGHT_DAYS : ratio < 0.8) {
      has.add(id);
      continue;
    }
    const often = Math.min(times, 6) * 0.25;
    if (ratio !== null && ratio <= 3) put(id, 'DUE', 4 + often - Math.abs(ratio - 1) * 0.5);
    else put(id, 'OFTEN', 1 + often - Math.min(since, 180) / 360);
  }
  for (const id of i.bought.keys())
    for (const t of i.together.get(id) ?? []) if (!i.bought.has(t.id)) put(t.id, 'WITH', 1 + Math.min(t.customers, 20) * 0.05);
  for (const id of i.seasonal) {
    const cur = out.get(id);
    if (cur) out.set(id, { ...cur, score: cur.score + 2 });
    else put(id, 'SEASON', 1.75);
  }
  return [...out.values()]
    .filter((x) => !has.has(x.id))
    .sort((a, b) => b.score - a.score || a.id - b.id)
    .slice(0, i.limit);
}
