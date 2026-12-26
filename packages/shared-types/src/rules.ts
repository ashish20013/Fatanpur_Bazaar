/**
 * v2 P2.5a — the business rules that decide delivery time, minimum order, delivery fee, COD and shop hours.
 * Pure functions: the API decides with them (quote AND order placement), and web + app use the same code
 * only to explain ("₹40 और जोड़ें", "अभी दुकान बंद है"). Time is always IST wall-clock, passed in.
 *
 * A30 AreaRules: ilaka → gaon → zone → settings. NULL = "take it from the level above"; 0 = "nothing"
 *   (fee 0 = free, min order 0 = no minimum). Old village/zone columns used 0 for "default" — `legacyPositive`.
 * A31 PaymentRules: COD only when EVERY condition holds; the first failing one is the single reason shown.
 * A53 / C61 item rules: product → category → global, same NULL meaning.
 */

/** Minutes since midnight, IST. */
export type Minute = number;

export interface IstNow {
  /** 0 = Sunday … 6 = Saturday (JS getDay order) */
  day: number;
  minute: Minute;
}

/** "HH:MM" or "HH:MM:SS" → minutes since midnight; null if empty or malformed. */
export function toMinute(t: string | null | undefined): Minute | null {
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (h > 23 || mm > 59) return null;
  return h * 60 + mm;
}

/** minutes → "HH:MM" (24 h) */
export function fromMinute(m: Minute): string {
  const h = Math.floor(m / 60) % 24;
  return `${String(h).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** IST wall clock for a Date (server and devices may run in any zone). */
export function istNow(d: Date = new Date()): IstNow {
  const ist = new Date(d.getTime() + 330 * 60_000);
  return { day: ist.getUTCDay(), minute: ist.getUTCHours() * 60 + ist.getUTCMinutes() };
}

const dayOn = (mask: number | null | undefined, day: number): boolean => ((mask ?? 127) & (1 << day)) !== 0;

export interface TimeWindow {
  start: string; // "HH:MM[:SS]"
  end: string;
  daysMask?: number | null; // 7 bits, bit 0 = Sunday; null/127 = every day
}

/**
 * A31 — is `now` inside the window? start <= end: start <= t < end. start > end (crosses midnight):
 * t >= start (on a listed day) OR t < end (when the PREVIOUS day is listed — the window's day is the day it began).
 */
export function inWindow(now: IstNow, w: TimeWindow): boolean {
  const s = toMinute(w.start);
  const e = toMinute(w.end);
  if (s === null || e === null || s === e) return false;
  if (s < e) return dayOn(w.daysMask, now.day) && now.minute >= s && now.minute < e;
  if (now.minute >= s) return dayOn(w.daysMask, now.day);
  if (now.minute < e) return dayOn(w.daysMask, (now.day + 6) % 7);
  return false;
}

/** When a window that is active now ends, as "HH:MM". */
export function windowEnds(w: TimeWindow): string {
  return fromMinute(toMinute(w.end) ?? 0);
}

// ── A30 AreaRules ─────────────────────────────────────────────────────────────

export type AreaField = 'etaMinutes' | 'minOrder' | 'deliveryFee' | 'codEnabled';

/** One level's explicit rule values; undefined/null = not set here. */
export type AreaLevel = Partial<Record<AreaField, number | boolean | null>>;

/** Old NOT NULL columns meant "use the default" with 0. Treat 0 there as "not set". */
export function legacyPositive(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** First level (most specific first) that sets the field. The last level (settings) must set every field. */
export function resolveArea<F extends AreaField>(field: F, levels: readonly AreaLevel[]): number | boolean | null {
  for (const l of levels) {
    const v = l[field];
    if (v !== null && v !== undefined) return v;
  }
  return null;
}

export interface AreaRules {
  etaMinutes: number;
  /** rupees */
  minOrder: number;
  /** rupees */
  deliveryFee: number;
  codEnabled: boolean;
}

export function resolveAreaRules(levels: readonly AreaLevel[]): AreaRules {
  return {
    etaMinutes: Math.min(1440, Math.max(1, Number(resolveArea('etaMinutes', levels) ?? 45))),
    minOrder: Math.max(0, Number(resolveArea('minOrder', levels) ?? 0)),
    deliveryFee: Math.max(0, Number(resolveArea('deliveryFee', levels) ?? 0)),
    codEnabled: Boolean(resolveArea('codEnabled', levels) ?? true),
  };
}

// ── A53 / C61 item rules (product → category → global) ────────────────────────

export interface ItemRuleLevel {
  codEnabled?: boolean | null;
  etaMinutes?: number | null;
  openTime?: string | null;
  closeTime?: string | null;
  daysMask?: number | null;
}

export interface ItemRules {
  codEnabled: boolean;
  etaMinutes: number | null;
  hours: TimeWindow | null;
}

export function resolveItemRules(levels: readonly ItemRuleLevel[]): ItemRules {
  const pick = <K extends keyof ItemRuleLevel>(k: K): ItemRuleLevel[K] | null => {
    for (const l of levels) if (l[k] !== null && l[k] !== undefined) return l[k];
    return null;
  };
  // Hours come as a set from the first level that has BOTH times (half a pair never mixes with another level).
  const hoursLevel = levels.find((l) => l.openTime && l.closeTime);
  return {
    codEnabled: (pick('codEnabled') as boolean | null) ?? true,
    etaMinutes: (pick('etaMinutes') as number | null) ?? null,
    hours: hoursLevel ? { start: hoursLevel.openTime as string, end: hoursLevel.closeTime as string, daysMask: hoursLevel.daysMask ?? null } : null,
  };
}

/** Shop/category hours: open now? If not, the "HH:MM" it opens next (same rule as inWindow). */
export function openState(now: IstNow, hours: TimeWindow | null): { open: boolean; opensAt: string | null } {
  if (!hours) return { open: true, opensAt: null };
  if (inWindow(now, hours)) return { open: true, opensAt: null };
  return { open: false, opensAt: fromMinute(toMinute(hours.start) ?? 0) };
}

/** What the customer is told: the LONGER of the area time and every item's own time. */
export function displayEta(areaEta: number, itemEtas: readonly (number | null)[]): number {
  return Math.max(areaEta, ...itemEtas.map((e) => e ?? 0));
}

// ── A31 PaymentRules ─────────────────────────────────────────────────────────

/** Verticals that are always paid in advance (A31 condition 3). */
export const PREPAID_ONLY_VERTICALS: readonly string[] = ['BUILDING_MATERIAL', 'BIKE_TAXI', 'WORKER', 'PLAN', 'DOCTOR'];

export type CodBlock =
  | 'COD_OFF'
  | 'ITEM_NO_COD'
  | 'PREPAID_VERTICAL'
  | 'AREA_NO_COD'
  | 'COD_WINDOW'
  | 'TRUST'
  | 'RISK';

export interface CodContext {
  globalCod: boolean;
  items: readonly { name: string; codEnabled: boolean; vertical?: string | null }[];
  areaCod: boolean;
  windows: readonly (TimeWindow & { labelHi?: string | null; labelEn?: string | null })[];
  now: IstNow;
  /** v1 trust gate (phone verified / delivered count / unverified limit) — computed by the caller */
  trustOk: boolean;
  /** flagged user, etc. */
  riskOk: boolean;
}

export interface CodDecision {
  allowed: boolean;
  code?: CodBlock;
  reasonHi?: string;
  reasonEn?: string;
  /** "HH:MM" when a COD-off window ends */
  until?: string;
}

/** A31 — COD only when ALL hold. The first failing condition is the one reason shown. */
export function evaluateCod(c: CodContext): CodDecision {
  if (!c.globalCod) return { allowed: false, code: 'COD_OFF', reasonHi: 'अभी कैश ऑन डिलीवरी बंद है', reasonEn: 'Cash on delivery is off right now' };
  const noCod = c.items.find((i) => !i.codEnabled);
  if (noCod) return { allowed: false, code: 'ITEM_NO_COD', reasonHi: `"${noCod.name}" पर कैश ऑन डिलीवरी नहीं`, reasonEn: `No cash on delivery for "${noCod.name}"` };
  const pre = c.items.find((i) => i.vertical && PREPAID_ONLY_VERTICALS.includes(i.vertical));
  if (pre) return { allowed: false, code: 'PREPAID_VERTICAL', reasonHi: `"${pre.name}" का पैसा पहले देना होता है`, reasonEn: `"${pre.name}" is paid in advance` };
  if (!c.areaCod) return { allowed: false, code: 'AREA_NO_COD', reasonHi: 'आपके इलाके में कैश ऑन डिलीवरी नहीं', reasonEn: 'No cash on delivery in your area' };
  const w = c.windows.find((x) => inWindow(c.now, x));
  if (w) {
    const until = windowEnds(w);
    return { allowed: false, code: 'COD_WINDOW', until, reasonHi: `इस समय कैश ऑन डिलीवरी बंद है — ${until} बजे से फिर चालू`, reasonEn: `Cash on delivery is off now — back at ${until}` };
  }
  if (!c.trustOk) return { allowed: false, code: 'TRUST', reasonHi: 'पहला ऑर्डर ऑनलाइन भुगतान से करें', reasonEn: 'Please pay online for this order' };
  if (!c.riskOk) return { allowed: false, code: 'RISK', reasonHi: 'इस ऑर्डर पर कैश ऑन डिलीवरी नहीं', reasonEn: 'Cash on delivery is not available for this order' };
  return { allowed: true };
}
