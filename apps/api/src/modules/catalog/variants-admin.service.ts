import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { AppError, notFound } from '../../common/errors';
import { AuditService } from '../audit/audit.service';
import { AdminCatalogService } from './admin-catalog.service';
import { CatalogService } from './catalog.service';
import { assertDistinctPack, type NamedPack } from './pack-names';
import type { AuthUser } from '../../common/types';

export interface VariantInput {
  labelHi?: string | null;
  labelEn?: string | null;
  unit: string;
  unitValue: string;
  price: string;
  stockQty: number;
  sku?: string | null;
  sortOrder?: number;
}

export type BasePackInput = Partial<Pick<VariantInput, 'labelHi' | 'labelEn' | 'unit' | 'unitValue' | 'price' | 'stockQty'>>;
/**
 * P3b (A36, C85) — the packs of a product. The product row is the base pack; `product_variants` holds the others. Since C307 each
 * one, the base too, has its own name, size, price and stock, all changed from the same place. A pack is never hard-deleted: old
 * orders and carts point at it, so "remove" switches it off (is_active = 0).
 */
@Injectable()
export class VariantsAdminService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly products: AdminCatalogService,
  ) {}

  async list(productId: number): Promise<unknown> {
    const p = await this.db('products').where({ id: productId }).first('id', 'unit', 'unit_value', 'pack_label_hi', 'pack_label_en', 'price', 'stock_qty', 'item_type');
    if (!p) throw notFound();
    const rows = (await this.db('product_variants').where({ product_id: productId }).orderBy('is_active', 'desc').orderBy('sort_order').orderBy('unit_value').orderBy('id')) as Record<string, unknown>[];
    return {
      base: { labelHi: p.pack_label_hi ?? null, labelEn: p.pack_label_en ?? null, unit: p.unit, unitValue: String(p.unit_value), price: String(p.price), stockQty: Number(p.stock_qty), itemType: p.item_type },
      variants: rows.map(view),
    };
  }

  async create(productId: number, input: VariantInput, actor: AuthUser, ip: string): Promise<unknown> {
    const p = await this.db('products').where({ id: productId }).first('id', 'item_type');
    if (!p) throw notFound();
    if (p.item_type !== 'PRODUCT') throw new AppError('BUSINESS_RULE', { reason: 'सेवा के पैक नहीं होते', reasonEn: 'Services have no pack sizes' });
    await assertDistinctPack(this.db, productId, { id: 0, label_hi: input.labelHi ?? null, label_en: input.labelEn ?? null, unit: input.unit, unit_value: input.unitValue });
    const [id] = await this.db('product_variants').insert({
      product_id: productId,
      label_hi: input.labelHi?.trim() || null,
      label_en: input.labelEn?.trim() || null,
      unit: input.unit,
      unit_value: input.unitValue,
      price: input.price,
      stock_qty: input.stockQty,
      sku: input.sku?.trim() || null,
      sort_order: input.sortOrder ?? 0,
      created_by: actor.id,
    });
    if (input.stockQty > 0) {
      await this.db('inventory_logs').insert({ product_id: productId, variant_id: id, change_qty: input.stockQty, qty_after: input.stockQty, reason: 'RESTOCK', reference: `variant:${id}`, actor_id: actor.id });
    }
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'variant.create', entityType: 'product', entityId: productId, after: { variantId: id, labelHi: input.labelHi ?? null, labelEn: input.labelEn ?? null, unit: input.unit, unitValue: input.unitValue, price: input.price, stockQty: input.stockQty }, ip });
    this.catalog.invalidate();
    return this.one(id);
  }

  /** C307 — the base pack, from the same form as the others. Price and stock keep their own permissions, logs and "back in stock" news. */
  async updateBase(productId: number, input: BasePackInput, actor: AuthUser, ip: string, may: { price: boolean; stock: boolean }): Promise<unknown> {
    const before = await this.db('products').where({ id: productId }).first('unit', 'unit_value', 'pack_label_hi', 'pack_label_en', 'price', 'stock_qty', 'item_type');
    if (!before) throw notFound();
    if (before.item_type !== 'PRODUCT') throw new AppError('BUSINESS_RULE', { reason: 'सेवा के पैक नहीं होते', reasonEn: 'Services have no pack sizes' });
    const priceTo = input.price !== undefined && Number(input.price) !== Number(before.price) ? input.price : null;
    const stockTo = input.stockQty !== undefined && input.stockQty !== Number(before.stock_qty) ? input.stockQty : null;
    if ((priceTo !== null && !may.price) || (stockTo !== null && !may.stock)) throw new AppError('FORBIDDEN');
    const patch: Record<string, unknown> = {};
    if (input.labelHi !== undefined) patch.pack_label_hi = input.labelHi?.trim() || null;
    if (input.labelEn !== undefined) patch.pack_label_en = input.labelEn?.trim() || null;
    if (input.unit !== undefined) patch.unit = input.unit;
    if (input.unitValue !== undefined) patch.unit_value = input.unitValue;
    const next = { ...before, ...patch };
    await assertDistinctPack(this.db, productId, { id: null, label_hi: next.pack_label_hi, label_en: next.pack_label_en, unit: next.unit, unit_value: next.unit_value });
    if (Object.keys(patch).length) {
      await this.db('products').where({ id: productId }).update(patch);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'product.base_pack', entityType: 'product', entityId: productId, before: Object.fromEntries(Object.keys(patch).map((k) => [k, before[k]])), after: patch, ip });
    }
    if (priceTo !== null) await this.products.changePrice(productId, priceTo, undefined, actor, ip);
    if (stockTo !== null) await this.products.changeStock(productId, { set: stockTo, reason: 'MANUAL' }, actor, ip);
    this.catalog.invalidate();
    return this.list(productId);
  }

  /** Price needs `canPrice` (products.price_change), like the product's own price. */
  async update(id: number, input: Partial<VariantInput> & { isActive?: boolean }, actor: AuthUser, ip: string, canPrice: boolean): Promise<unknown> {
    const before = await this.db('product_variants').where({ id }).first();
    if (!before) throw notFound();
    const patch: Record<string, unknown> = {};
    if (input.price !== undefined && input.price !== String(before.price)) {
      if (!canPrice) throw new AppError('FORBIDDEN');
      patch.price = input.price;
    }
    if (input.labelHi !== undefined) patch.label_hi = input.labelHi?.trim() || null;
    if (input.labelEn !== undefined) patch.label_en = input.labelEn?.trim() || null;
    if (input.unit !== undefined) patch.unit = input.unit;
    if (input.unitValue !== undefined) patch.unit_value = input.unitValue;
    if (input.sku !== undefined) patch.sku = input.sku?.trim() || null;
    if (input.sortOrder !== undefined) patch.sort_order = input.sortOrder;
    if (input.isActive !== undefined) patch.is_active = input.isActive ? 1 : 0;
    if (input.stockQty !== undefined && input.stockQty !== Number(before.stock_qty)) patch.stock_qty = input.stockQty;
    if (!Object.keys(patch).length) return view(before);
    const next = { ...before, ...patch } as NamedPack & { is_active: number };
    if (Number(next.is_active) === 1 && ['label_hi', 'label_en', 'unit', 'unit_value', 'is_active'].some((k) => k in patch)) await assertDistinctPack(this.db, Number(before.product_id), next);
    await this.db.transaction(async (trx) => {
      await trx('product_variants').where({ id }).update(patch);
      if (patch.stock_qty !== undefined) {
        await trx('inventory_logs').insert({ product_id: before.product_id, variant_id: id, change_qty: Number(patch.stock_qty) - Number(before.stock_qty), qty_after: Number(patch.stock_qty), reason: 'MANUAL', reference: `variant:${id}`, actor_id: actor.id });
      }
    });
    const action = patch.price !== undefined ? 'variant.price_change' : patch.is_active === 0 ? 'variant.remove' : patch.is_active === 1 ? 'variant.restore' : 'variant.update';
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action, entityType: 'product', entityId: Number(before.product_id), before: Object.fromEntries(Object.keys(patch).map((k) => [k, before[k]])), after: { variantId: id, ...patch }, ip });
    this.catalog.invalidate();
    return this.one(id);
  }

  private async one(id: number): Promise<unknown> {
    return view((await this.db('product_variants').where({ id }).first()) as Record<string, unknown>);
  }
}

function view(v: Record<string, unknown>): Record<string, unknown> {
  return {
    id: Number(v.id),
    productId: Number(v.product_id),
    labelHi: v.label_hi ?? null,
    labelEn: v.label_en ?? null,
    unit: v.unit,
    unitValue: String(v.unit_value),
    price: String(v.price),
    stockQty: Number(v.stock_qty),
    sku: v.sku ?? null,
    sortOrder: Number(v.sort_order),
    isActive: Number(v.is_active) === 1,
  };
}
