import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { pickBestOffer, type BestSellerWeights, type OfferCandidate, type OfferView, type SellerRef } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { SettingsService } from '../settings/settings.service';
import { toPaise } from '../../common/utils/money';
import type { CardRow } from './product-mapper';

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
  seller_id: number;
  price: string;
  stock_qty: number;
  cod_enabled: number;
  buy_enabled: number;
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
      .select('o.id', 'o.product_id', 'o.seller_id', 'o.price', 'o.stock_qty', 'o.cod_enabled', 'o.buy_enabled', ...SELLER_COLS.map((c) => `s.${c} as s_${c}`));
    if (lock) q.forUpdate();
    for (const r of (await q) as Record<string, unknown>[]) {
      const seller = Object.fromEntries(SELLER_COLS.map((c) => [c, r[`s_${c}`]])) as unknown as SellerRow;
      const o: OtherOffer = { id: Number(r.id), product_id: Number(r.product_id), seller_id: Number(r.seller_id), price: String(r.price), stock_qty: Number(r.stock_qty), cod_enabled: Number(r.cod_enabled), buy_enabled: Number(r.buy_enabled), seller };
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
    const others = await this.otherOffers(ids);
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

  /** Product page (A34): every seller, best first, for the "दूसरे विक्रेता (n)" sheet. */
  async offersForProduct(p: { id: number; price: string; stock_qty: number; is_available: number; item_type: string; cod_enabled?: number | null; pinned_seller_id?: number | null }): Promise<OfferView[]> {
    const def = await this.defaultSeller();
    const others = p.item_type === 'SERVICE' ? [] : ((await this.otherOffers([p.id])).get(p.id) ?? []);
    const best = pickBestOffer(this.candidates(def, p, others), await this.weights(), p.pinned_seller_id ?? null);
    const views: OfferView[] = [];
    if (def.status === 'ACTIVE') {
      views.push({
        offerId: null,
        seller: sellerRef(def),
        price: String(p.price),
        inStock: Number(p.is_available) === 1 && (p.item_type === 'SERVICE' || Number(p.stock_qty) > 0),
        stockQty: Math.max(0, Number(p.stock_qty)),
        codEnabled: Number(def.cod_enabled) === 1 && p.cod_enabled !== 0,
        rating: { avg: String(def.rating_avg), count: Number(def.rating_count) },
        isBest: best !== null && best.offerId === null,
      });
    }
    for (const o of others) {
      views.push({
        offerId: o.id,
        seller: sellerRef(o.seller),
        price: o.price,
        inStock: Number(p.is_available) === 1 && Number(o.buy_enabled) === 1 && o.stock_qty > 0,
        stockQty: o.stock_qty,
        codEnabled: Number(o.cod_enabled) === 1 && Number(o.seller.cod_enabled) === 1,
        rating: { avg: String(o.seller.rating_avg), count: Number(o.seller.rating_count) },
        isBest: best?.offerId === o.id,
      });
    }
    return views.sort((a, b) => Number(b.isBest) - Number(a.isBest));
  }

  /**
   * Cart / quote / order (A11–A14): the seller the customer chose for each product.
   * `choice` maps productId → offerId (null/absent = default seller). An offer that is no longer
   * approved, whose seller is paused, or that belongs to another product resolves to `undefined`,
   * which callers report as "this shop no longer sells it".
   */
  async resolve(
    products: Map<number, { price: unknown; stock_qty: unknown; item_type?: unknown; cod_enabled?: unknown }>,
    choice: Map<number, number | null>,
    conn?: Knex | Knex.Transaction,
    lock = false,
  ): Promise<Map<number, ResolvedOffer | undefined>> {
    const out = new Map<number, ResolvedOffer | undefined>();
    const wanted = [...choice.entries()].filter(([, o]) => o !== null && o !== undefined).map(([pid]) => pid);
    const others = wanted.length ? await this.otherOffers(wanted, conn, lock) : new Map<number, OtherOffer[]>();
    const def = await this.defaultSeller(conn);
    for (const [pid, p] of products) {
      const offerId = choice.get(pid) ?? null;
      if (offerId === null) {
        out.set(pid, def.status === 'ACTIVE' ? {
          offerId: null, sellerId: Number(def.id), sellerName: def.name_hi ?? def.name, sellerRef: sellerRef(def),
          price: String(p.price), stock: Number(p.stock_qty), cod: Number(def.cod_enabled) === 1,
        } : undefined);
        continue;
      }
      const o = (others.get(pid) ?? []).find((x) => x.id === offerId);
      out.set(pid, o && Number(o.buy_enabled) === 1 ? {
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
