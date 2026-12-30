import type { Knex } from 'knex';

/** What a `sellers` row is. One person may own one of each (C292); a test centre and a hospital share one desk, so they are one kind. */
export type ShopKind = 'SHOP' | 'MED' | 'CARE';

export async function kindOfShop(conn: Knex | Knex.Transaction, sellerId: number): Promise<ShopKind> {
  if (await conn('med_stores').where({ seller_id: sellerId }).first('seller_id')) return 'MED';
  return (await conn('care_centres').where({ seller_id: sellerId }).first('seller_id')) ? 'CARE' : 'SHOP';
}

/** The shop behind the seller's desk: his ordinary shop, or his only one when that is a medical store or a centre. */
export async function deskShop(conn: Knex | Knex.Transaction, userId: number): Promise<{ id: number; name: string; status: string } | undefined> {
  const s = (await conn('sellers as s')
    .where({ 's.user_id': userId })
    .whereNot('s.status', 'ARCHIVED')
    .orderByRaw('EXISTS (SELECT 1 FROM med_stores m WHERE m.seller_id = s.id) + EXISTS (SELECT 1 FROM care_centres c WHERE c.seller_id = s.id), s.id')
    .first('s.id', 's.name', 's.status')) as { id: number; name: string; status: string } | undefined;
  return s && { ...s, id: Number(s.id) };
}
