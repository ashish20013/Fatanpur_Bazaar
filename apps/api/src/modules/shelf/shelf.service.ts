import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { ShelfAdminView, ShelfSeason, ShelfView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { AppError, notFound } from '../../common/errors';
import { dateOnly, istDate } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { rankShelf } from '../../domain/shelf';
import { AuditService } from '../audit/audit.service';
import { CatalogService } from '../catalog/catalog.service';
import { CronService } from '../jobs/cron.service';
import { SettingsService } from '../settings/settings.service';

export interface SeasonInput {
  labelHi: string;
  labelEn?: string | null;
  startsOn: string;
  endsOn: string;
  isActive: boolean;
  productIds: number[];
}

const DONE = ['DELIVERED', 'COMPLETED'];
/** A pair counts only when this many different customers bought it together — so one neighbour's basket is never readable. */
const MIN_PAIR_CUSTOMERS = 3;
const PAIR_DAYS = 90;
const USERS_AT_A_TIME = 200;
/** Stored per customer; the page shows fewer, the rest replace what is out of stock that day. */
const KEEP = 24;
/** Fewer than this looks like a broken row, so nothing is shown. */
const MIN_SHOWN = 3;

const dayNo = (ymd: string): number => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);

/**
 * v2 P11a (C166, A44) — "आपके लिए". Every night each customer's row is worked out from his own delivered orders; the page
 * only reads it. Medicines (prescription / regulated goods) never enter: a phone is often shared by the whole house.
 */
@Injectable()
export class ShelfService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly catalog: CatalogService,
    private readonly audit: AuditService,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'shelf:nightly', schedule: { dailyAt: '03:20' }, run: async () => ((await this.settings.feature('smart_shelf')) ? `${await this.compute()} customers` : 'off') });
  }

  /** The customer's own row (`all` = its page): in stock and on sale NOW, minus what he ordered in the last two days. */
  async mine(userId: number, all = false): Promise<ShelfView> {
    if (!(await this.settings.feature('smart_shelf'))) return { items: [] };
    const rows = (await this.db('user_shelf as us')
      .where('us.user_id', userId)
      .whereNotExists(
        this.db('order_items as i')
          .join('orders as o', 'o.id', 'i.order_id')
          .whereRaw('i.product_id = us.product_id')
          .where('o.customer_id', userId)
          .whereNotIn('o.status', ['CANCELLED', 'REJECTED', 'PAYMENT_FAILED', 'DELIVERY_FAILED'])
          .whereRaw('o.placed_at > NOW() - INTERVAL 2 DAY')
          .select(this.db.raw('1')),
      )
      .orderBy('us.pos')
      .pluck('us.product_id')) as number[];
    if (rows.length < MIN_SHOWN) return { items: [] };
    const { items } = await this.catalog.listProducts({ ids: rows.map(Number) }, 1, KEEP);
    const byId = new Map(items.filter((p) => p.itemType === 'PRODUCT' && !p.prescriptionRequired).map((p) => [p.id, p]));
    const max = all ? KEEP : Math.min(12, Math.max(MIN_SHOWN, await this.settings.int('shelf_items', 6)));
    const out = rows.flatMap((id) => byId.get(Number(id)) ?? []).slice(0, max);
    return { items: out.length < MIN_SHOWN ? [] : out };
  }

  /** Works out every customer with a delivered order in the window; rows of people who no longer qualify are removed. */
  async compute(): Promise<number> {
    const days = Math.min(365, Math.max(14, await this.settings.int('shelf_history_days', 180)));
    const today = istDate();
    const together = await this.pairs();
    const seasonal = new Set(
      ((await this.db('shelf_seasons as s').join('shelf_season_products as sp', 'sp.season_id', 's.id').where('s.is_active', 1).where('s.starts_on', '<=', today).where('s.ends_on', '>=', today).pluck('sp.product_id')) as number[]).map(Number),
    );
    const allowed = new Set(
      ((await this.db('products').where({ item_type: 'PRODUCT', prescription_required: 0, is_regulated: 0, is_available: 1, buy_enabled: 1 }).pluck('id')) as number[]).map(Number),
    );
    let after = 0;
    let done = 0;
    const seen: number[] = [];
    for (;;) {
      const users = ((await this.db('orders as o')
        .join('users as u', 'u.id', 'o.customer_id')
        .where('u.status', 'ACTIVE')
        .where('o.customer_id', '>', after)
        .whereIn('o.status', DONE)
        .whereNull('o.subscription_id')
        .whereRaw('o.placed_at > NOW() - INTERVAL ? DAY', [days])
        .distinct('o.customer_id as id')
        .orderBy('o.customer_id')
        .limit(USERS_AT_A_TIME)) as { id: number }[]).map((r) => Number(r.id));
      if (!users.length) break;
      after = users[users.length - 1]!;
      seen.push(...users);
      const lines = (await this.db('orders as o')
        .join('order_items as i', 'i.order_id', 'o.id')
        .whereIn('o.customer_id', users)
        .whereIn('o.status', DONE)
        .whereNull('o.subscription_id') // a plan brings those goods by itself
        .where('i.is_removed', 0)
        .whereRaw('o.placed_at > NOW() - INTERVAL ? DAY', [days])
        .distinct('o.customer_id as u', 'i.product_id as p', this.db.raw("DATE_FORMAT(o.placed_at, '%Y-%m-%d') AS d"))) as { u: number; p: number; d: string }[];
      const by = new Map<number, Map<number, number[]>>();
      for (const l of lines) {
        const m = by.get(Number(l.u)) ?? new Map<number, number[]>();
        m.set(Number(l.p), [...(m.get(Number(l.p)) ?? []), dayNo(l.d)]);
        by.set(Number(l.u), m);
      }
      const rows = users.flatMap((id) =>
        rankShelf({ today: dayNo(today), bought: by.get(id) ?? new Map(), together, seasonal, limit: 200 })
          .filter((x) => allowed.has(x.id))
          .slice(0, KEEP)
          .map((x, pos) => ({ user_id: id, product_id: x.id, pos, reason: x.reason, score: x.score.toFixed(3) })),
      );
      await this.db.transaction(async (trx) => {
        await trx('user_shelf').whereIn('user_id', users).delete();
        for (let k = 0; k < rows.length; k += 500) await trx('user_shelf').insert(rows.slice(k, k + 500));
      });
      done += users.length;
    }
    // closed accounts and people with nothing in the window
    const old = ((await this.db('user_shelf').distinct('user_id').pluck('user_id')) as number[]).map(Number);
    const keep = new Set(seen);
    const gone = old.filter((id) => !keep.has(id));
    for (let k = 0; k < gone.length; k += 500) await this.db('user_shelf').whereIn('user_id', gone.slice(k, k + 500)).delete();
    return done;
  }

  private async pairs(): Promise<Map<number, { id: number; customers: number }[]>> {
    const rows = (await this.db('order_items as a')
      .join('orders as o', 'o.id', 'a.order_id')
      .join('order_items as b', function () {
        this.on('b.order_id', '=', 'a.order_id').andOn('b.product_id', '<>', 'a.product_id');
      })
      .whereIn('o.status', DONE)
      .whereRaw('o.placed_at > NOW() - INTERVAL ? DAY', [PAIR_DAYS])
      .where('a.is_removed', 0)
      .where('b.is_removed', 0)
      .groupBy('a.product_id', 'b.product_id')
      .havingRaw('COUNT(DISTINCT o.customer_id) >= ?', [MIN_PAIR_CUSTOMERS])
      .select('a.product_id as a', 'b.product_id as b', this.db.raw('COUNT(DISTINCT o.customer_id) AS n'))) as { a: number; b: number; n: number }[];
    const out = new Map<number, { id: number; customers: number }[]>();
    for (const r of rows) out.set(Number(r.a), [...(out.get(Number(r.a)) ?? []), { id: Number(r.b), customers: Number(r.n) }]);
    return out;
  }

  // ── admin (products.manage) ──
  async admin(): Promise<ShelfAdminView> {
    const [on, stat, seasons, products] = await Promise.all([
      this.settings.feature('smart_shelf'),
      this.db('user_shelf').countDistinct({ n: 'user_id' }).max({ at: 'computed_at' }).first() as unknown as Promise<{ n: number; at: Date | string | null }>,
      this.db('shelf_seasons').orderBy('starts_on', 'desc').orderBy('id', 'desc').limit(100) as unknown as Promise<Record<string, unknown>[]>,
      this.db('shelf_season_products as sp').join('products as p', 'p.id', 'sp.product_id').orderBy('p.name').select('sp.season_id', 'p.id', 'p.name', 'p.name_hi') as unknown as Promise<{ season_id: number; id: number; name: string; name_hi: string | null }[]>,
    ]);
    const today = istDate();
    return {
      on,
      customers: Number(stat?.n ?? 0),
      computedAt: stat?.at ? new Date(stat.at).toISOString() : null,
      seasons: seasons.map((s): ShelfSeason => {
        const [startsOn, endsOn, isActive] = [dateOnly(s.starts_on), dateOnly(s.ends_on), Number(s.is_active) === 1];
        return {
          id: Number(s.id),
          labelHi: String(s.label_hi),
          labelEn: (s.label_en as string | null) ?? null,
          startsOn,
          endsOn,
          isActive,
          live: isActive && startsOn <= today && today <= endsOn,
          products: products.filter((p) => Number(p.season_id) === Number(s.id)).map((p) => ({ id: Number(p.id), name: p.name, nameHi: p.name_hi })),
        };
      }),
    };
  }

  async saveSeason(id: number | null, b: SeasonInput, actor: AuthUser, ip: string): Promise<{ id: number }> {
    if (b.endsOn < b.startsOn) throw new AppError('BUSINESS_RULE', { reason: 'आख़िरी तारीख़ शुरू की तारीख़ से पहले नहीं हो सकती', reasonEn: 'The last day cannot be before the first day' }, { field: 'endsOn' });
    const ids = [...new Set(b.productIds)];
    const ok = (await this.db('products').whereIn('id', ids.length ? ids : [0]).where({ item_type: 'PRODUCT', prescription_required: 0, is_regulated: 0 }).pluck('id')) as number[];
    if (ok.length !== ids.length) throw new AppError('BUSINESS_RULE', { reason: 'सूची में दवा, सेवा या हटाया हुआ सामान है — उसे निकालें', reasonEn: 'The list has a medicine, a service or a removed product — take it out' }, { field: 'productIds' });
    return this.db.transaction(async (trx) => {
      const row = { label_hi: b.labelHi, label_en: b.labelEn ?? null, starts_on: b.startsOn, ends_on: b.endsOn, is_active: b.isActive ? 1 : 0 };
      let sid = id;
      if (id) {
        if (!(await trx('shelf_seasons').where({ id }).forUpdate().first('id'))) throw notFound();
        await trx('shelf_seasons').where({ id }).update(row);
      } else [sid] = await trx('shelf_seasons').insert({ ...row, created_by: actor.id });
      await trx('shelf_season_products').where({ season_id: sid }).delete();
      if (ids.length) await trx('shelf_season_products').insert(ids.map((p) => ({ season_id: sid, product_id: p })));
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: id ? 'shelf.season_update' : 'shelf.season_create', entityType: 'shelf_season', entityId: sid as number, after: { ...row, products: ids }, ip }, trx);
      return { id: sid as number };
    });
  }

  /** "अभी बनाएं" — the owner need not wait for the night after changing a season. */
  async recompute(actor: AuthUser, ip: string): Promise<{ customers: number }> {
    if (!(await this.settings.feature('smart_shelf'))) throw new AppError('BUSINESS_RULE', { reason: 'पहले फ़ीचर "आपके लिए" चालू करें', reasonEn: 'Turn the "For you" feature on first' });
    const customers = await this.compute();
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'shelf.recompute', entityType: 'shelf_season', entityId: 0, after: { customers }, ip });
    return { customers };
  }
}
