import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { AppError } from '../../common/errors';

export interface SlotRow {
  id: number;
  slot_set_id: number;
  label_hi: string;
  label_en: string;
  min_minutes: number;
  max_minutes: number;
  fee: string | null;
  is_default: number;
  requires_admin: number;
}

export interface SlotChoice {
  options: SlotRow[];
  chosen: SlotRow;
}

/**
 * v2 P5a — delivery slots (A38) and category slot sets (A54).
 *
 * Which slots a cart may use:
 *  1. every item's set = its category's set → its parent category's set → the default ("standard") set;
 *  2. one set for the whole cart — the SLOWEST one wins (a cart with building material is a building-
 *     material delivery: nobody can promise 30 minutes for a load of cement);
 *  3. a slot is offered only if it can be kept: its end is not earlier than the cart's own time (the
 *     village's minimum time and every item's own time, A30 / A53). If nothing fits, the slowest slot.
 * The customer's pick must be one of those, checked again when the order is placed.
 */
@Injectable()
export class SlotsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(CACHE) private readonly cache: ICacheProvider,
  ) {}

  /** All active slots by set, plus the default set id — 60 s cache (admin edits clear it). */
  // ⚠️ `trx` when called inside the order's transaction: a second pool connection there can starve
  // the pool under load (ten orders at once, each holding one and waiting for another).
  private all(trx?: Knex.Transaction): Promise<{ defaultSet: number | null; bySet: Record<number, SlotRow[]> }> {
    const conn = trx ?? this.db;
    return this.cache.wrap('delivery:slots', 60_000, async () => {
      const def = await conn('slot_sets').where({ is_default: 1 }).first('id');
      const rows = (await conn('delivery_slots').where({ is_active: 1 }).orderBy('slot_set_id').orderBy('sort_order').orderBy('id')
        .select('id', 'slot_set_id', 'label_hi', 'label_en', 'min_minutes', 'max_minutes', 'fee', 'is_default', 'requires_admin')) as SlotRow[];
      const bySet: Record<number, SlotRow[]> = {};
      for (const r of rows) (bySet[r.slot_set_id] ??= []).push({ ...r, fee: r.fee === null ? null : String(r.fee) });
      return { defaultSet: def ? Number(def.id) : null, bySet };
    });
  }

  async choose(itemSetIds: (number | null)[], floorMinutes: number, wanted: number | null | undefined, trx?: Knex.Transaction): Promise<SlotChoice | null> {
    const { defaultSet, bySet } = await this.all(trx);
    const sets = [...new Set(itemSetIds.map((s) => (s && bySet[s]?.length ? s : defaultSet)).filter((s): s is number => s !== null && !!bySet[s]?.length))];
    if (!sets.length) {
      if (wanted) throw new AppError('SLOT_UNAVAILABLE');
      return null; // no slots configured at all: the order works as before (ETA only)
    }
    // the slowest set: the one whose fastest slot ends latest
    const fastestEnd = (s: number): number => Math.min(...bySet[s].map((x) => Number(x.max_minutes)));
    const set = sets.reduce((a, b) => (fastestEnd(b) > fastestEnd(a) ? b : a));
    const inSet = bySet[set];
    let options = inSet.filter((x) => Number(x.max_minutes) >= floorMinutes);
    if (!options.length) options = [inSet.reduce((a, b) => (Number(b.max_minutes) > Number(a.max_minutes) ? b : a))];
    let chosen: SlotRow | undefined;
    if (wanted) {
      chosen = options.find((x) => x.id === wanted);
      if (!chosen) throw new AppError('SLOT_UNAVAILABLE');
    }
    chosen ??= options.find((x) => Number(x.is_default) === 1) ?? options[0];
    return { options, chosen };
  }

  clear(): void {
    this.cache.delPrefix('delivery:');
  }
}
