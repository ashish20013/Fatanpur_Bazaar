import type { Knex } from 'knex';
import { AppError } from '../../common/errors';
import { unitLabel } from './product-mapper';

/** One pack of a product; `id` null = the base pack (the product row). */
export interface NamedPack {
  id: number | null;
  label_hi: string | null;
  label_en: string | null;
  unit: string;
  unit_value: string | number;
  price: string;
}

const low = (s: string | null | undefined): string => (s ?? '').trim().toLowerCase();

/**
 * C307 — two packs of one size are fine when their names tell them apart ("1 packet" for ₹10, "Big packet" for ₹20). Without
 * that the customer, the packer and the rider would all read the same words for two different things.
 */
export async function assertDistinctPack(db: Knex, productId: number, me: Omit<NamedPack, 'price'>): Promise<void> {
  const p = (await db('products').where({ id: productId }).first('pack_label_hi as label_hi', 'pack_label_en as label_en', 'unit', 'unit_value', 'price')) as Omit<NamedPack, 'id'>;
  const others = (await db('product_variants').where({ product_id: productId, is_active: 1 }).select('id', 'label_hi', 'label_en', 'unit', 'unit_value', 'price')) as NamedPack[];
  const names = (v: Pick<NamedPack, 'label_hi' | 'label_en'>): string[] => [low(v.label_hi), low(v.label_en)].filter(Boolean);
  const mine = names(me);
  for (const o of [{ ...p, id: null }, ...others]) {
    const size = unitLabel(o.unit, o.unit_value); // "packet" and "pack" read the same, so they are the same size
    if (o.id === me.id || low(size) !== low(unitLabel(me.unit, me.unit_value))) continue;
    if (!mine.length && (me.id !== null || !names(o).length)) {
      throw new AppError('BUSINESS_RULE', { reason: `${size} का पैक पहले से है (₹${Number(o.price)})। इस पैक को अलग नाम दें, जैसे "बड़ा पैकेट" या "मसाला"`, reasonEn: `There is already a pack of this size (${Number(o.unit_value)} ${o.unit}, ₹${Number(o.price)}). Give this one its own name, e.g. "Big packet" or "Masala"` }, { field: 'labelHi' });
    }
    if (names(o).some((n) => mine.includes(n))) {
      throw new AppError('BUSINESS_RULE', { reason: `इसी नाम और साइज़ का पैक पहले से है (₹${Number(o.price)}) — नाम बदलें`, reasonEn: `A pack with this name and size already exists (₹${Number(o.price)}) — change the name` }, { field: 'labelHi' });
    }
  }
}
