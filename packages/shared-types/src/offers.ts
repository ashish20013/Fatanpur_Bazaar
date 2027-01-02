// v2 P3a — seller offers and the automatic best seller (A33/A34). Pure: the API and the tests use it.
//
// C79: the default seller's offer is the product row itself, so `offerId: null` means "Fatanpur Bazaar".

/** One way to buy a product: from one seller, at that seller's price and stock. */
export interface OfferCandidate {
  /** null = the default seller (the product row). */
  offerId: number | null;
  sellerId: number;
  /** Selling price in paise (integer). */
  pricePaise: number;
  stock: number;
  /** Seller's rating 0–5; 0 when nobody has rated yet. */
  rating: number;
  /** Measured average packing minutes; null when not known (scored as middling). */
  packMin: number | null;
}

export interface BestSellerWeights {
  stock: number;
  speed: number;
  price: number;
  rating: number;
}

export const DEFAULT_BEST_SELLER_WEIGHTS: BestSellerWeights = { stock: 0.2, speed: 0.25, price: 0.35, rating: 0.2 };

/** Ten or more in stock counts as "plenty"; below that the stock score falls off in a straight line. */
const STOCK_PLENTY = 10;

/** 0..1 where the lowest value is 1 and the highest 0. All equal → every one gets 1. */
function lowIsGood(v: number, min: number, max: number): number {
  return max === min ? 1 : 1 - (v - min) / (max - min);
}

/**
 * A34 — pick the offer a one-tap "add to cart" uses.
 *
 * Only candidates with stock > 0 compete (the caller has already dropped unapproved offers,
 * paused sellers and buy-disabled offers). A pinned seller wins whenever it is still in that set.
 * Ties go to the default seller, then to the lower offer id, so the same inputs always give the same
 * answer and cached cards never flicker between two sellers.
 *
 * Returns null when nobody has stock — the card then shows the default offer as "out of stock".
 */
export function pickBestOffer(
  candidates: readonly OfferCandidate[],
  weights: BestSellerWeights = DEFAULT_BEST_SELLER_WEIGHTS,
  pinnedSellerId: number | null = null,
): OfferCandidate | null {
  const live = candidates.filter((c) => c.stock > 0);
  if (!live.length) return null;
  if (pinnedSellerId !== null) {
    const pinned = live.find((c) => c.sellerId === pinnedSellerId);
    if (pinned) return pinned;
  }
  if (live.length === 1) return live[0];

  const prices = live.map((c) => c.pricePaise);
  const known = live.map((c) => c.packMin).filter((m): m is number => m !== null);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const minM = known.length ? Math.min(...known) : 0;
  const maxM = known.length ? Math.max(...known) : 0;

  const score = (c: OfferCandidate): number =>
    weights.stock * Math.min(1, c.stock / STOCK_PLENTY) +
    weights.speed * (c.packMin === null ? 0.5 : lowIsGood(c.packMin, minM, maxM)) +
    weights.price * lowIsGood(c.pricePaise, minP, maxP) +
    weights.rating * Math.max(0, Math.min(1, c.rating / 5));

  let best = live[0];
  let bestScore = score(best);
  for (const c of live.slice(1)) {
    const s = score(c);
    // 1e-9: floating sums of the same weights must not decide a tie by rounding noise.
    const better = s > bestScore + 1e-9;
    const tie = Math.abs(s - bestScore) <= 1e-9;
    if (better || (tie && rankTie(c, best) < 0)) {
      best = c;
      bestScore = s;
    }
  }
  return best;
}

function rankTie(a: OfferCandidate, b: OfferCandidate): number {
  if (a.offerId === null) return -1;
  if (b.offerId === null) return 1;
  return a.offerId - b.offerId;
}

/** Shown on a card / in the "other sellers" sheet. */
export interface SellerRef {
  id: number;
  name: string;
  nameHi: string | null;
  slug: string;
  isDefault: boolean;
}

/** One line in the product page's "दूसरे विक्रेता (n)" sheet. */
export interface OfferView {
  offerId: number | null;
  /** P3b — the pack this offer is for (null = the product's base pack). */
  variantId?: number | null;
  seller: SellerRef;
  price: string;
  inStock: boolean;
  /** Caps the quantity stepper for this seller (same as ProductDetail.stockQty for the default seller). */
  stockQty: number;
  codEnabled: boolean;
  rating: { avg: string; count: number };
  isBest: boolean;
}

/**
 * P3b (A36) — one pack size of a product. `variantId` null = the product's own base pack (C85).
 * Price/stock/offerId are the BEST seller's for that pack (A34); `seller` is set only when that is
 * not the default seller.
 */
/** C184 — the pack a product's page opens on: the cheapest in stock (the first when none is). */
export function cheapestPack(packs: readonly { price: string; inStock: boolean }[]): number {
  let at = -1;
  packs.forEach((p, i) => {
    if (p.inStock && (at < 0 || Number(p.price) < Number(packs[at]!.price))) at = i;
  });
  return Math.max(0, at);
}
/** C307 — what a pack is called: its own name, then its size ("बड़ा पैकेट · 1 पैकेट"). A name that already says the size stands alone. */
export function packText(name: string | null | undefined, size: string): string {
  const n = name?.trim();
  return !n ? size : n.toLowerCase().includes(size.toLowerCase()) ? n : `${n} · ${size}`;
}
/** The pack's own name in the reader's language; null when it has none and goes by its size. */
export const packName = (v: { labelHi: string | null; labelEn: string | null }, lang: 'hi' | 'en'): string | null => (lang === 'hi' ? v.labelHi || v.labelEn : v.labelEn || v.labelHi) || null;
export interface VariantView {
  variantId: number | null;
  labelHi: string | null;
  labelEn: string | null;
  unit: string;
  unitValue: string;
  /** Ready to show, same wording as the card's unit ("5 किलो"). */
  displayUnit: string;
  price: string;
  inStock: boolean;
  stockQty: number;
  offerId: number | null;
  seller: SellerRef | null;
}
