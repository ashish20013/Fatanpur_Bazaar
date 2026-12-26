import { toPaise } from '../common/utils/money';

/** v2 P11d (A47) — money of a big order. Integer paise; the client's totals are never read. */
export interface BulkLine {
  quantity: number;
  price: string | null;
}
export const linePaise = (l: BulkLine): number | null => (l.price === null ? null : toPaise(l.price) * l.quantity);

/** What our own prices make of his list. Goods we do not carry count as nothing — the screen says so. */
export const estimate = (lines: readonly BulkLine[]): number => lines.reduce((s, l) => s + (linePaise(l) ?? 0), 0);

/** DECIMAL(10,2) is the column; a slip of the keyboard must not reach it. */
export const MAX_TOTAL = 9_999_999_900;

export type QuoteProblem = 'NO_LINES' | 'DISCOUNT_TOO_BIG' | 'ZERO' | 'TOO_BIG';
export function quoteTotal(lines: readonly { quantity: number; price: string }[], deliveryFee: string, discount: string): { ok: true; total: number } | { ok: false; why: QuoteProblem } {
  if (!lines.length) return { ok: false, why: 'NO_LINES' };
  const goods = estimate(lines);
  const before = goods + toPaise(deliveryFee);
  const off = toPaise(discount);
  if (before > MAX_TOTAL) return { ok: false, why: 'TOO_BIG' };
  if (off > before) return { ok: false, why: 'DISCOUNT_TOO_BIG' };
  if (before - off <= 0) return { ok: false, why: 'ZERO' };
  return { ok: true, total: before - off };
}

/** P11f — the part asked for first: whole rupees, never more than the price, never nothing. */
export const advanceOf = (totalPaise: number, percent: number): number => Math.min(totalPaise, Math.max(100, Math.ceil((totalPaise * percent) / 10_000) * 100));

export type BulkPart = 'ADVANCE' | 'BALANCE';
/**
 * The payment reference carries the price list it pays for and which part ("BK-20261224-0003-2", the rest: "…-2B"): a
 * payment page left open on an old price can then never settle a newer one, and an advance never counts as the rest.
 */
export const payRef = (no: string, version: number, part: BulkPart = 'ADVANCE'): string => `${no}-${version}${part === 'BALANCE' ? 'B' : ''}`;
export function readPayRef(ref: string): { no: string; version: number; part: BulkPart } | null {
  const m = /^(BK-\d{8}-\d{4,6})-(\d{1,4})(B?)$/.exec(ref);
  return m ? { no: m[1]!, version: Number(m[2]), part: m[3] ? 'BALANCE' : 'ADVANCE' } : null;
}
