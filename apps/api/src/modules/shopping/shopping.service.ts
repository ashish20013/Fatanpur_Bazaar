import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { ListLine, ListOption, ListParse } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { notFound } from '../../common/errors';
import { Log } from '../../common/logger';
import { buildIndex, choosePack, parseList, tooMuch, type GoodsIndex, type Pack, type ParsedLine } from '../../domain/list-parser';
import { CatalogService } from '../catalog/catalog.service';
import { ComplianceService } from '../catalog/compliance.service';
import { cardBase, packUnit } from '../catalog/product-mapper';
import { SettingsService } from '../settings/settings.service';

const BULK_MAX = 100_000;

interface Row {
  id: number;
  name: string;
  name_hi: string | null;
  search_text: string | null;
  sold_count: number;
  max_qty_per_order: number;
  unit: string;
  unit_value: string;
}
interface VariantRow {
  id: number;
  product_id: number;
  unit: string;
  unit_value: string;
  label_hi: string | null;
  label_en: string | null;
  price: string;
}

/**
 * v2 P11b (C167, A45) — reads a spoken or typed list. The text is not stored and not logged; only a word that matched
 * nothing goes, without the person, to the same "what to stock next" list the search box fills.
 * Prescription medicines are never matched here: they need a prescription, not a sentence.
 */
@Injectable()
export class ShoppingService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(CACHE) private readonly cache: ICacheProvider,
    private readonly catalog: CatalogService,
    private readonly compliance: ComplianceService,
    private readonly settings: SettingsService,
  ) {}

  private index(): Promise<{ ix: GoodsIndex; facts: Map<number, { max: number; unit: string; unitValue: number }> }> {
    return this.cache.wrap('catalog:list-index', 60_000, async () => {
      const [rows, syn] = await Promise.all([
        cardBase(this.db, await this.compliance.sqlVerticals())
          .where({ 'p.item_type': 'PRODUCT', 'p.prescription_required': 0, 'p.buy_enabled': 1 })
          .select('p.id', 'p.name', 'p.name_hi', 'p.search_text', 'p.sold_count', 'p.max_qty_per_order', 'p.unit', 'p.unit_value') as unknown as Promise<Row[]>,
        this.db('search_synonyms').where({ is_active: 1 }).select('term', 'maps_to') as unknown as Promise<{ term: string; maps_to: string }[]>,
      ]);
      return {
        ix: buildIndex(
          rows.map((r) => ({ id: Number(r.id), name: r.name, nameHi: r.name_hi, searchText: r.search_text ?? '', sold: Number(r.sold_count) })),
          new Map(syn.map((s) => [s.term.toLowerCase(), s.maps_to])),
        ),
        facts: new Map(rows.map((r) => [Number(r.id), { max: Number(r.max_qty_per_order), unit: r.unit, unitValue: Number(r.unit_value) }])),
      };
    });
  }

  /** `bulk` (P11d): goods for a wedding are bought for the day, so today's stock and the per-order limit do not count. */
  async parse(text: string, bulk = false): Promise<ListParse> {
    if (!(await this.settings.feature(bulk ? 'bulk_order' : 'list_shopping'))) throw notFound();
    const { ix, facts } = await this.index();
    const parsed = parseList(text, ix);
    const ids = [...new Set(parsed.flatMap((l) => l.ids))];
    if (!ids.length) {
      this.remember(parsed);
      return { lines: parsed.map((l) => ({ asked: l.asked, match: 'NONE', options: [] })) };
    }
    const [{ items }, variants] = await Promise.all([
      this.catalog.listProducts({ ids, includeOutOfStock: true }, 1, ids.length),
      this.db('product_variants').whereIn('product_id', ids).where({ is_active: 1 }).where('stock_qty', '>', 0).orderBy('sort_order').select('id', 'product_id', 'unit', 'unit_value', 'label_hi', 'label_en', 'price') as unknown as Promise<VariantRow[]>,
    ]);
    const cards = new Map(items.map((c) => [c.id, c]));
    const lines = parsed.map((l): ListLine => {
      const made = l.ids.flatMap((id): { o: ListOption; big: boolean }[] => {
        const c = cards.get(id);
        const f = facts.get(id);
        if (!c || !f) return [];
        const vs = variants.filter((v) => Number(v.product_id) === id);
        const packs: Pack[] = [{ variantId: null, unit: f.unit, unitValue: f.unitValue }, ...vs.map((v) => ({ variantId: Number(v.id), unit: v.unit, unitValue: Number(v.unit_value) }))];
        const pick = choosePack(l.qty, packs);
        const v = vs.find((x) => Number(x.id) === pick.pack.variantId);
        const most = bulk ? BULK_MAX : Math.max(1, f.max);
        return [
          {
            big: tooMuch(l.qty, pick),
            o: {
              productId: id,
              variantId: pick.pack.variantId,
              offerId: v ? null : (c.offerId ?? null),
              name: c.name,
              nameHi: c.nameHi,
              pack: v ? packUnit({ unit: v.unit, unit_value: v.unit_value, label: v.label_hi || v.label_en }) : c.unit,
              price: v?.price ?? c.price,
              quantity: Math.min(pick.count, most),
              approx: pick.approx || pick.count > most,
              max: most,
              inStock: bulk || Boolean(v) || c.inStock,
              image: c.image?.urlSm ?? c.image?.url ?? null,
              icon: c.icon,
              family: c.family,
            },
          },
        ];
      });
      const options = made.map((x) => x.o).sort((a, b) => Number(b.inStock) - Number(a.inStock));
      if (!options.length) return { asked: l.asked, match: 'NONE', options: [] };
      return { asked: l.asked, match: l.match === 'SURE' && !made[0]!.big && options[0]!.inStock ? 'SURE' : 'ASK', options };
    });
    this.remember(parsed);
    return { lines };
  }

  private remember(lines: readonly ParsedLine[]): void {
    const rows = lines.filter((l) => l.match === 'NONE' && l.asked.length > 2).slice(0, 10).map((l) => ({ query: l.asked.slice(0, 60), results_count: 0, user_id: null }));
    if (rows.length) void this.db('search_logs').insert(rows).catch((e) => Log.warn('shopping.log_failed', { err: String(e) }));
  }
}
