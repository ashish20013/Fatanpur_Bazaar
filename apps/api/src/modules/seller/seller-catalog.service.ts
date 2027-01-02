import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { deskShop } from '../../common/shop-kind';
import { KNEX } from '../../database/knex.provider';
import { AppError, notFound } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { SellersAdminService } from '../catalog/sellers-admin.service';
import { NotificationService } from '../notifications/notification.service';
import { offerPack, packUnit } from '../catalog/product-mapper';
import type { ListingCategory } from '@fb/shared-types';
import { writesPhone } from '../../common/utils/phone';
import { AdminCatalogService } from '../catalog/admin-catalog.service';
import { ComplianceService } from '../catalog/compliance.service';

export type SellerOfferBody = { productId: number; variantId?: number | null; price: string; stockQty: number; codEnabled?: boolean; buyEnabled?: boolean };
export type SellerOfferPatch = { price?: string; stockQty?: number; codEnabled?: boolean; buyEnabled?: boolean };
export type NewItemBody = { categoryId: number; name: string; nameHi?: string | null; description?: string | null; brand?: string | null; unit: string; unitValue: number; price: string; stockQty: number; codEnabled?: boolean };
export type ProductRequestBody = { name: string; pack: string; price: string; stockQty: number; categoryId?: number | null; note?: string | null };

const MAX_WAITING = 50;
const like = (q: string): string => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * v2 P9b (C153, A35) — a shop lists its own goods from its panel: an offer on a product that is already in the
 * catalog (price, stock, COD) or a request for one that is not. Nothing reaches a customer before the admin
 * approves; a price change on a live offer sends it back for approval (SellersAdminService.updateOffer).
 * The shop always comes from the login — a body never names a seller.
 */
@Injectable()
export class SellerCatalogService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly sellersAdmin: SellersAdminService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly products: AdminCatalogService,
    private readonly compliance: ComplianceService,
  ) {}

  private async shop(u: AuthUser): Promise<{ id: number; name: string }> {
    const s = await deskShop(this.db, u.id);
    if (!s) throw notFound();
    return s;
  }

  /** Catalog search for "सामान लिस्ट करें": goods only (services take no offers), with this shop's own offer state. */
  async search(u: AuthUser, q: string, categoryId?: number): Promise<unknown[]> {
    const me = await this.shop(u);
    const term = q.trim();
    if (term.length < 2 && !categoryId) return [];
    const base = this.db('products as p').leftJoin('categories as c', 'c.id', 'p.category_id').where('p.item_type', 'PRODUCT').whereNot('c.vertical', 'PHARMACY')
      // another shop's new item is nobody's business before it is accepted
      .where((w) => w.whereNull('p.listed_by_seller_id').orWhereNotNull('p.listed_at'));
    if (term.length >= 2) base.where((w) => w.where('p.name', 'like', like(term)).orWhere('p.name_hi', 'like', like(term)).orWhere('p.search_text', 'like', like(term)));
    if (categoryId) base.where((w) => w.where('p.category_id', categoryId).orWhere('c.parent_id', categoryId));
    const rows = (await base.orderBy('p.sold_count', 'desc').limit(24).select('p.id', 'p.name', 'p.name_hi', 'p.slug', 'p.unit', 'p.unit_value', 'p.pack_label_hi', 'p.pack_label_en', 'p.price', 'c.name_hi as category_hi', this.db.raw('(SELECT url_sm FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image'))) as {
      id: number;
      name: string;
      name_hi: string | null;
      slug: string;
      unit: string | null;
      unit_value: string | null;
      pack_label_hi: string | null;
      pack_label_en: string | null;
      price: string;
      category_hi: string | null;
      image: string | null;
    }[];
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [packs, mine] = await Promise.all([
      this.db('product_variants').whereIn('product_id', ids).where({ is_active: 1 }).orderBy([{ column: 'product_id' }, { column: 'sort_order' }]).select('id', 'product_id', 'label_hi', 'label_en', 'unit', 'unit_value'),
      this.db('seller_offers').whereIn('product_id', ids).where({ seller_id: me.id }).select('id', 'product_id', 'variant_id', 'status'),
    ]);
    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      nameHi: r.name_hi,
      slug: r.slug,
      pack: r.unit ? packUnit({ unit: r.unit, unit_value: r.unit_value ?? 1, label: r.pack_label_hi || r.pack_label_en }) : null,
      categoryHi: r.category_hi,
      image: r.image,
      packs: (packs as { id: number; product_id: number; label_hi: string | null; label_en: string | null; unit: string | null; unit_value: string | null }[])
        .filter((v) => v.product_id === r.id)
        .map((v) => ({ id: Number(v.id), label: packUnit({ unit: v.unit ?? '', unit_value: v.unit_value ?? 1, label: v.label_hi || v.label_en }) })),
      mine: (mine as { id: number; product_id: number; variant_id: number | null; status: string }[])
        .filter((o) => o.product_id === r.id)
        .map((o) => ({ offerId: Number(o.id), variantId: o.variant_id === null ? null : Number(o.variant_id), status: o.status })),
    }));
  }

  // ── C311 — "नया सामान": the shop's own item, in one of our live categories ──

  /** Goods categories customers can open right now. Services, feature pages and medicines (they need a drug licence) are not among them. */
  async categories(): Promise<ListingCategory[]> {
    const verticals = (await this.compliance.sqlVerticals()).filter((v) => v !== 'PHARMACY' && v !== 'SERVICE');
    const rows = (await this.db('categories as c')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .where({ 'c.is_active': 1, 'c.item_type': 'PRODUCT' })
      .whereNull('c.feature_key')
      .where((w) => w.whereNull('pc.id').orWhere('pc.is_active', 1))
      .whereIn('c.vertical', verticals)
      .orderByRaw('COALESCE(pc.sort_order, c.sort_order), COALESCE(pc.id, c.id), c.parent_id IS NOT NULL, c.sort_order, c.id')
      .select('c.id', 'c.name', 'c.name_hi', 'c.parent_id')) as { id: number; name: string; name_hi: string | null; parent_id: number | null }[];
    return rows.map((r) => ({ id: Number(r.id), name: r.name, nameHi: r.name_hi, parentId: r.parent_id === null ? null : Number(r.parent_id) }));
  }

  /** The category he registered from stands first in the form. */
  async defaultCategory(u: AuthUser): Promise<number | null> {
    const me = await this.shop(u);
    const r = (await this.db('partner_applications').where({ seller_id: me.id }).whereNotNull('category_id').orderBy('id', 'desc').first('category_id')) as { category_id: number } | undefined;
    return r ? Number(r.category_id) : null;
  }

  private async checkItem(b: NewItemBody): Promise<void> {
    if (!(await this.categories()).some((c) => c.id === b.categoryId)) throw new AppError('BUSINESS_RULE', { reason: 'श्रेणी सूची में से चुनें — सामान उसी श्रेणी में दिखेगा', reasonEn: 'Pick a category from the list — the item will be shown there' }, { field: 'categoryId' });
    if (writesPhone(`${b.name} ${b.nameHi ?? ''} ${b.description ?? ''}`)) throw new AppError('BUSINESS_RULE', { reason: 'नाम या जानकारी में मोबाइल नंबर न लिखें', reasonEn: 'Do not write a phone number in the name or details' }, { field: 'description' });
  }
  private input(b: NewItemBody): Parameters<AdminCatalogService['create']>[0] {
    return { categoryId: b.categoryId, itemType: 'PRODUCT', name: b.name, nameHi: b.nameHi || null, description: b.description || null, brand: b.brand || null, unit: b.unit, unitValue: b.unitValue, price: b.price, stockQty: 0, isAvailable: false };
  }

  /** Nothing of it is seen by customers before the admin accepts it. Photo and video follow under the offer's id. */
  async addItem(u: AuthUser, b: NewItemBody, ip: string): Promise<{ productId: number; offerId: number }> {
    const me = await this.shop(u);
    await this.checkItem(b);
    const mine = this.db('products as p').join('seller_offers as o', 'o.product_id', 'p.id').where({ 'p.listed_by_seller_id': me.id, 'o.seller_id': me.id }).whereNot('o.status', 'REMOVED');
    const [{ n }] = (await mine.clone().whereNull('p.listed_at').count({ n: '*' })) as { n: number }[];
    if (Number(n) >= MAX_WAITING) throw new AppError('BUSINESS_RULE', { reason: `पहले के ${MAX_WAITING} सामान अभी देखे जा रहे हैं — थोड़ा रुकें`, reasonEn: `${MAX_WAITING} items are still being reviewed — please wait` });
    if (await mine.clone().where({ 'p.name': b.name, 'p.unit': b.unit, 'p.unit_value': b.unitValue }).first('p.id')) throw new AppError('BUSINESS_RULE', { reason: 'यह सामान आपकी सूची में पहले से है — उसी को बदलें', reasonEn: 'This item is already in your list — edit that one' }, { field: 'name' });
    const { id } = await this.products.create(this.input(b), u, ip);
    await this.db('products').where({ id }).update({ listed_by_seller_id: me.id });
    const offer = (await this.sellersAdmin.addOffer(id, { sellerId: me.id, variantId: null, price: b.price, stockQty: b.stockQty, codEnabled: b.codEnabled }, u, ip)) as { id: number };
    await this.notify
      .sendToPermission('products.manage', { type: 'offer.pending', title: 'दुकान का नया सामान जाँचें', body: `${me.name}: ${b.nameHi || b.name} — ₹${b.price}`, linkUrl: '/admin/sellers?tab=offers', channels: ['IN_APP', 'PUSH'], dedupeKey: `offer-item:${id}` })
      .catch(() => undefined);
    return { productId: id, offerId: Number(offer.id) };
  }

  /** Until it has been accepted once he may put everything right; afterwards the words are ours and he changes price, stock, photo and video. */
  async updateItem(u: AuthUser, productId: number, b: NewItemBody, ip: string): Promise<{ productId: number; offerId: number }> {
    const me = await this.shop(u);
    const p = await this.db('products').where({ id: productId, listed_by_seller_id: me.id }).whereNull('listed_at').first('id');
    const o = (await this.db('seller_offers').where({ product_id: productId, seller_id: me.id }).whereNot('status', 'REMOVED').first('id')) as { id: number } | undefined;
    if (!p || !o) throw notFound();
    await this.checkItem(b);
    await this.products.update(productId, this.input(b), u, ip, true);
    await this.db('seller_offers').where({ id: o.id }).update({ price: b.price, stock_qty: b.stockQty, cod_enabled: b.codEnabled === false ? 0 : 1, status: 'PENDING', reason: null });
    return { productId, offerId: Number(o.id) };
  }

  /** He stops selling it. An item that was never accepted goes altogether. */
  async removeOffer(u: AuthUser, id: number, ip: string): Promise<{ ok: true }> {
    const me = await this.shop(u);
    const o = (await this.db('seller_offers as o').join('products as p', 'p.id', 'o.product_id').where({ 'o.id': id, 'o.seller_id': me.id }).whereNot('o.status', 'REMOVED').first('o.product_id', 'p.listed_by_seller_id', 'p.listed_at')) as { product_id: number; listed_by_seller_id: number | null; listed_at: string | null } | undefined;
    if (!o) throw notFound();
    if (Number(o.listed_by_seller_id) === me.id && !o.listed_at) await this.products.remove(Number(o.product_id), u, ip);
    else await this.sellersAdmin.review(id, 'remove', 'दुकान ने खुद हटाया', u, ip);
    return { ok: true };
  }

  async offers(u: AuthUser): Promise<unknown[]> {
    const me = await this.shop(u);
    const rows = (await this.db('seller_offers as o')
      .join('products as p', 'p.id', 'o.product_id')
      .leftJoin('product_variants as v', 'v.id', 'o.variant_id')
      .leftJoin('categories as c', 'c.id', 'p.category_id')
      .where('o.seller_id', me.id)
      .orderBy('o.updated_at', 'desc')
      .limit(200)
      .select('o.id', 'o.product_id', 'o.variant_id', 'o.price', 'o.stock_qty', 'o.cod_enabled', 'o.buy_enabled', 'o.status', 'o.reason', 'o.updated_at', 'p.name', 'p.name_hi', 'p.slug', 'p.pack_label_hi', 'p.pack_label_en', 'v.label_hi', 'v.label_en', this.db.raw('COALESCE(v.unit, p.unit) AS unit'), this.db.raw('COALESCE(v.unit_value, p.unit_value) AS unit_value'), 'p.category_id', 'p.description', 'p.brand', 'p.listed_by_seller_id', 'p.listed_at', 'c.name as category', 'c.name_hi as category_hi')
      .select(this.db.raw('(SELECT url_sm FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image'))) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id),
      image: (r.image as string | null) ?? null,
      category: r.category ?? null,
      categoryHi: r.category_hi ?? null,
      // his own new item, still his to correct
      draft: Number(r.listed_by_seller_id) === me.id && !r.listed_at ? { categoryId: Number(r.category_id), description: (r.description as string | null) ?? null, brand: (r.brand as string | null) ?? null, unit: String(r.unit), unitValue: Number(r.unit_value) } : null,
      productId: Number(r.product_id),
      variantId: r.variant_id === null ? null : Number(r.variant_id),
      name: r.name,
      nameHi: r.name_hi,
      slug: r.slug,
      packHi: offerPack(r),
      price: String(r.price),
      stockQty: Number(r.stock_qty),
      codEnabled: !!Number(r.cod_enabled),
      buyEnabled: !!Number(r.buy_enabled),
      status: r.status,
      reason: r.reason ?? null,
      updatedAt: r.updated_at,
    }));
  }

  async addOffer(u: AuthUser, b: SellerOfferBody, ip: string): Promise<unknown> {
    const me = await this.shop(u);
    const p = (await this.db('products as p').join('categories as c', 'c.id', 'p.category_id').where('p.id', b.productId).first('c.vertical', 'p.listed_by_seller_id', 'p.listed_at')) as { vertical: string; listed_by_seller_id: number | null; listed_at: string | null } | undefined;
    if (!p || (p.listed_by_seller_id && !p.listed_at)) throw notFound();
    if (p.vertical === 'PHARMACY') throw new AppError('BUSINESS_RULE', { reason: 'दवा सिर्फ़ मेडिकल स्टोर बेच सकता है — उसका अलग रजिस्ट्रेशन है', reasonEn: 'Only a medical store may sell medicines — it registers separately' });
    const out = await this.sellersAdmin.addOffer(b.productId, { sellerId: me.id, variantId: b.variantId ?? null, price: b.price, stockQty: b.stockQty, codEnabled: b.codEnabled, buyEnabled: b.buyEnabled }, u, ip);
    await this.notify
      .sendToPermission('products.manage', { type: 'offer.pending', title: 'नया सामान मंज़ूरी के लिए', body: `${me.name} ने सामान लिस्ट किया — ₹${b.price}`, linkUrl: '/admin/sellers?tab=offers', channels: ['IN_APP'], dedupeKey: `offer-new:${me.id}:${b.productId}:${Date.now()}` })
      .catch(() => undefined);
    return out;
  }

  async updateOffer(u: AuthUser, id: number, b: SellerOfferPatch, ip: string): Promise<unknown> {
    const me = await this.shop(u);
    const o = await this.db('seller_offers').where({ id, seller_id: me.id }).first('id');
    if (!o) throw notFound(); // another shop's offer is "not found"
    // the shop sets its own price (A35) — a change on a live offer goes back to the admin
    return this.sellersAdmin.updateOffer(id, b, u, ip, true);
  }

  async requests(u: AuthUser): Promise<unknown[]> {
    const me = await this.shop(u);
    const rows = (await this.db('product_requests').where({ seller_id: me.id }).orderBy('created_at', 'desc').limit(100).select('id', 'name', 'pack', 'price', 'stock_qty', 'note', 'status', 'reason', 'created_at')) as Record<string, unknown>[];
    return rows.map((r) => ({ id: Number(r.id), name: r.name, pack: r.pack, price: String(r.price), stockQty: Number(r.stock_qty), note: r.note ?? null, status: r.status, reason: r.reason ?? null, createdAt: r.created_at }));
  }

  async addRequest(u: AuthUser, b: ProductRequestBody, ip: string): Promise<{ id: number }> {
    const me = await this.shop(u);
    if (b.categoryId) {
      const c = await this.db('categories').where({ id: b.categoryId }).first('id');
      if (!c) throw new AppError('BUSINESS_RULE', { reason: 'श्रेणी नहीं मिली', reasonEn: 'Category not found' }, { field: 'categoryId' });
    }
    const open = Number((await this.db('product_requests').where({ seller_id: me.id, status: 'NEW' }).count({ n: '*' }).first())?.n ?? 0);
    if (open >= 50) throw new AppError('BUSINESS_RULE', { reason: 'पहले के 50 अनुरोध अभी देखे जा रहे हैं — थोड़ा रुकें', reasonEn: '50 requests are still being reviewed — please wait' });
    const [id] = await this.db('product_requests').insert({ seller_id: me.id, category_id: b.categoryId ?? null, name: b.name, pack: b.pack, price: b.price, stock_qty: b.stockQty, note: b.note ?? null });
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'product_request.create', entityType: 'product_request', entityId: Number(id), after: { name: b.name, pack: b.pack, price: b.price }, ip });
    await this.notify
      .sendToPermission('products.manage', { type: 'product_request.new', title: 'नया सामान जोड़ने का अनुरोध', body: `${me.name}: ${b.name} (${b.pack}) — ₹${b.price}`, linkUrl: '/admin/sellers?tab=requests', channels: ['IN_APP'], dedupeKey: `preq:${id}` })
      .catch(() => undefined);
    return { id: Number(id) };
  }

  // ── admin side ──
  async adminRequests(status: 'NEW' | 'DONE' | 'REJECTED', page: number, perPage: number): Promise<{ items: unknown[]; total: number }> {
    const base = this.db('product_requests as r').join('sellers as s', 's.id', 'r.seller_id').leftJoin('categories as c', 'c.id', 'r.category_id').where('r.status', status);
    const total = Number((await base.clone().count({ n: '*' }).first())?.n ?? 0);
    const rows = (await base
      .orderBy('r.created_at', status === 'NEW' ? 'asc' : 'desc')
      .limit(perPage)
      .offset((page - 1) * perPage)
      .select('r.*', 's.name as seller_name', 'c.name_hi as category_hi')) as Record<string, unknown>[];
    return {
      total,
      items: rows.map((r) => ({
        id: Number(r.id),
        sellerId: Number(r.seller_id),
        sellerName: r.seller_name,
        categoryHi: r.category_hi ?? null,
        name: r.name,
        pack: r.pack,
        price: String(r.price),
        stockQty: Number(r.stock_qty),
        note: r.note ?? null,
        status: r.status,
        reason: r.reason ?? null,
        productId: r.product_id === null ? null : Number(r.product_id),
        createdAt: r.created_at,
      })),
    };
  }

  /** done = the admin added (or matched) the product; the shop can now list its offer on it. reject needs a reason. */
  async decideRequest(id: number, action: 'done' | 'reject', b: { productId?: number; reason?: string }, actor: AuthUser, ip: string): Promise<{ ok: true }> {
    const r = await this.db('product_requests').where({ id }).first();
    if (!r) throw notFound();
    if (r.status !== 'NEW') throw new AppError('BUSINESS_RULE', { reason: 'इस अनुरोध पर फ़ैसला हो चुका है', reasonEn: 'This request is already decided' });
    if (action === 'reject' && !b.reason?.trim()) throw new AppError('BUSINESS_RULE', { reason: 'वजह लिखें — दुकान को दिखेगी', reasonEn: 'Write the reason — the shop will see it' }, { field: 'reason' });
    if (b.productId && !(await this.db('products').where({ id: b.productId }).first('id'))) throw new AppError('BUSINESS_RULE', { reason: 'सामान नहीं मिला', reasonEn: 'Product not found' }, { field: 'productId' });
    await this.db('product_requests')
      .where({ id })
      .update({ status: action === 'done' ? 'DONE' : 'REJECTED', reason: action === 'reject' ? b.reason!.trim().slice(0, 300) : null, product_id: b.productId ?? null, reviewed_by: actor.id, reviewed_at: this.db.fn.now() });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: `product_request.${action}`, entityType: 'product_request', entityId: id, after: { productId: b.productId ?? null }, reason: b.reason ?? null, ip });
    const owner = (await this.db('sellers').where({ id: r.seller_id }).first('user_id')) as { user_id: number | null } | undefined;
    if (owner?.user_id) {
      await this.notify
        .send({
          userId: owner.user_id,
          type: `product_request.${action}`,
          title: action === 'done' ? 'सामान कैटलॉग में जुड़ गया' : 'सामान जोड़ने का अनुरोध नहीं माना गया',
          body: action === 'done' ? `${String(r.name)} — अब "सामान लिस्ट करें" में ढूँढ़कर अपना दाम और स्टॉक डालें।` : `${String(r.name)}: ${b.reason!.trim()}`,
          linkUrl: '/seller?tab=items',
          channels: ['IN_APP', 'PUSH'],
          dedupeKey: `preq:${id}:${action}`,
        })
        .catch(() => undefined);
    }
    return { ok: true };
  }
}
