import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { sanitizeHtml } from '../../common/utils/sanitize';
import { KNEX } from '../../database/knex.provider';
import { AppError, conflict, isDuplicateKey, notFound } from '../../common/errors';
import { slugify } from '../../common/utils/translit';
import { buildSearchText } from './search-text';
export { buildSearchText } from './search-text';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { CatalogService } from './catalog.service';
import { ImagesService } from './images.service';
import { InventoryService } from './inventory.service';
import { SettingsService } from '../settings/settings.service';
import { assertDistinctPack } from './pack-names';

export interface ProductInput {
  categoryId: number;
  supplierId?: number | null;
  itemType: 'PRODUCT' | 'SERVICE';
  sku?: string | null;
  name: string;
  nameHi?: string | null;
  description?: string | null;
  brand?: string | null;
  unit: string;
  unitValue: number;
  mrp?: string;
  price: string;
  costPrice?: string | null;
  stockQty?: number;
  lowStockAt?: number;
  isWeighted?: boolean;
  serviceDurationMin?: number | null;
  visitingCharge?: string | null;
  isQuoteBased?: boolean;
  serviceNote?: string | null;
  isAvailable?: boolean;
  prescriptionRequired?: boolean;
  isRegulated?: boolean;
  maxQtyPerOrder?: number;
  hsnCode?: string | null;
  taxRate?: string;
  keywords?: string | null;
  metaTitle?: string | null;
  metaDescription?: string | null;
  isFeatured?: boolean;
}


@Injectable()
export class AdminCatalogService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly images: ImagesService,
    private readonly inventory: InventoryService,
    private readonly notify: NotificationService,
    private readonly settings: SettingsService,
  ) {}

  async list(q: { search?: string; categoryId?: number; sellerId?: number; lowStock?: boolean; page: number; perPage: number }): Promise<{ items: unknown[]; total: number }> {
    const base = this.db('products as p').join('categories as c', 'c.id', 'p.category_id').leftJoin('suppliers as s', 's.id', 'p.supplier_id');
    if (q.search) base.where((w) => w.where('p.name', 'like', `%${q.search}%`).orWhere('p.name_hi', 'like', `%${q.search}%`).orWhere('p.sku', q.search as string));
    if (q.categoryId) base.where('p.category_id', q.categoryId);
    if (q.sellerId) base.whereExists(this.db('seller_offers as so').whereRaw('so.product_id = p.id').where('so.seller_id', q.sellerId).whereNot('so.status', 'REMOVED'));
    if (q.lowStock) base.whereRaw('p.stock_qty <= p.low_stock_at').where('p.item_type', 'PRODUCT');
    const [{ total }] = (await base.clone().count({ total: 'p.id' })) as { total: number }[];
    const items = await base
      .clone()
      .orderBy('p.id', 'desc')
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage)
      .leftJoin('sellers as ls', 'ls.id', 'p.listed_by_seller_id')
      .leftJoin('seller_offers as lo', (j) => j.on('lo.product_id', 'p.id').andOn('lo.seller_id', 'p.listed_by_seller_id').andOnNull('lo.variant_id'))
      .select('p.id', 'p.name', 'p.name_hi as nameHi', 'p.slug', 'p.sku', 'p.item_type as itemType', this.db.raw('COALESCE(lo.price, p.price) AS price'), 'p.mrp', this.db.raw('COALESCE(lo.stock_qty, p.stock_qty) AS stockQty'), this.db.raw('COALESCE(ls.name_hi, ls.name) AS shop'), 'lo.status as shopStatus', 'p.low_stock_at as lowStockAt', 'p.is_available as isAvailable', 'p.is_featured as isFeatured', 'c.name_hi as category', 's.name as supplier')
      .select(this.db.raw('(SELECT url_sm FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1) AS image'));
    return { items, total: Number(total) };
  }

  async get(id: number): Promise<unknown> {
    const p = await this.db('products').where({ id }).first();
    if (!p) throw notFound();
    const images = await this.db('product_images').where({ product_id: id }).orderBy('sort_order');
    const kw = await this.db('product_keywords').where({ product_id: id }).first('keywords');
    return { ...p, keywords: kw?.keywords ?? null, images };
  }

  /** C311/C314 — the offer behind a shop's own item: price and stock changed on the product are this offer's. */
  private async ownOffer(id: number): Promise<{ id: number; seller_id: number; price: string; stock_qty: number; status: string } | undefined> {
    return (await this.db('seller_offers as o').join('products as p', (j) => j.on('p.id', 'o.product_id').andOn('p.listed_by_seller_id', 'o.seller_id')).where('p.id', id).whereNull('o.variant_id').whereNot('o.status', 'REMOVED').first('o.id', 'o.seller_id', 'o.price', 'o.stock_qty', 'o.status')) as { id: number; seller_id: number; price: string; stock_qty: number; status: string } | undefined;
  }

  private async tellShop(sellerId: number, title: string, body: string, actor: AuthUser): Promise<void> {
    const s = (await this.db('sellers').where({ id: sellerId }).first('user_id')) as { user_id: number | null } | undefined;
    if (s?.user_id && Number(s.user_id) !== actor.id) await this.notify.send({ userId: Number(s.user_id), type: 'offer.edited', title, body, linkUrl: '/seller?tab=items', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
  }

  private async saveKeywords(productId: number, keywords: string | null | undefined): Promise<void> {
    const k = (keywords ?? '').trim().slice(0, 500);
    if (!k) {
      await this.db('product_keywords').where({ product_id: productId }).del();
      return;
    }
    await this.db.raw('INSERT INTO product_keywords (product_id, keywords) VALUES (?, ?) ON DUPLICATE KEY UPDATE keywords = VALUES(keywords)', [productId, k]);
  }

  private async searchTextFor(input: ProductInput, trx: Knex | Knex.Transaction): Promise<string> {
    // v2 P12c — both saves pass here: a feature's category (list, school, rates…) has no shelf to put goods on
    if (await trx('categories').where({ id: input.categoryId }).whereNotNull('feature_key').first('id')) throw conflict('यह श्रेणी सामान के लिए नहीं है — दूसरी श्रेणी चुनें', undefined, 'This category holds no goods — pick another one');
    const cats = (await trx('categories as c').leftJoin('categories as pc', 'pc.id', 'c.parent_id').where('c.id', input.categoryId).first('c.name', 'c.name_hi', 'pc.name as pname', 'pc.name_hi as pname_hi')) as Record<string, string | null> | undefined;
    const nameWords = `${input.name} ${input.nameHi ?? ''}`.toLowerCase().split(/\s+/).filter(Boolean);
    const syn = (await trx('search_synonyms').where({ is_active: 1 }).select('term', 'maps_to')) as { term: string; maps_to: string }[];
    const hits = syn.filter((s) => s.maps_to.toLowerCase().split(/\s+/).some((w) => nameWords.includes(w)) || nameWords.includes(s.term.toLowerCase())).flatMap((s) => [s.term, s.maps_to]);
    return buildSearchText({ name: input.name, nameHi: input.nameHi, brand: input.brand, keywords: input.keywords, categoryNames: [cats?.name, cats?.name_hi, cats?.pname, cats?.pname_hi].filter((x): x is string => Boolean(x)), synonymHits: hits });
  }

  private row(input: ProductInput, searchText: string): Record<string, unknown> {
    return {
      category_id: input.categoryId,
      supplier_id: input.supplierId ?? null,
      item_type: input.itemType,
      sku: input.sku || null,
      name: input.name,
      name_hi: input.nameHi ?? null,
      // Rendered as HTML on the product page → allowlist-sanitised on the way IN (stored-XSS guard).
      description: input.description ? sanitizeHtml(input.description) : null,
      brand: input.brand ?? null,
      unit: input.unit,
      unit_value: input.unitValue,
      ...(input.mrp === undefined ? {} : { mrp: input.mrp }),
      price: input.price,
      cost_price: input.costPrice ?? null,
      low_stock_at: input.lowStockAt ?? 5,
      is_weighted: input.isWeighted ? 1 : 0,
      service_duration_min: input.serviceDurationMin ?? null,
      visiting_charge: input.visitingCharge ?? null,
      is_quote_based: input.isQuoteBased ? 1 : 0,
      service_note: input.serviceNote ?? null,
      is_available: input.isAvailable === false ? 0 : 1,
      prescription_required: input.prescriptionRequired ? 1 : 0,
      is_regulated: input.isRegulated ? 1 : 0,
      max_qty_per_order: input.maxQtyPerOrder ?? 20,
      hsn_code: input.hsnCode ?? null,
      tax_rate: input.taxRate ?? '0.00',
      search_text: searchText,
      meta_title: input.metaTitle ?? null,
      meta_description: input.metaDescription ?? null,
      is_featured: input.isFeatured ? 1 : 0,
    };
  }

  async create(input: ProductInput, actor: AuthUser, ip: string): Promise<{ id: number; slug: string }> {
    const searchText = await this.searchTextFor(input, this.db);
    let slug = slugify(`${input.name} ${input.unitValue} ${input.unit}`);
    if (await this.db('products').where({ slug }).first('id')) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
    try {
      const [id] = await this.db('products').insert({ mrp: input.price, ...this.row(input, searchText), slug, stock_qty: input.stockQty ?? 0, created_by: actor.id });
      await this.saveKeywords(id, input.keywords);
      if (input.stockQty) await this.db('inventory_logs').insert({ product_id: id, change_qty: input.stockQty, qty_after: input.stockQty, reason: 'RESTOCK', note: 'initial', actor_id: actor.id });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'product.create', entityType: 'product', entityId: id, after: { name: input.name, price: input.price }, ip });
      this.catalog.invalidate();
      return { id, slug };
    } catch (e) {
      if (isDuplicateKey(e)) throw conflict('यह SKU पहले से मौजूद है');
      throw e;
    }
  }

  /** Price edits need products.price_change and are always audited (checked by the controller). */
  async update(id: number, input: ProductInput, actor: AuthUser, ip: string, canChangePrice: boolean): Promise<{ ok: true }> {
    const before = await this.db('products').where({ id }).first();
    if (!before) throw notFound();
    const priceChanged = before.price !== input.price || (input.mrp !== undefined && before.mrp !== input.mrp);
    if (priceChanged && !canChangePrice) throw conflict('दाम बदलने की अनुमति आपके पास नहीं है');
    if (before.unit !== input.unit || Number(before.unit_value) !== Number(input.unitValue)) await assertDistinctPack(this.db, id, { id: null, label_hi: before.pack_label_hi, label_en: before.pack_label_en, unit: input.unit, unit_value: input.unitValue });
    const searchText = await this.searchTextFor(input, this.db);
    const patch = this.row(input, searchText);
    await this.db('products').where({ id }).update(patch);
    const own = priceChanged ? await this.ownOffer(id) : undefined;
    if (own) {
      await this.db('seller_offers').where({ id: own.id }).update({ price: input.price });
      await this.tellShop(own.seller_id, 'एडमिन ने आपके सामान का दाम बदला', `${input.nameHi ?? input.name}: ₹${own.price} से ₹${input.price}`, actor);
    }
    // Keep the admin's own keywords as typed so the next edit shows them again (search_text is derived).
    if (input.keywords !== undefined) await this.saveKeywords(id, input.keywords);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: priceChanged ? 'product.price_change' : 'product.update', entityType: 'product', entityId: id, before: { price: before.price, mrp: before.mrp, is_available: before.is_available }, after: { price: input.price, mrp: input.mrp, is_available: patch.is_available }, ip });
    this.catalog.invalidate();
    return { ok: true };
  }

  async changePrice(id: number, price: string, mrp: string | undefined, actor: AuthUser, ip: string): Promise<{ ok: true }> {
    const before = await this.db('products').where({ id }).first('price', 'mrp');
    if (!before) throw notFound();
    const own = await this.ownOffer(id);
    if (own) {
      await this.db('seller_offers').where({ id: own.id }).update({ price });
      await this.tellShop(own.seller_id, 'एडमिन ने आपके सामान का दाम बदला', `₹${own.price} से ₹${price}`, actor);
    }
    await this.db('products').where({ id }).update({ price, ...(mrp ? { mrp } : {}) });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'product.price_change', entityType: 'product', entityId: id, before, after: { price, mrp: mrp ?? before.mrp }, ip });
    this.catalog.invalidate();
    return { ok: true };
  }

  async changeStock(id: number, b: { set?: number; delta?: number; reason: 'RESTOCK' | 'MANUAL' | 'CORRECTION'; note?: string }, actor: AuthUser, ip: string): Promise<{ before: number; after: number }> {
    const own = await this.ownOffer(id);
    if (own) {
      const was = Number(own.stock_qty);
      const now = Math.max(0, b.set ?? was + (b.delta ?? 0));
      await this.db('seller_offers').where({ id: own.id }).update({ stock_qty: now });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'offer.stock', entityType: 'seller_offer', entityId: own.id, before: { stock: was }, after: { stock: now, reason: b.reason }, reason: b.note ?? null, ip });
      this.catalog.invalidate();
      return { before: was, after: now };
    }
    const r = await this.inventory.setStock(id, b, actor.id);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'inventory.adjust', entityType: 'product', entityId: id, before: { stock: r.before }, after: { stock: r.after, reason: b.reason }, reason: b.note ?? null, ip });
    if (r.before <= 0 && r.after > 0) await this.notifyBackInStock(id);
    this.catalog.invalidate();
    return r;
  }

  private async notifyBackInStock(productId: number): Promise<void> {
    const p = await this.db('products').where({ id: productId }).first('name', 'name_hi', 'slug');
    const alerts = (await this.db('stock_alerts').where({ product_id: productId }).whereNull('notified_at').whereNotNull('user_id').select('id', 'user_id')) as { id: number; user_id: number }[];
    for (const a of alerts) {
      await this.notify.send({ userId: a.user_id, type: 'stock.back', title: 'सामान वापस आ गया', body: `${p.name_hi ?? p.name} अब उपलब्ध है — जल्दी मंगाएं।`, linkUrl: `/product/${p.slug}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `stock:${productId}:${a.id}` });
    }
    await this.db('stock_alerts').where({ product_id: productId }).whereNull('notified_at').update({ notified_at: this.db.fn.now() });
  }

  async remove(id: number, actor: AuthUser, ip: string): Promise<{ ok: true }> {
    const p = await this.db('products').where({ id }).first('id', 'name', 'name_hi', 'listed_by_seller_id');
    if (!p) throw notFound();
    const imgs = (await this.db('product_images').where({ product_id: id }).pluck('url')) as string[];
    const offers = (await this.db('seller_offers').where({ product_id: id }).pluck('id')) as number[];
    if (offers.length) {
      // a waiting photo is in no gallery yet
      imgs.push(...((await this.db('service_photos').where({ subject: 'OFFER' }).whereIn('subject_id', offers).pluck('url')) as string[]).filter((u) => !imgs.includes(u)));
      for (const t of ['service_photos', 'service_videos']) await this.db(t).where({ subject: 'OFFER' }).whereIn('subject_id', offers).delete();
      await this.db('seller_offers').where({ product_id: id }).delete();
    }
    await this.db('products').where({ id }).delete(); // order_items keep their snapshot (product_id → NULL)
    for (const u of imgs) await this.images.removeByUrl(u);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'product.delete', entityType: 'product', entityId: id, before: p, ip });
    if (p.listed_by_seller_id) await this.tellShop(Number(p.listed_by_seller_id), 'एडमिन ने आपका सामान हटाया', String(p.name_hi ?? p.name), actor);
    this.catalog.invalidate();
    return { ok: true };
  }

  async addImage(productId: number, buf: Buffer, alt: string | undefined): Promise<unknown> {
    const p = await this.db('products').where({ id: productId }).first('slug', 'name_hi', 'name');
    if (!p) throw notFound();
    // P3c (owner 10 Dec) — one picture per product by default; the global admin can allow up to 6.
    const max = Math.min(6, Math.max(1, await this.settings.int('product_images_max', 1)));
    const [{ n }] = (await this.db('product_images').where({ product_id: productId }).count({ n: '*' })) as { n: number }[];
    if (Number(n) >= max) {
      throw new AppError('BUSINESS_RULE', { reason: `एक सामान की ज़्यादा से ज़्यादा ${max} फ़ोटो — पहले पुरानी हटाएं`, reasonEn: `At most ${max} photo(s) per product — remove an old one first` });
    }
    const stored = await this.images.storeProductImage(buf, p.slug);
    const [id] = await this.db('product_images').insert({ product_id: productId, url: stored.url, url_sm: stored.urlSm, width: stored.width, height: stored.height, alt: alt ?? p.name_hi ?? p.name, sort_order: Number(n) });
    this.catalog.invalidate();
    return { id, ...stored, files: undefined };
  }

  async removeImage(imageId: number): Promise<void> {
    const img = await this.db('product_images').where({ id: imageId }).first('url', 'offer_id');
    if (!img) throw notFound();
    await this.db('product_images').where({ id: imageId }).delete();
    if (img.offer_id) await this.db('service_photos').where({ subject: 'OFFER', subject_id: img.offer_id, url: img.url }).delete();
    await this.images.removeByUrl(img.url);
    this.catalog.invalidate();
  }

  /**
   * A category's own photograph — what the rail and the section heading show once it exists.
   *
   * Squared like a product shot, because the rail medallion is a circle and a wide photo would
   * lose its subject to the crop. The drawn mark stays in the database untouched, so removing the
   * photo puts the drawing straight back rather than leaving a hole.
   */
  async setCategoryImage(categoryId: number, buf: Buffer, actor: AuthUser, ip: string): Promise<{ imageUrl: string }> {
    const c = await this.db('categories').where({ id: categoryId }).first('id', 'slug', 'image_url');
    if (!c) throw notFound();
    const stored = await this.images.storeProductImage(buf, `cat-${c.slug}`, 'categories');
    // Both sizes: the rail draws it at 70 px, the category page heading at 44 px. Serving the
    // 600 px file to a 70 px circle is most of a home page's weight on a 3G phone.
    await this.db('categories').where({ id: categoryId }).update({ image_url: stored.url, image_url_sm: stored.urlSm });
    if (c.image_url) await this.images.removeByUrl(c.image_url); // no orphan files on re-upload
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'category.image', entityType: 'category', entityId: categoryId, before: { image_url: c.image_url }, after: { image_url: stored.url }, ip });
    this.catalog.invalidate();
    return { imageUrl: stored.url };
  }

  async removeCategoryImage(categoryId: number, actor: AuthUser, ip: string): Promise<void> {
    const c = await this.db('categories').where({ id: categoryId }).first('id', 'image_url');
    if (!c) throw notFound();
    await this.db('categories').where({ id: categoryId }).update({ image_url: null, image_url_sm: null });
    if (c.image_url) await this.images.removeByUrl(c.image_url);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'category.image_remove', entityType: 'category', entityId: categoryId, before: { image_url: c.image_url }, ip });
    this.catalog.invalidate();
  }

  // ── categories / suppliers / banners / synonyms (small CRUDs) ──
  async listCategories(): Promise<unknown[]> {
    return this.db('categories as c')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .orderByRaw('COALESCE(pc.sort_order, c.sort_order), COALESCE(pc.id, c.id), c.parent_id IS NOT NULL, c.sort_order, c.id')
      .select('c.*', 'pc.name as parent_name')
      .select(this.db.raw('(SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count'))
      .select(this.db.raw('(SELECT COUNT(*) FROM categories k WHERE k.parent_id = c.id) AS child_count'));
  }

  /**
   * "Remove" a category. Empty (no products, no sub-categories) → really deleted. Otherwise it is
   * switched OFF instead, so no product or order history is orphaned; the admin sees which happened.
   */
  /** A53 / C61 — COD, delivery time and opening hours for one category or product (audited). */
  async saveItemRules(
    table: 'categories' | 'products',
    id: number,
    b: { codEnabled?: boolean | null; buyEnabled?: boolean; etaMinutes?: number | null; openTime?: string | null; closeTime?: string | null; daysMask?: number | null },
    actor: AuthUser,
    ip: string,
  ): Promise<{ ok: true }> {
    const cols = ['cod_enabled', 'eta_minutes', 'open_time', 'close_time', 'days_mask', ...(table === 'products' ? ['buy_enabled'] : [])];
    const before = await this.db(table).where({ id }).first(cols);
    if (!before) throw notFound();
    const row: Record<string, unknown> = {};
    if (b.codEnabled !== undefined) row.cod_enabled = b.codEnabled === null ? null : b.codEnabled ? 1 : 0;
    if (b.buyEnabled !== undefined && table === 'products') row.buy_enabled = b.buyEnabled ? 1 : 0;
    if (b.etaMinutes !== undefined) row.eta_minutes = b.etaMinutes;
    if (b.openTime !== undefined) row.open_time = b.openTime === null ? null : `${b.openTime}:00`;
    if (b.closeTime !== undefined) row.close_time = b.closeTime === null ? null : `${b.closeTime}:00`;
    if (b.daysMask !== undefined) row.days_mask = b.daysMask;
    if (!Object.keys(row).length) return { ok: true };
    await this.db.transaction(async (trx) => {
      await trx(table).where({ id }).update(row);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: `${table === 'categories' ? 'category' : 'product'}.rules`, entityType: table === 'categories' ? 'category' : 'product', entityId: String(id), before, after: row, ip }, trx);
    });
    this.catalog.invalidate();
    return { ok: true };
  }

  async removeCategory(id: number, actor: AuthUser, ip: string): Promise<{ deleted: boolean; deactivated: boolean }> {
    const c = await this.db('categories').where({ id }).first('id', 'name', 'slug', 'is_active', 'feature_key');
    if (!c) throw notFound();
    const [{ n }] = (await this.db('products').where({ category_id: id }).count({ n: '*' })) as { n: number }[];
    const [{ k }] = (await this.db('categories').where({ parent_id: id }).count({ k: '*' })) as { k: number }[];
    const hard = Number(n) === 0 && Number(k) === 0 && !c.feature_key; // a feature's category is only switched off
    if (hard) await this.db('categories').where({ id }).delete();
    else await this.db('categories').where({ id }).update({ is_active: 0 });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: hard ? 'category.delete' : 'category.deactivate', entityType: 'category', entityId: id, before: c, after: { products: Number(n), children: Number(k) }, ip });
    this.catalog.invalidate();
    return { deleted: hard, deactivated: !hard };
  }
  async saveCategory(id: number | null, b: { name: string; nameHi?: string; parentId?: number | null; vertical: string; itemType: 'PRODUCT' | 'SERVICE'; sortOrder?: number; isActive?: boolean; seoTitle?: string; seoDescription?: string; introHtml?: string; icon?: string; workerBooking?: boolean; doctorBooking?: boolean; joinRole?: string | null; appSwitch?: string | null }, actor: AuthUser, ip: string): Promise<{ id: number }> {
    if (id && b.parentId === id) throw conflict('श्रेणी अपनी ही उप-श्रेणी नहीं हो सकती', undefined, 'A category cannot be its own parent');
    const row = { name: b.name, name_hi: b.nameHi ?? null, parent_id: b.parentId ?? null, vertical: b.vertical, item_type: b.itemType, sort_order: b.sortOrder ?? 0, is_active: b.isActive === false ? 0 : 1, seo_title: b.seoTitle ?? null, seo_description: b.seoDescription ?? null, intro_html: b.introHtml ? sanitizeHtml(b.introHtml) : null, icon: b.icon ?? null } as Record<string, unknown>;
    // v2 P9c-2 — only when the form sends it (an older form must not switch it off); goods categories never
    if (b.workerBooking !== undefined || b.itemType !== 'SERVICE') row.worker_booking = b.itemType === 'SERVICE' && b.workerBooking ? 1 : 0;
    // v2 P9d-1 — the doctors' door (and, in P9d-2, where consultations are booked)
    if (b.doctorBooking !== undefined || b.itemType !== 'SERVICE') row.doctor_booking = b.itemType === 'SERVICE' && b.doctorBooking ? 1 : 0;
    if (b.joinRole !== undefined) row.join_role = b.joinRole;
    if (b.appSwitch !== undefined) row.app_switch = b.appSwitch;
    if (b.parentId && (await this.db('categories').where({ id: b.parentId }).whereNotNull('feature_key').first('id'))) throw conflict('यह श्रेणी अपना अलग पेज खोलती है — इसके अंदर उप-श्रेणी नहीं बन सकती', undefined, 'This category opens its own page — it cannot hold sub-categories');
    // v2 P12c — a feature's category stays what it is: top level, no goods, no bookings of its own
    if (id && (await this.db('categories').where({ id }).whereNotNull('feature_key').first('id'))) Object.assign(row, { parent_id: null, vertical: 'SERVICE', item_type: 'SERVICE', worker_booking: 0, doctor_booking: 0 });
    let rid = id;
    if (id) await this.db('categories').where({ id }).update(row);
    else {
      let slug = slugify(b.name) || `category-${Date.now().toString(36)}`;
      if (await this.db('categories').where({ slug }).first('id')) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
      [rid] = await this.db('categories').insert({ ...row, slug });
    }
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: id ? 'category.update' : 'category.create', entityType: 'category', entityId: rid as number, after: row, ip });
    this.catalog.invalidate();
    return { id: rid as number };
  }
  async listSuppliers(): Promise<unknown[]> {
    return this.db('suppliers as s').leftJoin('villages as v', 'v.id', 's.village_id').orderBy('s.name').select('s.*', 'v.name_hi as villageName');
  }
  async saveSupplier(id: number | null, b: Record<string, unknown>, actor: AuthUser, ip: string): Promise<{ id: number }> {
    const row = {
      name: b.name, name_hi: b.nameHi ?? null, type: b.type ?? 'SHOP', contact_person: b.contactPerson ?? null, phone: b.phone ? `91${String(b.phone)}` : null,
      village_id: b.villageId ?? null, address_line: b.addressLine ?? null, gstin: b.gstin ?? null, fssai_license: b.fssaiLicense ?? null, fssai_expiry: b.fssaiExpiry ?? null,
      show_on_product: b.showOnProduct === false ? 0 : 1, is_active: b.isActive === false ? 0 : 1, notes: b.notes ?? null,
    };
    let rid = id;
    if (id) await this.db('suppliers').where({ id }).update(row);
    else [rid] = await this.db('suppliers').insert(row);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: id ? 'supplier.update' : 'supplier.create', entityType: 'supplier', entityId: rid as number, after: row, ip });
    this.catalog.invalidate();
    return { id: rid as number };
  }
  async listSynonyms(): Promise<unknown[]> {
    return this.db('search_synonyms').orderBy('term');
  }
  async saveSynonym(term: string, mapsTo: string): Promise<void> {
    await this.db.raw('INSERT INTO search_synonyms (term, maps_to, is_active) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE maps_to = VALUES(maps_to), is_active = 1', [term.toLowerCase().trim(), mapsTo.trim()]);
    this.catalog.invalidate();
  }
  async removeBanner(id: number, actor: AuthUser, ip: string): Promise<void> {
    const b = await this.db('banners').where({ id }).first('id', 'title', 'image_url');
    if (!b) throw notFound();
    await this.db('banners').where({ id }).delete();
    if (b.image_url) await this.images.removeByUrl(b.image_url).catch(() => undefined);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'banner.delete', entityType: 'banner', entityId: id, before: b, ip });
    this.catalog.invalidate();
  }
  async listBanners(): Promise<unknown[]> {
    return this.db('banners').orderBy('position').orderBy('sort_order');
  }
  async saveBanner(id: number | null, b: { title: string; subtitle?: string; linkUrl?: string; position?: string; sortOrder?: number; isActive?: boolean; startsAt?: string | null; endsAt?: string | null }, image: Buffer | null): Promise<{ id: number }> {
    const row: Record<string, unknown> = { title: b.title, subtitle: b.subtitle ?? null, link_url: b.linkUrl ?? null, position: b.position ?? 'HOME_TOP', sort_order: b.sortOrder ?? 0, is_active: b.isActive === false ? 0 : 1, starts_at: b.startsAt ?? null, ends_at: b.endsAt ?? null };
    if (image) {
      const stored = await this.images.storeProductImage(image, slugify(b.title) || 'banner', 'banners');
      row.image_url = stored.urlLg;
      row.image_url_sm = stored.urlSm;
    }
    let rid = id;
    if (id) await this.db('banners').where({ id }).update(row);
    else [rid] = await this.db('banners').insert(row);
    this.catalog.invalidate();
    return { id: rid as number };
  }
}
