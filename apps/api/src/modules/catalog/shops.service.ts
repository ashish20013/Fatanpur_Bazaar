import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { ShopCard } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { notFound } from '../../common/errors';
import { CatalogService } from './catalog.service';

/**
 * v2 P3d — the shops a customer can buy from (A37 "Shopping by दुकान", dukan patti).
 * A shop is listed while it is ACTIVE and has goods, or a shopkeeper of its own who was accepted (C313: then its page says the goods
 * are coming). Medical stores and test centres have pages of their own and are not in this list. Public data only:
 * name, village, rating, item count — never a phone number, street address or pin (MASTER §2, §11.13).
 */
@Injectable()
export class ShopsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(CACHE) private readonly cache: ICacheProvider,
    private readonly catalog: CatalogService,
  ) {}

  list(): Promise<ShopCard[]> {
    return this.cache.wrap('catalog:shops', 5 * 60_000, async () => {
      const rows = (await this.db('sellers as s')
        .leftJoin('villages as v', 'v.id', 's.village_id')
        .where('s.status', 'ACTIVE')
        .whereNotExists(this.db('med_stores as m').whereRaw('m.seller_id = s.id'))
        .whereNotExists(this.db('care_centres as x').whereRaw('x.seller_id = s.id'))
        .orderBy('s.is_default', 'desc')
        .orderBy('s.id')
        .limit(100)
        .select('s.id', 's.slug', 's.name', 's.name_hi', 's.is_default', 's.rating_avg', 's.rating_count', 's.user_id', 'v.name as village', 'v.name_hi as village_hi')) as Record<string, unknown>[];
      const out: (ShopCard & { id: number })[] = [];
      for (const r of rows) {
        const isDefault = Number(r.is_default) === 1;
        const { total } = await this.catalog.listProducts({ shop: { id: Number(r.id), isDefault } }, 1, 1);
        if (!total && !r.user_id) continue;
        out.push({
          id: Number(r.id),
          slug: String(r.slug),
          name: String(r.name),
          nameHi: (r.name_hi as string | null) ?? null,
          village: (r.village as string | null) ?? null,
          villageHi: (r.village_hi as string | null) ?? null,
          isDefault,
          ratingAvg: String(r.rating_avg ?? '0.00'),
          ratingCount: Number(r.rating_count ?? 0),
          itemCount: total,
        });
      }
      // default shop first, then the shops with the most to sell
      out.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.itemCount - a.itemCount);
      return out;
    }) as Promise<ShopCard[]>;
  }

  /** The public card (no id). */
  async publicList(): Promise<ShopCard[]> {
    return (await this.list()).map((s) => {
      const { id: _id, ...card } = s as ShopCard & { id?: number };
      void _id;
      return card;
    });
  }

  /** For a shop page and the `?shop=` filter. Paused, archived or empty shop → 404. */
  async bySlug(slug: string): Promise<{ id: number; isDefault: boolean; card: ShopCard }> {
    const s = (await this.list()).find((x) => x.slug === slug) as (ShopCard & { id: number }) | undefined;
    if (!s) throw notFound();
    const { id, ...card } = s;
    return { id, isDefault: s.isDefault, card };
  }
}
