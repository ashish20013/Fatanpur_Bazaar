import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { pickBestOffer, type BestSellerWeights, type OfferCandidate, type OfferView, type SellerRef, type VariantView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { SettingsService } from '../settings/settings.service';
import { toPaise } from '../../common/utils/money';
import { unitLabel, type CardRow } from './product-mapper';

export interface SellerRow {
  id: number;
  name: string;
  name_hi: string | null;
  slug: string;
  is_default: number;
  status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
  cod_enabled: number;
  rating_avg: string;
  rating_count: number;
  avg_pack_min: number | null;
}

/** An approved offer of a NON-default seller whose seller is ACTIVE (C79). */
export interface OtherOffer {
  id: number;
  product_id: number;
  /** P3b — the pack this offer is for (null = the product's base pack). */
  variant_id: number | null;
  seller_id: number;
  price: string;
  stock_qty: number;
  cod_enabled: number;
  buy_enabled: number;
  video_url: string | null;
  seller: SellerRow;
}

/** What a cart/quote/order line buys: the chosen seller's price, stock and COD for one product. */
export interface ResolvedOffer {
  offerId: number | null;
  sellerId: number;
  sellerName: string;
  sellerRef: SellerRef;
  price: string;
  stock: number;
  /** offer AND seller COD (the product/category/area levels are checked by PaymentRules). */
  cod: boolean;
}

const SELLER_COLS = ['id', 'name', 'name_hi', 'slug', 'is_default', 'status', 'cod_enabled', 'rating_avg', 'rating_count', 'avg_pack_min'];

export const sellerRef = (s: SellerRow): SellerRef => ({ id: Number(s.id), name: s.name, nameHi: s.name_hi, slug: s.slug, isDefault: Number(s.is_default) === 1 });

/**
 * P3a — seller offers (A33) and the automatic best seller (A34).
 *
 * C79: the default seller's offer is the product row itself (price, stock_qty, cod_enabled), so a
 * shop with no other sellers behaves exactly as before and nothing in `products` was copied.
 * Every lookup here is one IN query for a whole page of products — never one per product.
 */
@Injectable()
export class OffersService {
  private def: { at: number; row: SellerRow } | null = null;

  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
  ) {}

  /** The default seller — cached 60 s (it changes only by migration or a rename). */
  async defaultSeller(conn?: Knex | Knex.Transaction): Promise<SellerRow> {
    if (this.def && Date.now() - this.def.at < 60_000) return this.def.row;
    const row = (await (conn ?? this.db)('sellers').where({ is_default: 1 }).orderBy('id').first(SELLER_COLS)) as SellerRow | undefined;
    // Migration 026 always inserts it; a missing row means the DB is older than the code.
    const safe: SellerRow = row ?? { id: 0, name: 'Fatanpur Bazaar', name_hi: 'फतनपुर बाज़ार', slug: 'fatanpur-bazaar', is_default: 1, status: 'ACTIVE', cod_enabled: 1, rating_avg: '0.00', rating_count: 0, avg_pack_min: null };
    this.def = { at: Date.now(), row: safe };
    return safe;
  }

  /** Forget the cached default seller (after an admin edits it). */
  invalidate(): void {
    this.def = null;
  }

  async weights(): Promise<BestSellerWeights> {
    const [stock, speed, price, rating] = await Promise.all([
      this.settings.num('best_seller_w_stock', 0.2),
      this.settings.num('best_seller_w_speed', 0.25),
      this.settings.num('best_seller_w_price', 0.35),
      this.settings.num('best_seller_w_rating', 0.2),
    ]);
    return { stock, speed, price, rating };
  }

  /** Approved offers of active non-default sellers, grouped by product. Stock 0 is included (counts as a seller). */
  async otherOffers(productIds: number[], conn?: Knex | Knex.Transaction, lock = false): Promise<Map<number, OtherOffer[]>> {
    const out = new Map<number, OtherOffer[]>();
    if (!productIds.length) return out;
    const q = (conn ?? this.db)('seller_offers as o')
      .join('sellers as s', 's.id', 'o.seller_id')
      .whereIn('o.product_id', productIds)
      .where('o.status', 'APPROVED')
      .where('s.status', 'ACTIVE')
      .where('s.is_default', 0)
      .orderBy('o.product_id')
      .orderBy('o.id')
      .select('o.id', 'o.product_id', 'o.variant_id', 'o.seller_id', 'o.price', 'o.stock_qty', 'o.cod_enabled', 'o.buy_enabled', 'o.video_url', ...SELLER_COLS.map((c) => `s.${c} as s_${c}`));
    if (lock) q.forUpdate();
    for (const r of (await q) as Record<string, unknown>[]) {
      const seller = Object.fromEntries(SELLER_COLS.map((c) => [c, r[`s_${c}`]])) as unknown as SellerRow;
      const o: OtherOffer = { id: Number(r.id), product_id: Number(r.product_id), variant_id: r.variant_id === null || r.variant_id === undefined ? null : Number(r.variant_id), seller_id: Number(r.seller_id), price: String(r.price), stock_qty: Number(r.stock_qty), cod_enabled: Number(r.cod_enabled), buy_enabled: Number(r.buy_enabled), video_url: (r.video_url as string | null) ?? null, seller };
      const list = out.get(o.product_id) ?? [];
      list.push(o);
      out.set(o.product_id, list);
    }
    return out;
  }

  private candidates(
    def: SellerRow,
    product: { price: unknown; stock_qty: unknown; is_available?: unknown; item_type?: unknown },
    others: OtherOffer[],
  ): OfferCandidate[] {
    const service = product.item_type === 'SERVICE';
    // A service has no stock; treat it as always available from the default seller.
    const defStock = service ? 1 : Math.max(0, Number(product.stock_qty));
    const list: OfferCandidate[] = def.status === 'ACTIVE'
      ? [{ offerId: null, sellerId: Number(def.id), pricePaise: toPaise(String(product.price)), stock: defStock, rating: Number(def.rating_avg), packMin: def.avg_pack_min }]
      : [];
    for (const o of others) {
      if (Number(o.buy_enabled) !== 1) continue;
      list.push({ offerId: o.id, sellerId: o.seller_id, pricePaise: toPaise(o.price), stock: o.stock_qty, rating: Number(o.seller.rating_avg), packMin: o.seller.avg_pack_min });
    }
    return list;
  }

  /**
   * Listing cards (A34): swap in the best offer's price/stock when another seller wins, and count
   * the other sellers. Rows without other sellers are left exactly as they were.
   */
  async decorateCards(rows: CardRow[]): Promise<void> {
    if (!rows.length) return;
    const ids = rows.filter((r) => r.item_type !== 'SERVICE').map((r) => Number(r.id));
    if (!ids.length) return;
    // P3b — how many OTHER packs each product has (the card then offers "{n} विकल्प").
    const counts = (await this.db('product_variants').whereIn('product_id', ids).where('is_active', 1).groupBy('product_id').select('product_id').count({ n: '*' })) as { product_id: number; n: number }[];
    const byProduct = new Map(counts.map((c) => [Number(c.product_id), Number(c.n)]));
    for (const r of rows) r.variant_count = byProduct.get(Number(r.id)) ?? 0;
    const all = await this.otherOffers(ids);
    await this.bestBase(rows, all);
    await this.cheapestPack(rows.filter((r) => Number(r.variant_count) > 0 && Number(r.buy_enabled ?? 1) === 1), all);
  }

  private async bestBase(rows: CardRow[], all: Map<number, OtherOffer[]>): Promise<void> {
    const others = new Map([...all].map(([pid, list]) => [pid, list.filter((o) => o.variant_id === null)]).filter(([, list]) => (list as OtherOffer[]).length) as [number, OtherOffer[]][]);
    if (!others.size) return;
    const [def, w] = await Promise.all([this.defaultSeller(), this.weights()]);
    for (const r of rows) {
      const list = others.get(Number(r.id));
      if (!list?.length) continue;
      r.other_sellers = list.length;
      const best = pickBestOffer(this.candidates(def, r as { price: unknown; stock_qty: unknown; item_type?: unknown }, list), w, (r.pinned_seller_id as number | null) ?? null);
      if (!best || best.offerId === null) continue;
      const o = list.find((x) => x.id === best.offerId) as OtherOffer;
      r.price = o.price;
      r.stock_qty = o.stock_qty;
      r.offer_id = o.id;
      r.seller_ref = sellerRef(o.seller);
    }
  }

  /**
   * C184 (owner 26 Dec) — a product with several packs has the same "खरीदें" as every other: the card shows, and the
   * button adds, the cheapest pack in stock. Another pack is chosen on the product's page.
   */
  private async cheapestPack(rows: CardRow[], all: Map<number, OtherOffer[]>): Promise<void> {
    if (!rows.length) return;
    const packs = (await this.db('product_variants').whereIn('product_id', rows.map((r) => Number(r.id))).where('is_active', 1).orderBy('sort_order').orderBy('id')
      .select('id', 'product_id', 'unit', 'unit_value', 'price', 'stock_qty')) as { id: number; product_id: number; unit: string; unit_value: string; price: string; stock_qty: number }[];
    const [def, w] = await Promise.all([this.defaultSeller(), this.weights()]);
    for (const r of rows) {
      let low = Number(r.stock_qty) > 0 ? toPaise(String(r.price)) : Infinity;
      for (const v of packs.filter((x) => Number(x.product_id) === Number(r.id))) {
        const others = (all.get(Number(r.id)) ?? []).filter((o) => o.variant_id === Number(v.id));
        const best = pickBestOffer(this.candidates(def, { price: v.price, stock_qty: v.stock_qty }, others), w, (r.pinned_seller_id as number | null) ?? null);
        if (!best || best.pricePaise >= low) continue;
        const o = best.offerId === null ? undefined : others.find((x) => x.id === best.offerId);
        low = best.pricePaise;
        Object.assign(r, { variant_id: Number(v.id), unit: v.unit, unit_value: v.unit_value, price: o ? o.price : v.price, stock_qty: o ? o.stock_qty : v.stock_qty, offer_id: o ? o.id : null, seller_ref: o ? sellerRef(o.seller) : null });
      }
    }
  }

  /**
   * P3d — on a shop's page every card is that shop's offer, not the best one: the customer chose the shop.
   * `own` = the product rows' own price/stock/unit (the default shop, base pack) captured before decorateCards.
   */
  async pinShop(rows: CardRow[], shop: { id: number; isDefault: boolean }, own: { price: unknown; stock_qty: unknown; unit: unknown; unit_value: unknown }[]): Promise<void> {
    if (!rows.length) return;
    rows.forEach((r, i) => Object.assign(r, { variant_id: null, unit: own[i].unit, unit_value: own[i].unit_value }));
    if (shop.isDefault) {
      const def = sellerRef(await this.defaultSeller());
      rows.forEach((r, i) => {
        r.price = own[i].price;
        r.stock_qty = own[i].stock_qty;
        r.offer_id = null;
        r.seller_ref = def;
      });
      return;
    }
    const all = await this.otherOffers(rows.map((r) => Number(r.id)));
    for (const r of rows) {
      const o = (all.get(Number(r.id)) ?? []).find((x) => x.seller_id === shop.id && x.variant_id === null);
      if (!o) continue;
      r.price = o.price;
      r.stock_qty = o.stock_qty;
      r.offer_id = o.id;
      r.seller_ref = sellerRef(o.seller);
    }
  }

  /**
   * Product page (A34 + A36): every pack (base first) with its best seller, and every seller of every
   * pack for the "दूसरे विक्रेता (n)" sheet (the page filters it to the chosen pack). One query each.
   */
  async packsForProduct(
    p: { id: number; price: string; stock_qty: number; is_available: number; item_type: string; unit: string; unit_value: string; cod_enabled?: number | null; pinned_seller_id?: number | null },
  ): Promise<{ packs: VariantView[]; offers: OfferView[]; video: { youtubeId: string; sellerName: string } | null }> {
    const def = await this.defaultSeller();
    const service = p.item_type === 'SERVICE';
    const variants = service
      ? []
      : ((await this.db('product_variants').where({ product_id: p.id, is_active: 1 }).orderBy('sort_order').orderBy('unit_value').orderBy('id')
          .select('id', 'label_hi', 'label_en', 'unit', 'unit_value', 'price', 'stock_qty')) as { id: number; label_hi: string | null; label_en: string | null; unit: string; unit_value: string; price: string; stock_qty: number }[]);
    const all = service ? [] : ((await this.otherOffers([p.id])).get(p.id) ?? []);
    const w = await this.weights();
    const groups = [
      { variantId: null as number | null, labelHi: null as string | null, labelEn: null as string | null, unit: p.unit, unitValue: String(p.unit_value), price: String(p.price), stock: Number(p.stock_qty) },
      ...variants.map((v) => ({ variantId: Number(v.id), labelHi: v.label_hi, labelEn: v.label_en, unit: v.unit, unitValue: String(v.unit_value), price: String(v.price), stock: Number(v.stock_qty) })),
    ];
    const packs: VariantView[] = [];
    const offers: OfferView[] = [];
    const available = Number(p.is_available) === 1;
    for (const g of groups) {
      const others = all.filter((o) => (o.variant_id ?? null) === g.variantId);
      const best = pickBestOffer(this.candidates(def, { price: g.price, stock_qty: g.stock, item_type: p.item_type }, others), w, p.pinned_seller_id ?? null);
      const bestOther = best && best.offerId !== null ? others.find((o) => o.id === best.offerId) : undefined;
      packs.push({
        variantId: g.variantId,
        labelHi: g.labelHi,
        labelEn: g.labelEn,
        unit: g.unit,
        unitValue: g.unitValue,
        displayUnit: unitLabel(g.unit, g.unitValue),
        price: bestOther ? bestOther.price : g.price,
        inStock: available && (service || best !== null),
        stockQty: bestOther ? bestOther.stock_qty : Math.max(0, g.stock),
        offerId: bestOther ? bestOther.id : null,
        seller: bestOther ? sellerRef(bestOther.seller) : null,
      });
      if (def.status === 'ACTIVE') {
        offers.push({
          offerId: null,
          variantId: g.variantId,
          seller: sellerRef(def),
          price: g.price,
          inStock: available && (service || g.stock > 0),
          stockQty: Math.max(0, g.stock),
          codEnabled: Number(def.cod_enabled) === 1 && p.cod_enabled !== 0,
          rating: { avg: String(def.rating_avg), count: Number(def.rating_count) },
          isBest: best !== null && best.offerId === null,
        });
      }
      for (const o of others) {
        offers.push({
          offerId: o.id,
          variantId: g.variantId,
          seller: sellerRef(o.seller),
          price: o.price,
          inStock: available && Number(o.buy_enabled) === 1 && o.stock_qty > 0,
          stockQty: o.stock_qty,
          codEnabled: Number(o.cod_enabled) === 1 && Number(o.seller.cod_enabled) === 1,
          rating: { avg: String(o.seller.rating_avg), count: Number(o.seller.rating_count) },
          isBest: best?.offerId === o.id,
        });
      }
    }
    // P3c — the video of the shop that sells the base pack best, else of any approved shop (A35).
    let video: { youtubeId: string; sellerName: string } | null = null;
    if (await this.settings.bool('seller_video_enabled', true)) {
      const baseBest = packs[0]?.offerId ? all.find((o) => o.id === packs[0].offerId) : undefined;
      const withVideo = [baseBest, ...all].find((o) => o && youtubeId(o.video_url));
      if (withVideo) video = { youtubeId: youtubeId(withVideo.video_url) as string, sellerName: withVideo.seller.name_hi ?? withVideo.seller.name };
    }
    return { packs, offers: offers.sort((a, b) => Number(b.isBest) - Number(a.isBest)), video };
  }

  /**
   * Cart / quote / order (A11–A14): the seller the customer chose for each line (product + pack).
   * offerId null = the default seller (the product row or the pack's own price/stock). An offer that
   * is no longer approved, whose seller is paused, or that is for another product/pack resolves to
   * `undefined`, which callers report as "this shop no longer sells it".
   */
  async resolveLines(
    lines: { key: string; productId: number; variantId: number | null; offerId: number | null; price: string; stock_qty: number }[],
    conn?: Knex | Knex.Transaction,
  ): Promise<Map<string, ResolvedOffer | undefined>> {
    const out = new Map<string, ResolvedOffer | undefined>();
    const wanted = [...new Set(lines.filter((l) => l.offerId).map((l) => l.productId))];
    const others = wanted.length ? await this.otherOffers(wanted, conn) : new Map<number, OtherOffer[]>();
    const def = await this.defaultSeller(conn);
    for (const l of lines) {
      if (!l.offerId) {
        out.set(l.key, def.status === 'ACTIVE' ? {
          offerId: null, sellerId: Number(def.id), sellerName: def.name_hi ?? def.name, sellerRef: sellerRef(def),
          price: String(l.price), stock: Number(l.stock_qty), cod: Number(def.cod_enabled) === 1,
        } : undefined);
        continue;
      }
      const o = (others.get(l.productId) ?? []).find((x) => x.id === l.offerId && (x.variant_id ?? null) === (l.variantId ?? null));
      out.set(l.key, o && Number(o.buy_enabled) === 1 ? {
        offerId: o.id, sellerId: o.seller_id, sellerName: o.seller.name_hi ?? o.seller.name, sellerRef: sellerRef(o.seller),
        price: o.price, stock: o.stock_qty, cod: Number(o.cod_enabled) === 1 && Number(o.seller.cod_enabled) === 1,
      } : undefined);
    }
    return out;
  }

  /** SQL for "someone has it in stock": the product row, or an approved active non-default offer. */
  inStockSql(alias = 'p'): Knex.Raw {
    return this.db.raw(
      `(${alias}.item_type = 'SERVICE' OR ${alias}.stock_qty > 0 OR EXISTS (SELECT 1 FROM seller_offers so JOIN sellers ss ON ss.id = so.seller_id
        WHERE so.product_id = ${alias}.id AND so.status = 'APPROVED' AND so.buy_enabled = 1 AND so.stock_qty > 0 AND ss.status = 'ACTIVE' AND ss.is_default = 0))`,
    );
  }
}

/** The 11-character id of a YouTube link (watch?v=, youtu.be/, shorts/), or null. Never the URL itself. */
export function youtubeId(url: string | null | undefined): string | null {
  const m = /(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(url ?? '');
  return m ? m[1] : null;
}
