import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { localPhone } from '../../common/utils/phone';
import { KNEX } from '../../database/knex.provider';
import { AppError, notFound } from '../../common/errors';
import { slugify } from '../../common/utils/translit';
import { notOwn } from '../../common/held-role';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { OffersService } from './offers.service';
import { NotificationService } from '../notifications/notification.service';
import type { AuthUser } from '../../common/types';
import { offerPack } from './product-mapper';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { isGlobalAdmin } from '../../common/types';
import { ImagesService } from './images.service';
import { acceptOfferMedia, offerMedia, showOfferMedia } from './offer-media';

export interface SellerInput {
  name: string;
  nameHi?: string | null;
  address?: string | null;
  villageId?: number | null;
  lat?: string | null;
  lng?: string | null;
  commissionPct?: string | null;
  codEnabled?: boolean;
  note?: string | null;
}

export interface OfferInput {
  sellerId: number;
  /** P3b — null/absent = the product's base pack. */
  variantId?: number | null;
  price: string;
  stockQty: number;
  codEnabled?: boolean;
  buyEnabled?: boolean;
  videoUrl?: string | null;
}

/** YouTube only, and only as a link we turn into a privacy-enhanced embed later (A35). */
const YT = /^https:\/\/(www\.)?(youtube\.com\/(watch\?v=|shorts\/)|youtu\.be\/)[\w-]{6,20}(\S*)?$/;

/**
 * P3a — admin side of sellers and their offers (A33/A35). Until the seller panel exists (P7),
 * staff enter a seller's offer for them; every offer still goes PENDING → APPROVED by a reviewer.
 * Nothing here is ever hard-deleted: a seller is ARCHIVED, an offer REMOVED, both with a reason.
 */
@Injectable()
export class SellersAdminService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly offers: OffersService,
    private readonly notify: NotificationService,
    @Inject(CACHE) private readonly cache: ICacheProvider,
    private readonly images: ImagesService,
  ) {}

  /** Shelves, shop pages and the shops line are kept for a minute or more: a decision must show at once. */
  private fresh(): void {
    this.cache.delPrefix('catalog:');
  }

  async list(q: { search?: string; status?: string; page: number; perPage: number }): Promise<{ items: unknown[]; total: number }> {
    const base = this.db('sellers as s');
    if (q.search) base.where((w) => w.where('s.name', 'like', `%${q.search}%`).orWhere('s.name_hi', 'like', `%${q.search}%`));
    if (q.status && ['ACTIVE', 'PAUSED', 'ARCHIVED'].includes(q.status)) base.where('s.status', q.status);
    else base.whereNot('s.status', 'ARCHIVED');
    const [{ total }] = (await base.clone().count({ total: 's.id' })) as { total: number }[];
    const rows = (await base
      .clone()
      .orderBy('s.is_default', 'desc')
      .orderBy('s.name')
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage)
      .select('s.id', 's.name', 's.name_hi', 's.slug', 's.is_default', 's.status', 's.address', 's.commission_pct', 's.cod_enabled', 's.rating_avg', 's.rating_count', 's.created_at', 's.user_id', 's.lat', 's.lng', 's.pin_source', 's.bank_last4', 's.bank_ifsc', 's.gstin', 's.fssai')
      .select(this.db.raw('(SELECT u.phone FROM users u WHERE u.id = s.user_id) AS owner_phone'), this.db.raw('(SELECT u.name FROM users u WHERE u.id = s.user_id) AS owner_name'))
      .select(this.db.raw("(SELECT COUNT(*) FROM seller_offers o WHERE o.seller_id = s.id AND o.status = 'APPROVED') AS approved_offers"))
      .select(this.db.raw("(SELECT COUNT(*) FROM seller_offers o WHERE o.seller_id = s.id AND o.status = 'PENDING') AS pending_offers"))) as Record<string, unknown>[];
    return { items: rows.map(viewSeller), total: Number(total) };
  }

  async get(id: number): Promise<unknown> {
    const s = await this.db('sellers').where({ id }).first();
    if (!s) throw notFound();
    return viewSeller(s);
  }

  async create(input: SellerInput, actor: AuthUser, ip: string): Promise<unknown> {
    const slug = await this.freeSlug(input.name);
    const commission = input.commissionPct ?? String(await this.settings.num('seller_commission_pct', 10));
    const [id] = await this.db('sellers').insert({
      name: input.name.trim(),
      name_hi: input.nameHi?.trim() || null,
      slug,
      is_default: 0,
      status: 'ACTIVE',
      address: input.address?.trim() || null,
      village_id: input.villageId ?? null,
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      commission_pct: commission,
      cod_enabled: input.codEnabled === false ? 0 : 1,
      note: input.note?.trim() || null,
      created_by: actor.id,
    });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'seller.create', entityType: 'seller', entityId: id, after: { name: input.name, commission }, ip });
    this.fresh();
    return this.get(id);
  }

  async update(id: number, input: Partial<SellerInput> & { status?: 'ACTIVE' | 'PAUSED' | 'ARCHIVED'; reason?: string }, actor: AuthUser, ip: string): Promise<unknown> {
    const before = await this.db('sellers').where({ id }).first();
    if (!before) throw notFound();
    if (Number(before.is_default) === 1 && input.status && input.status !== 'ACTIVE') {
      // MASTER §6: the default seller is never disabled or deleted.
      throw new AppError('BUSINESS_RULE', { reason: 'फतनपुर बाज़ार (डिफ़ॉल्ट विक्रेता) को बंद नहीं किया जा सकता', reasonEn: 'The default seller cannot be paused or archived' });
    }
    if (input.status && input.status !== 'ACTIVE' && !input.reason?.trim()) {
      throw new AppError('BUSINESS_RULE', { reason: 'बंद करने की वजह लिखें', reasonEn: 'Write the reason' }, { field: 'reason' });
    }
    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.nameHi !== undefined) patch.name_hi = input.nameHi?.trim() || null;
    if (input.address !== undefined) patch.address = input.address?.trim() || null;
    if (input.villageId !== undefined) patch.village_id = input.villageId;
    if (input.lat !== undefined) patch.lat = input.lat;
    if (input.lng !== undefined) patch.lng = input.lng;
    if (input.commissionPct !== undefined && input.commissionPct !== null) patch.commission_pct = Number(before.is_default) === 1 ? '0.00' : input.commissionPct;
    if (input.codEnabled !== undefined) patch.cod_enabled = input.codEnabled ? 1 : 0;
    if (input.note !== undefined) patch.note = input.note?.trim() || null;
    if (input.status !== undefined) patch.status = input.status;
    if (!Object.keys(patch).length) return viewSeller(before);
    await this.db('sellers').where({ id }).update(patch);
    if (Number(before.is_default) === 1) this.offers.invalidate();
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: input.status && input.status !== before.status ? `seller.${input.status.toLowerCase()}` : 'seller.update', entityType: 'seller', entityId: id, before: pick(before, Object.keys(patch)), after: patch, reason: input.reason ?? null, ip });
    this.fresh();
    // C314 — the shopkeeper hears that his shop was stopped, and why
    if (before.user_id && input.status && input.status !== before.status) {
      const on = input.status === 'ACTIVE';
      await this.notify.send({ userId: Number(before.user_id), type: 'seller.status', title: on ? 'आपकी दुकान फिर चालू है' : 'आपकी दुकान रोकी गई है', body: on ? 'ग्राहक अब आपका सामान देख सकते हैं' : input.reason!.trim(), linkUrl: '/seller', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    }
    return this.get(id);
  }

  /** Every seller of one product: the default (product row) first, then every offer in any status. */
  async productOffers(productId: number): Promise<unknown> {
    const p = await this.db('products').where({ id: productId }).first('id', 'name', 'name_hi', 'price', 'stock_qty', 'cod_enabled', 'pinned_seller_id', 'item_type', 'listed_by_seller_id', 'listed_at');
    if (!p) throw notFound();
    const def = await this.offers.defaultSeller();
    const rows = (await this.db('seller_offers as o')
      .join('sellers as s', 's.id', 'o.seller_id')
      .where('o.product_id', productId)
      .orderByRaw("FIELD(o.status, 'PENDING', 'APPROVED', 'REJECTED', 'REMOVED')")
      .orderBy('o.id')
      .select('o.*', 's.name as seller_name', 's.name_hi as seller_name_hi', 's.status as seller_status')) as Record<string, unknown>[];
    return {
      product: { id: p.id, name: p.name, nameHi: p.name_hi, itemType: p.item_type, pinnedSellerId: p.pinned_seller_id ?? null, listedBy: p.listed_by_seller_id === null ? null : Number(p.listed_by_seller_id), waiting: p.listed_by_seller_id !== null && p.listed_at === null },
      default: { sellerId: def.id, sellerName: def.name_hi ?? def.name, price: p.price, stockQty: Number(p.stock_qty), codEnabled: p.cod_enabled === null ? null : Number(p.cod_enabled) === 1 },
      offers: await this.withMedia(rows),
    };
  }

  /** Admin enters a seller's offer (P7 moves this to the seller panel). Always starts PENDING (A35). */
  async addOffer(productId: number, input: OfferInput, actor: AuthUser, ip: string): Promise<unknown> {
    const p = await this.db('products').where({ id: productId }).first('id', 'item_type');
    if (!p) throw notFound();
    if (p.item_type === 'SERVICE') throw new AppError('BUSINESS_RULE', { reason: 'सेवा पर विक्रेता ऑफ़र नहीं जुड़ता', reasonEn: 'Services do not take seller offers' });
    const seller = await this.db('sellers').where({ id: input.sellerId }).first('id', 'is_default', 'status');
    if (!seller || seller.status === 'ARCHIVED') throw new AppError('BUSINESS_RULE', { reason: 'विक्रेता नहीं मिला', reasonEn: 'Seller not found' }, { field: 'sellerId' });
    if (Number(seller.is_default) === 1) {
      // C79: the default seller's offer is the product row — edit price/stock on the product itself.
      throw new AppError('BUSINESS_RULE', { reason: 'फतनपुर बाज़ार का दाम/स्टॉक सामान के पेज पर ही बदलें', reasonEn: "Change Fatanpur Bazaar's price/stock on the product itself" }, { field: 'sellerId' });
    }
    if (input.videoUrl && !YT.test(input.videoUrl)) throw new AppError('BUSINESS_RULE', { reason: 'सिर्फ़ YouTube लिंक', reasonEn: 'YouTube links only' }, { field: 'videoUrl' });
    const variantId = input.variantId ?? null;
    if (variantId) {
      const v = await this.db('product_variants').where({ id: variantId, product_id: productId, is_active: 1 }).first('id');
      if (!v) throw new AppError('BUSINESS_RULE', { reason: 'यह पैक नहीं मिला', reasonEn: 'Pack not found' }, { field: 'variantId' });
    }
    const exists = await this.db('seller_offers').where({ product_id: productId, seller_id: input.sellerId }).where((q) => (variantId ? q.where('variant_id', variantId) : q.whereNull('variant_id'))).first('id', 'status');
    if (exists && exists.status !== 'REMOVED' && exists.status !== 'REJECTED') {
      throw new AppError('BUSINESS_RULE', { reason: 'इस विक्रेता का ऑफ़र पहले से है — उसी को बदलें', reasonEn: 'This seller already has an offer — edit that one' });
    }
    const row = {
      price: input.price,
      stock_qty: input.stockQty,
      cod_enabled: input.codEnabled === false ? 0 : 1,
      buy_enabled: input.buyEnabled === false ? 0 : 1,
      video_url: input.videoUrl || null,
      status: 'PENDING',
      reason: null,
      approved_by: null,
      approved_at: null,
      created_by: actor.id,
    };
    let id: number;
    if (exists) {
      await this.db('seller_offers').where({ id: exists.id }).update(row);
      id = Number(exists.id);
    } else {
      [id] = await this.db('seller_offers').insert({ product_id: productId, variant_id: variantId, seller_id: input.sellerId, ...row });
    }
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'offer.submit', entityType: 'seller_offer', entityId: id, after: { productId, sellerId: input.sellerId, price: input.price, stockQty: input.stockQty }, ip });
    return this.offer(id);
  }

  /**
   * Stock / COD / buy / video. Price needs `canPrice` (products.price_change) — A35 says staff never
   * set a seller's price; until P7 they only type what the seller told them, and it is audited.
   * A price change sends an approved offer back to PENDING so a second person sees it.
   */
  async updateOffer(id: number, input: Partial<Omit<OfferInput, 'sellerId'>>, actor: AuthUser, ip: string, canPrice: boolean): Promise<unknown> {
    const before = await this.db('seller_offers').where({ id }).first();
    if (!before) throw notFound();
    if (before.status === 'REMOVED') throw new AppError('BUSINESS_RULE', { reason: 'हटाया गया ऑफ़र नहीं बदलता — नया जोड़ें', reasonEn: 'A removed offer cannot be edited — add a new one' });
    const patch: Record<string, unknown> = {};
    if (input.price !== undefined && input.price !== String(before.price)) {
      if (!canPrice) throw new AppError('FORBIDDEN');
      patch.price = input.price;
      // a second person looks at a new price — the owner is that second person
      if (before.status === 'APPROVED' && !isGlobalAdmin(actor)) {
        patch.status = 'PENDING';
        patch.approved_by = null;
        patch.approved_at = null;
      }
    }
    if (input.stockQty !== undefined) patch.stock_qty = input.stockQty;
    if (input.codEnabled !== undefined) patch.cod_enabled = input.codEnabled ? 1 : 0;
    if (input.buyEnabled !== undefined) patch.buy_enabled = input.buyEnabled ? 1 : 0;
    if (input.videoUrl !== undefined) {
      if (input.videoUrl && !YT.test(input.videoUrl)) throw new AppError('BUSINESS_RULE', { reason: 'सिर्फ़ YouTube लिंक', reasonEn: 'YouTube links only' }, { field: 'videoUrl' });
      patch.video_url = input.videoUrl || null;
    }
    if (!Object.keys(patch).length) return this.offer(id);
    await this.db('seller_offers').where({ id }).update(patch);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: patch.price !== undefined ? 'offer.price_change' : 'offer.update', entityType: 'seller_offer', entityId: id, before: pick(before, Object.keys(patch)), after: patch, ip });
    if (isGlobalAdmin(actor)) await this.ownItemPrice(id);
    this.fresh();
    await this.tellEdit(Number(before.seller_id), Number(before.product_id), actor, patch.price === undefined ? null : `दाम ₹${String(before.price)} से ₹${String(patch.price)}`);
    return this.offer(id);
  }

  /** C314 — the shopkeeper hears when somebody else changed what he sells. */
  async tellEdit(sellerId: number, productId: number, actor: AuthUser, what: string | null): Promise<void> {
    const s = (await this.db('sellers').where({ id: sellerId }).first('user_id')) as { user_id: number | null } | undefined;
    if (!s?.user_id || Number(s.user_id) === actor.id) return;
    const p = (await this.db('products').where({ id: productId }).first('name', 'name_hi')) as { name: string; name_hi: string | null } | undefined;
    await this.notify.send({ userId: Number(s.user_id), type: 'offer.edited', title: 'एडमिन ने आपका सामान बदला', body: `${p?.name_hi ?? p?.name ?? ''}${what ? `: ${what}` : ''}`, linkUrl: '/seller?tab=items', channels: ['IN_APP'] }).catch(() => undefined);
  }

  /** A35 — APPROVE | REJECT(reason) | REMOVE(reason). The reason is shown to the seller. */
  async review(id: number, action: 'approve' | 'reject' | 'remove', reason: string | undefined, actor: AuthUser, ip: string): Promise<unknown> {
    const before = await this.db('seller_offers').where({ id }).first();
    if (!before) throw notFound();
    if (action === 'approve') notOwn(actor, (await this.db('sellers').where({ id: before.seller_id }).first('user_id'))?.user_id as number | null);
    const allowed: Record<string, string[]> = { approve: ['PENDING', 'REJECTED'], reject: ['PENDING'], remove: ['PENDING', 'APPROVED', 'REJECTED'] };
    if (!allowed[action].includes(String(before.status))) {
      throw new AppError('BUSINESS_RULE', { reason: 'इस ऑफ़र पर यह काम अभी नहीं हो सकता', reasonEn: 'This action is not possible on this offer now' });
    }
    if (action !== 'approve' && !reason?.trim()) throw new AppError('BUSINESS_RULE', { reason: 'वजह लिखें — विक्रेता को दिखेगी', reasonEn: 'Write the reason — the seller will see it' }, { field: 'reason' });
    const own = (await this.db('products').where({ id: before.product_id, listed_by_seller_id: before.seller_id }).first('id', 'listed_at')) as { id: number; listed_at: string | null } | undefined;
    if (action === 'approve' && own && !own.listed_at && (await this.settings.bool('seller_photo_required', true))) {
      const pictured = (await this.db('product_images').where({ product_id: own.id }).first('id')) ?? (await this.db('service_photos').where({ subject: 'OFFER', subject_id: id }).whereNot('status', 'REJECTED').first('id'));
      if (!pictured) throw new AppError('BUSINESS_RULE', { reason: 'इस सामान की फ़ोटो नहीं है — दुकान से फ़ोटो डलवाएँ या खुद डालें', reasonEn: 'This item has no photo — ask the shop for one or add it yourself' });
    }
    const status = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'REMOVED';
    await this.db('seller_offers').where({ id }).update({
      status,
      reason: action === 'approve' ? null : reason?.trim().slice(0, 300),
      approved_by: action === 'approve' ? actor.id : before.approved_by,
      approved_at: action === 'approve' ? this.db.fn.now() : before.approved_at,
    });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: `offer.${action}`, entityType: 'seller_offer', entityId: id, before: { status: before.status }, after: { status }, reason: reason ?? null, ip });
    if (action === 'approve') {
      for (const url of await acceptOfferMedia(this.db, id, actor.id)) await this.images.removeByUrl(url);
      if (own && !own.listed_at) await this.db('products').where({ id: own.id }).update({ is_available: 1, listed_at: this.db.fn.now() });
      await this.ownItemPrice(id);
    } else if (action === 'remove') await showOfferMedia(this.db, id);
    this.fresh();
    // v2 P9b — the shop that listed it hears the decision (a shop without a login has nobody to tell)
    const owner = (await this.db('sellers').where({ id: before.seller_id }).first('user_id')) as { user_id: number | null } | undefined;
    if (owner?.user_id && Number(owner.user_id) !== actor.id) {
      const p = (await this.db('products').where({ id: before.product_id }).first('name', 'name_hi')) as { name: string; name_hi: string | null } | undefined;
      const item = p?.name_hi ?? p?.name ?? '';
      await this.notify
        .send({
          userId: owner.user_id,
          type: `offer.${action}`,
          title: action === 'approve' ? 'सामान लिस्ट हो गया' : action === 'reject' ? 'सामान लिस्ट नहीं हुआ' : 'सामान हटाया गया',
          body: action === 'approve' ? `${item} अब ग्राहकों को दिख रहा है।` : `${item}: ${reason?.trim() ?? ''}`,
          linkUrl: '/seller?tab=items',
          channels: ['IN_APP', 'PUSH'],
          dedupeKey: `offer:${id}:${action}:${Date.now()}`,
        })
        .catch(() => undefined);
    }
    return this.offer(id);
  }

  /** Review queue: pending offers, oldest first. */
  async queue(page: number, perPage: number): Promise<{ items: unknown[]; total: number }> {
    const base = this.db('seller_offers as o').join('sellers as s', 's.id', 'o.seller_id').join('products as p', 'p.id', 'o.product_id').leftJoin('product_variants as v', 'v.id', 'o.variant_id').leftJoin('categories as c', 'c.id', 'p.category_id').where('o.status', 'PENDING');
    const [{ total }] = (await base.clone().count({ total: 'o.id' })) as { total: number }[];
    const rows = (await base.clone().orderBy('o.updated_at').limit(perPage).offset((page - 1) * perPage)
      .select('o.*', 's.name as seller_name', 's.name_hi as seller_name_hi', 's.status as seller_status', 'p.name as product_name', 'p.name_hi as product_name_hi', 'p.pack_label_hi', 'p.pack_label_en', 'v.label_hi', 'v.label_en', this.db.raw('COALESCE(v.unit, p.unit) AS unit'), this.db.raw('COALESCE(v.unit_value, p.unit_value) AS unit_value'), 'p.listed_by_seller_id', 'p.listed_at', 'p.description', 'c.name as category', 'c.name_hi as category_hi', this.db.raw('(SELECT url_sm FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS product_image'), this.db.raw('COALESCE(v.price, p.price) AS default_price'))) as Record<string, unknown>[];
    return { items: (await this.withMedia(rows)).map((o, i) => [o, rows[i]!] as const).map(([o, r]) => ({ ...o, product: { id: Number(r.product_id), name: r.product_name, nameHi: r.product_name_hi }, pack: offerPack(r), defaultPrice: r.listed_by_seller_id === null ? String(r.default_price) : undefined, isNew: r.listed_by_seller_id !== null && r.listed_at === null, category: (r.category_hi as string | null) ?? (r.category as string | null), description: r.description ?? null, image: r.product_image ?? null })), total: Number(total) };
  }

  /** A34 — pin a seller as the product's best (null = automatic). */
  async pin(productId: number, sellerId: number | null, actor: AuthUser, ip: string): Promise<unknown> {
    const p = await this.db('products').where({ id: productId }).first('id', 'pinned_seller_id');
    if (!p) throw notFound();
    if (sellerId !== null) {
      const ok = await this.db('sellers').where({ id: sellerId }).first('id', 'is_default');
      if (!ok) throw new AppError('BUSINESS_RULE', { reason: 'विक्रेता नहीं मिला', reasonEn: 'Seller not found' });
      if (Number(ok.is_default) !== 1) {
        const offer = await this.db('seller_offers').where({ product_id: productId, seller_id: sellerId, status: 'APPROVED' }).first('id');
        if (!offer) throw new AppError('BUSINESS_RULE', { reason: 'पहले इस विक्रेता का ऑफ़र मंज़ूर करें', reasonEn: "Approve this seller's offer first" });
      }
    }
    await this.db('products').where({ id: productId }).update({ pinned_seller_id: sellerId });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'product.pin_seller', entityType: 'product', entityId: productId, before: { pinnedSellerId: p.pinned_seller_id ?? null }, after: { pinnedSellerId: sellerId }, ip });
    return this.productOffers(productId);
  }

  private async withMedia(rows: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
    const media = await offerMedia(this.db, rows.map((r) => Number(r.id)));
    return rows.map((r) => ({ ...viewOffer(r), ...media.get(Number(r.id)) }));
  }

  /** C311 — the product row of a shop's own item carries the shop's price, so that sorting and filters by price are right. */
  private async ownItemPrice(offerId: number): Promise<void> {
    await this.db.raw('UPDATE products p JOIN seller_offers o ON o.product_id = p.id AND o.seller_id = p.listed_by_seller_id AND o.variant_id IS NULL SET p.price = o.price, p.mrp = o.price WHERE o.id = ? AND p.stock_qty <= 0', [offerId]);
  }

  private async offer(id: number): Promise<unknown> {
    const r = await this.db('seller_offers as o').join('sellers as s', 's.id', 'o.seller_id').where('o.id', id).first('o.*', 's.name as seller_name', 's.name_hi as seller_name_hi', 's.status as seller_status');
    return viewOffer(r as Record<string, unknown>);
  }

  private async freeSlug(name: string): Promise<string> {
    const root = (slugify(name) || 'dukan').slice(0, 120);
    for (let i = 0; i < 50; i++) {
      const slug = i === 0 ? root : `${root}-${i + 1}`;
      if (!(await this.db('sellers').where({ slug }).first('id'))) return slug;
    }
    return `${root}-${Date.now()}`;
  }
}

function pick(row: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, row[k]]));
}

function viewSeller(s: Record<string, unknown>): Record<string, unknown> {
  return {
    id: Number(s.id),
    name: s.name,
    nameHi: s.name_hi ?? null,
    slug: s.slug,
    isDefault: Number(s.is_default) === 1,
    status: s.status,
    address: s.address ?? null,
    villageId: s.village_id === undefined || s.village_id === null ? null : Number(s.village_id),
    lat: s.lat === undefined || s.lat === null ? null : String(s.lat),
    lng: s.lng === undefined || s.lng === null ? null : String(s.lng),
    commissionPct: String(s.commission_pct),
    codEnabled: Number(s.cod_enabled) === 1,
    rating: { avg: String(s.rating_avg ?? '0.00'), count: Number(s.rating_count ?? 0) },
    note: s.note ?? null,
    approvedOffers: s.approved_offers === undefined ? undefined : Number(s.approved_offers),
    pendingOffers: s.pending_offers === undefined ? undefined : Number(s.pending_offers),
    // v2 P7c — who logs in for this shop, and its KYC as the admin needs it (bank: IFSC + last 4 only)
    owner: s.user_id ? { userId: Number(s.user_id), name: (s.owner_name as string | null) ?? null, phone: s.owner_phone ? localPhone(String(s.owner_phone)) : null } : null,
    pinSource: s.pin_source ?? null,
    bank: s.bank_last4 ? { ifsc: s.bank_ifsc ?? '', last4: s.bank_last4 } : null,
    gstin: s.gstin ?? null,
    fssai: s.fssai ?? null,
  };
}

function viewOffer(r: Record<string, unknown>): Record<string, unknown> {
  return {
    id: Number(r.id),
    productId: Number(r.product_id),
    variantId: r.variant_id === null || r.variant_id === undefined ? null : Number(r.variant_id),
    seller: { id: Number(r.seller_id), name: r.seller_name, nameHi: r.seller_name_hi ?? null, status: r.seller_status },
    price: String(r.price),
    stockQty: Number(r.stock_qty),
    codEnabled: Number(r.cod_enabled) === 1,
    buyEnabled: Number(r.buy_enabled) === 1,
    videoUrl: r.video_url ?? null,
    status: r.status,
    reason: r.reason ?? null,
    updatedAt: r.updated_at ? new Date(r.updated_at as string).toISOString() : null,
  };
}
