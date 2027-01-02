import { hiddenCategories } from '../../common/client';
import type { Knex } from 'knex';
import { packText, type ProductCard, type ProductImage } from '@fb/shared-types';
import { toPaise } from '../../common/utils/money';

/** Columns every listing selects (A9) — one builder so no page grows its own N+1 variant. */
export const CARD_COLUMNS = [
  'p.id', 'p.name', 'p.name_hi', 'p.slug', 'p.item_type', 'p.unit', 'p.unit_value', 'p.mrp', 'p.price',
  'p.stock_qty', 'p.is_available', 'p.prescription_required', 'p.rating_avg', 'p.rating_count', 'p.pinned_seller_id', 'p.buy_enabled', 'p.listed_by_seller_id',
  's.show_on_product', 's.mediator_note as supplier_note',
  // A53 shop hours — product pair wins, else the category's
  'p.open_time', 'p.close_time', 'p.days_mask', 'c.open_time as c_open_time', 'c.close_time as c_close_time', 'c.days_mask as c_days_mask',
];
/** The customer site is Hindi-first, so the shop's Hindi name wins when it has one. */
export const supplierNameCol = (db: Knex): Knex.Raw => db.raw('COALESCE(s.name_hi, s.name) AS supplier_name');
/**
 * First image via correlated subquery (single round-trip, no N+1), plus the icon and the
 * ROOT category slug (tile colour family) from the `pc` parent join that `cardBase` adds.
 * The product's own icon wins over its category's — one icon per category cannot tell a diya from
 * a rocket, or a tablet from a test kit.
 */
export const IMG_SUBQUERIES = [
  '(SELECT url_sm FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS img_sm',
  '(SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS img',
  'COALESCE(p.icon, c.icon, pc.icon) AS cat_icon',
  'COALESCE(pc.slug, c.slug) AS root_slug',
];

/**
 * C311 — an item a shop listed itself has no stock of ours behind it: it is shown only while that shop, or another one, is active
 * and has an accepted offer on it. Ours (no shop behind it) are not touched by this.
 */
export const shopStandsSql = (alias = 'p'): string =>
  `(${alias}.listed_by_seller_id IS NULL OR ${alias}.stock_qty > 0 OR EXISTS (SELECT 1 FROM seller_offers lo JOIN sellers ls ON ls.id = lo.seller_id WHERE lo.product_id = ${alias}.id AND lo.status = 'APPROVED' AND ls.status = 'ACTIVE'))`;

/**
 * The shared FROM/JOIN/WHERE of every product listing: available product, active category whose
 * parent (if any) is active too, and a vertical that Compliance allows. Callers add filters + sort.
 */
export function cardBase(db: Knex, verticals: readonly string[]): Knex.QueryBuilder {
  return db('products as p')
    .join('categories as c', 'c.id', 'p.category_id')
    .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
    .leftJoin('suppliers as s', 's.id', 'p.supplier_id')
    .where('p.is_available', 1)
    .whereRaw(shopStandsSql())
    .where('c.is_active', 1)
    .where((q) => q.whereNull('pc.id').orWhere('pc.is_active', 1))
    .whereIn('c.vertical', verticals as string[])
    .modify((q) => {
      const out = [...hiddenCategories()];
      if (out.length) q.whereNotIn('c.id', out);
    });
}

export type CardRow = Record<string, unknown>;

export function discountPercent(mrp: string, price: string): number {
  const m = toPaise(mrp);
  const p = toPaise(price);
  return m > p && m > 0 ? Math.round(((m - p) * 100) / m) : 0;
}

export function unitLabel(unit: string, unitValue: string | number): string {
  const v = Number(unitValue);
  const map: Record<string, string> = { kg: 'किलो', g: 'ग्राम', gm: 'ग्राम', l: 'लीटर', litre: 'लीटर', ml: 'मि.ली.', piece: 'पीस', pc: 'पीस', dozen: 'दर्जन', pack: 'पैकेट', bundle: 'गड्डी', visit: 'विज़िट', packet: 'पैकेट', bottle: 'बोतल', box: 'डिब्बा', pair: 'जोड़ी', bag: 'बोरी', metre: 'मीटर', m: 'मीटर', trip: 'फेरा', hour: 'घंटा', test: 'जाँच', plate: 'प्लेट', set: 'सेट', strip: 'पत्ता', cup: 'कप' };
  const u = map[unit.toLowerCase()] ?? unit;
  return `${Number.isInteger(v) ? v : v.toString()} ${u}`;
}

/** C307 — a pack as people read it: its own name and its size. `variant_label` of older orders may be just the size ("5 kg"). */
export function packUnit(p: { unit: string; unit_value: string | number; label?: string | null }): string {
  const size = unitLabel(p.unit, p.unit_value);
  return packText(p.label === `${Number(p.unit_value)} ${p.unit}` ? null : p.label, size);
}

/** The pack a shop's offer is for; null = the base pack, when that has no name of its own. */
export function offerPack(r: Record<string, unknown>): string | null {
  if (r.variant_id) return packUnit({ unit: String(r.unit), unit_value: r.unit_value as string, label: (r.label_hi || r.label_en) as string | null });
  return ((r.pack_label_hi || r.pack_label_en) as string | null) ?? null;
}

/**
 * Seed placeholders (/uploads/products/seed/…) are not real photos. The web draws a designed label
 * tile instead of shipping those bytes, so they are reported as "no image".
 */
export function isSeedPlaceholder(url: string | null | undefined): boolean {
  return !!url && url.includes('/products/seed/');
}

export function toCard(r: CardRow): ProductCard {
  const nameHi = (r.name_hi as string | null) ?? null;
  const rawUrl = (r.img as string | null) ?? null;
  const url = isSeedPlaceholder(rawUrl) ? null : rawUrl;
  const urlSm = url ? ((r.img_sm as string | null) ?? url) : null;
  const image: ProductImage | null = url ? { url, urlSm: urlSm ?? url, width: 600, height: 600, alt: nameHi ?? String(r.name) } : null;
  const isProduct = r.item_type === 'PRODUCT';
  // One flag decides both: a supplier the owner hides must not leak through its mediator note.
  // The supplier is where Fatanpur Bazaar's own stock comes from; when another shop's offer is shown, its name stands alone.
  const other = r.seller_ref ? !(r.seller_ref as NonNullable<ProductCard['seller']>).isDefault : false;
  const showSupplier = Number(r.show_on_product) === 1 && !other;
  return {
    id: Number(r.id),
    name: String(r.name),
    nameHi,
    slug: String(r.slug),
    itemType: r.item_type as 'PRODUCT' | 'SERVICE',
    unit: unitLabel(String(r.unit), r.unit_value as string),
    unitValue: String(r.unit_value),
    price: String(r.price),
    mrp: String(r.mrp),
    discountPercent: discountPercent(String(r.mrp), String(r.price)),
    inStock: Number(r.is_available) === 1 && (!isProduct || Number(r.stock_qty) > 0),
    prescriptionRequired: Number(r.prescription_required) === 1,
    image,
    supplierName: showSupplier ? ((r.supplier_name as string | null) ?? null) : null,
    supplierNote: showSupplier ? ((r.supplier_note as string | null) ?? null) : null,
    rating: { avg: String(r.rating_avg ?? '0.00'), count: Number(r.rating_count ?? 0) },
    icon: (r.cat_icon as string | null) ?? null,
    family: (r.root_slug as string | null) ?? null,
    hours: cardHours(r),
    // P3a (A34) — set by OffersService.decorateCards; absent = only the default seller.
    offerId: (r.offer_id as number | undefined) ?? null,
    seller: (r.seller_ref as ProductCard['seller']) ?? null,
    otherSellers: Number(r.other_sellers ?? 0),
    variantCount: Number(r.variant_count ?? 0),
    variantId: (r.variant_id as number | undefined) ?? null,
    buyEnabled: Number(r.buy_enabled ?? 1) === 1,
  };
}

const hhmm = (v: unknown): string | null => (v ? String(v).slice(0, 5) : null);
/** A53 — the first level that has BOTH times (a half pair never mixes with another level). */
function cardHours(r: CardRow): ProductCard['hours'] {
  const p = { start: hhmm(r.open_time), end: hhmm(r.close_time), days: r.days_mask };
  const c = { start: hhmm(r.c_open_time), end: hhmm(r.c_close_time), days: r.c_days_mask };
  const l = p.start && p.end ? p : c.start && c.end ? c : null;
  return l ? { start: l.start as string, end: l.end as string, daysMask: l.days === null || l.days === undefined ? null : Number(l.days) } : null;
}

/**
 * Cut a page title to `max` without leaving wreckage behind.
 *
 * A plain slice(0, 60) on "डॉक्टर से मिलने का समय (क्लिनिक) (Doctor Appointment (Clinic))" left
 * "…(Doctor Appointment (Clinic" in Google's results — half a word and two open brackets. So:
 * drop the bracketed English alias first, then cut on a word boundary, then close or drop any
 * bracket still hanging open.
 */
export function trimTitle(raw: string, max = 48): string {
  let s = raw.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
  if (s.length <= max) return s;
  const withoutAlias = s.replace(/\s*\([^()]*\)\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (withoutAlias.length <= max && withoutAlias.length > 0) return withoutAlias;
  s = (withoutAlias || s).slice(0, max);
  const lastSpace = s.lastIndexOf(' ');
  if (lastSpace > max * 0.6) s = s.slice(0, lastSpace);
  const opens = (s.match(/\(/g) ?? []).length;
  const closes = (s.match(/\)/g) ?? []).length;
  if (opens > closes) s = s.slice(0, s.lastIndexOf('('));
  return s.replace(/[\s—–\-,:;.]+$/, '').trim();
}
