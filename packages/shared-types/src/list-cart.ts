import type { ListLine, ListOption } from './api';

/** v2 P11b (A45) — the check screen's own state, the same on the website and in the app. */
export interface ListRow {
  asked: string;
  options: ListOption[];
  /** index into `options`; null = nothing chosen yet (it is NOT added) */
  pick: number | null;
  qty: number;
  /** he said "not this one" */
  skip: boolean;
}

export const startRows = (lines: readonly ListLine[]): ListRow[] =>
  lines.map((l) => ({ asked: l.asked, options: l.options, pick: l.match === 'SURE' ? 0 : null, qty: l.options[0]?.quantity ?? 1, skip: false }));

/** Choosing another item takes the quantity worked out for that item's pack. */
export const pickRow = (r: ListRow, i: number | null): ListRow => ({ ...r, pick: i, skip: i === null, qty: i === null ? r.qty : (r.options[i]?.quantity ?? 1) });

export const setRowQty = (r: ListRow, qty: number): ListRow => {
  const o = r.pick === null ? null : r.options[r.pick];
  return o ? { ...r, qty: Math.min(o.max, Math.max(1, Math.round(qty))) } : r;
};

/** not chosen and not refused — he may simply have missed them */
export const undecided = (rows: readonly ListRow[]): number => rows.filter((r) => r.pick === null && !r.skip && r.options.some((o) => o.inStock)).length;

export function chosen(rows: readonly ListRow[]): { count: number; total: string; items: { productId: number; quantity: number; offerId: number | null; variantId: number | null }[] } {
  let paise = 0;
  const items = rows.flatMap((r) => {
    const o = r.pick === null ? undefined : r.options[r.pick];
    if (!o || !o.inStock) return [];
    paise += Math.round(Number(o.price) * 100) * r.qty;
    return [{ productId: o.productId, quantity: r.qty, offerId: o.offerId, variantId: o.variantId }];
  });
  return { count: items.length, total: (paise / 100).toFixed(2), items };
}
