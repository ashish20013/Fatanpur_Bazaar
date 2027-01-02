import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { FeatureKey, RateBoardSummary, RateBoardView, RateItemView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { notFound } from '../../common/errors';
import { istDate } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';

type BoardRow = { id: number; slug: string; feature_key: string; name_hi: string; name_en: string; intro_hi: string | null; intro_en: string | null };
type ItemRow = {
  id: number;
  board_id: number;
  name_hi: string;
  name_en: string;
  unit_hi: string;
  unit_en: string;
  rate: string | null;
  rate_date: string | Date | null;
  note_hi: string | null;
  sort_order: number;
  is_active: number;
};
export type ItemInput = { nameHi: string; nameEn: string; unitHi: string; unitEn: string; noteHi?: string | null; sortOrder?: number; isActive?: boolean };

const day = (d: string | Date | null): string | null => (d === null || d === undefined ? null : typeof d === 'string' ? d.slice(0, 10) : istDate(d));

/**
 * v2 P9a (C152) — rate boards. The admin or a supervisor (rates.manage) types today's rates on one screen; every change
 * lands in the append-only `rate_history` and the audit log. No outside price feed (MASTER §1.7). A board whose feature
 * flag is off is 404 to the public but stays editable, so the owner can fill it before switching it on.
 */
@Injectable()
export class RatesService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  private async on(b: BoardRow): Promise<boolean> {
    return this.settings.feature(b.feature_key as FeatureKey);
  }

  private async view(b: BoardRow, items: ItemRow[], enabled?: boolean): Promise<RateBoardView> {
    const ids = items.map((i) => i.id);
    const since = istDate(new Date(Date.now() - 13 * 86_400_000));
    const hist = ids.length
      ? await this.db('rate_history').whereIn('item_id', ids).where('rate_date', '>=', since).orderBy([{ column: 'rate_date' }, { column: 'id' }]).select('item_id', 'rate', 'rate_date')
      : [];
    const trend = new Map<number, Map<string, string>>();
    for (const h of hist as { item_id: number; rate: string; rate_date: string | Date }[]) {
      const m = trend.get(h.item_id) ?? new Map<string, string>();
      m.set(day(h.rate_date)!, String(h.rate)); // the last change of a day wins
      trend.set(h.item_id, m);
    }
    const out: RateItemView[] = items.map((i) => ({
      id: i.id,
      nameHi: i.name_hi,
      nameEn: i.name_en,
      unitHi: i.unit_hi,
      unitEn: i.unit_en,
      rate: i.rate === null ? null : String(i.rate),
      rateDate: day(i.rate_date),
      noteHi: i.note_hi,
      trend: [...(trend.get(i.id) ?? new Map()).entries()].slice(-7).map(([date, rate]) => ({ date, rate })),
      isActive: !!Number(i.is_active),
      sortOrder: i.sort_order,
    }));
    const dates = out.map((i) => i.rateDate).filter((d): d is string => !!d).sort();
    return {
      id: b.id,
      slug: b.slug,
      featureKey: b.feature_key,
      nameHi: b.name_hi,
      nameEn: b.name_en,
      introHi: b.intro_hi,
      introEn: b.intro_en,
      updatedOn: dates.length ? dates[dates.length - 1]! : null,
      items: out,
      ...(enabled === undefined ? {} : { enabled }),
    };
  }

  private items(boardIds: number[], activeOnly: boolean): Promise<ItemRow[]> {
    const q = this.db('rate_items').whereIn('board_id', boardIds).orderBy([{ column: 'sort_order' }, { column: 'id' }]);
    if (activeOnly) q.where({ is_active: 1 });
    return q.select('id', 'board_id', 'name_hi', 'name_en', 'unit_hi', 'unit_en', 'rate', 'rate_date', 'note_hi', 'sort_order', 'is_active');
  }

  /** Public: the boards that are switched on (home link, footer, sitemap). */
  async boards(): Promise<RateBoardSummary[]> {
    const rows = (await this.db('rate_boards').orderBy('sort_order').select('*')) as BoardRow[];
    const live: BoardRow[] = [];
    for (const b of rows) if (await this.on(b)) live.push(b);
    if (!live.length) return [];
    const latest = (await this.db('rate_items')
      .whereIn('board_id', live.map((b) => b.id))
      .where({ is_active: 1 })
      .groupBy('board_id')
      .select('board_id', this.db.raw('MAX(rate_date) AS d'))) as { board_id: number; d: string | Date | null }[];
    const by = new Map(latest.map((r) => [r.board_id, day(r.d)]));
    return live.map((b) => ({ slug: b.slug, nameHi: b.name_hi, nameEn: b.name_en, updatedOn: by.get(b.id) ?? null }));
  }

  /** Public: one board with today's list and the last 7 days. */
  async board(slug: string): Promise<RateBoardView> {
    const b = (await this.db('rate_boards').where({ slug }).first()) as BoardRow | undefined;
    if (!b || !(await this.on(b))) throw notFound();
    return this.view(b, await this.items([b.id], true));
  }

  /** Staff: every board (on or off) with every item, archived ones included. */
  async adminList(): Promise<RateBoardView[]> {
    const rows = (await this.db('rate_boards').orderBy('sort_order').select('*')) as BoardRow[];
    const all = rows.length ? await this.items(rows.map((b) => b.id), false) : [];
    const out: RateBoardView[] = [];
    for (const b of rows) out.push(await this.view(b, all.filter((i) => i.board_id === b.id), await this.on(b)));
    return out;
  }

  async addItem(boardId: number, input: ItemInput, actor: AuthUser, ip: string): Promise<{ id: number }> {
    const b = await this.db('rate_boards').where({ id: boardId }).first('id');
    if (!b) throw notFound();
    const max = (await this.db('rate_items').where({ board_id: boardId }).max('sort_order as m').first()) as { m: number | null } | undefined;
    const [id] = await this.db('rate_items').insert({
      board_id: boardId,
      name_hi: input.nameHi,
      name_en: input.nameEn,
      unit_hi: input.unitHi,
      unit_en: input.unitEn,
      note_hi: input.noteHi ?? null,
      sort_order: input.sortOrder ?? Number(max?.m ?? 0) + 10,
      is_active: input.isActive === false ? 0 : 1,
      updated_by: actor.id,
    });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'rates.item_add', entityType: 'rate_item', entityId: Number(id), after: input, ip });
    return { id: Number(id) };
  }

  async updateItem(id: number, input: Partial<ItemInput>, actor: AuthUser, ip: string): Promise<{ ok: true }> {
    const before = await this.db('rate_items').where({ id }).first();
    if (!before) throw notFound();
    const patch: Record<string, unknown> = { updated_by: actor.id };
    if (input.nameHi !== undefined) patch.name_hi = input.nameHi;
    if (input.nameEn !== undefined) patch.name_en = input.nameEn;
    if (input.unitHi !== undefined) patch.unit_hi = input.unitHi;
    if (input.unitEn !== undefined) patch.unit_en = input.unitEn;
    if (input.noteHi !== undefined) patch.note_hi = input.noteHi || null;
    if (input.sortOrder !== undefined) patch.sort_order = input.sortOrder;
    if (input.isActive !== undefined) patch.is_active = input.isActive ? 1 : 0;
    await this.db('rate_items').where({ id }).update(patch);
    await this.audit.log({
      actorId: actor.id,
      actorRole: actor.role,
      action: input.isActive === false ? 'rates.item_archive' : 'rates.item_edit',
      entityType: 'rate_item',
      entityId: id,
      before: { nameHi: before.name_hi, unitHi: before.unit_hi, isActive: !!Number(before.is_active) },
      after: input,
      ip,
    });
    return { ok: true };
  }

  /** "आज के भाव सेव करें": only changed rates are written; each one goes to history, one audit entry for the save. */
  async setRates(boardId: number, rows: { itemId: number; rate: string }[], actor: AuthUser, ip: string): Promise<{ changed: number; date: string }> {
    const today = istDate();
    return this.db.transaction(async (trx) => {
      const items = (await trx('rate_items').where({ board_id: boardId }).whereIn('id', rows.map((r) => r.itemId)).forUpdate().select('id', 'rate', 'rate_date')) as {
        id: number;
        rate: string | null;
        rate_date: string | Date | null;
      }[];
      if (items.length !== new Set(rows.map((r) => r.itemId)).size) throw notFound();
      const byId = new Map(items.map((i) => [i.id, i]));
      const before: Record<number, string | null> = {};
      const after: Record<number, string> = {};
      for (const r of rows) {
        const cur = byId.get(r.itemId)!;
        const next = Number(r.rate).toFixed(2);
        if (cur.rate !== null && Number(cur.rate).toFixed(2) === next && day(cur.rate_date) === today) continue;
        await trx('rate_items').where({ id: r.itemId }).update({ rate: next, rate_date: today, updated_by: actor.id });
        await trx('rate_history').insert({ item_id: r.itemId, rate: next, rate_date: today, changed_by: actor.id });
        before[r.itemId] = cur.rate === null ? null : String(cur.rate);
        after[r.itemId] = next;
      }
      const changed = Object.keys(after).length;
      if (changed) await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'rates.update', entityType: 'rate_board', entityId: boardId, before, after, ip }, trx);
      return { changed, date: today };
    });
  }
}
