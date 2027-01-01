import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { SellerHome, SellerTask, SellerTaskStatus } from '@fb/shared-types';
import { deskShop } from '../../common/shop-kind';
import { KNEX } from '../../database/knex.provider';
import { conflict, notFound } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { Log } from '../../common/logger';
import { CronService } from '../jobs/cron.service';
import { EscalationsService } from '../escalations/escalations.service';
import { RingsService } from '../escalations/rings.service';
import { NotificationService } from '../notifications/notification.service';
import { OrderEvents } from '../orders/order-events';
import { OrderStateService } from '../orders/order-state.service';
import { SettingsService } from '../settings/settings.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { LocationService } from '../location/location.service';
import { AuditService } from '../audit/audit.service';
import { packUnit } from '../catalog/product-mapper';

/** Tasks that still hold the order out of the rider pool. */
const PENDING: SellerTaskStatus[] = ['NEW', 'ACCEPTED'];
const OPEN_ORDER = ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'];

/** A push the native layer rings for (FbMessagingService: kind seller_order → urgent card, tap opens the app). */
const SELLER_PUSH = { kind: 'seller_order', alert: 'FULLSCREEN', priority: 'HIGH' };

const iso = (d: unknown): string | null => (d instanceof Date ? d.toISOString() : d ? new Date(String(d)).toISOString() : null);

/**
 * v2 P7a — a shop packs its part of an order before any rider is rung (A41, A55; MASTER §8: "dusre seller ka order
 * READY_FOR_PICKUP par pool me"). Only shops with a login get a task; the default shop and shops without a login are
 * packed by the owner as before (no task, no hold).
 *
 *   confirmed order → holdForPacking: one task per shop, the shop's phone rings, the order stays out of the pool
 *   shop: "पैक करना शुरू करें" (ACCEPTED) → "पिकअप के लिए तैयार" (READY) → last shop ready → pool rings the riders
 *   no start within seller_accept_minutes → customer care is told (they call the shop or move the order)
 *   order cancelled → its tasks are cancelled
 *
 * The shop sees items, quantities, order number, time and village — never the customer's number or address.
 */
@Injectable()
export class SellerService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly notify: NotificationService,
    private readonly gateway: TrackingGateway,
    private readonly settings: SettingsService,
    private readonly events: OrderEvents,
    private readonly state: OrderStateService,
    private readonly cron: CronService,
    private readonly escalations: EscalationsService,
    private readonly rings: RingsService,
    private readonly location: LocationService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'seller:escalate', schedule: { fast: true }, run: () => this.escalate() });
    this.state.registerHook({
      name: 'seller-tasks',
      after: async ({ trx, order, to }) => {
        if (['CANCELLED', 'REJECTED', 'PAYMENT_FAILED'].includes(to)) {
          await trx('order_seller_tasks').where({ order_id: order.id }).whereIn('status', PENDING).update({ status: 'CANCELLED', cancelled_at: trx.fn.now() });
        }
      },
    });
  }

  /**
   * Called by the pool before it rings anyone. Makes the tasks (once), rings the shops (once per order and shop),
   * and answers: is any shop still packing? If yes, the pool waits; the last "ready" calls the pool again.
   */
  async holdForPacking(orderId: number, orderNumber: string): Promise<boolean> {
    const parts = (await this.db('order_items as i')
      .join('sellers as s', 's.id', 'i.seller_id')
      .where('i.order_id', orderId)
      .where('i.is_removed', 0)
      .where('s.is_default', 0)
      .where('s.status', 'ACTIVE')
      .whereNotNull('s.user_id')
      .groupBy('i.seller_id', 's.user_id', 's.name')
      .select('i.seller_id', 's.user_id', 's.name')
      .count({ n: '*' })
      .sum({ gross: 'i.line_total' })) as { seller_id: number; user_id: number; name: string; n: number | string; gross: string | number | null }[];
    if (!parts.length) return false;
    for (const p of parts) {
      await this.db.raw('INSERT IGNORE INTO order_seller_tasks (order_id, seller_id, item_count, gross) VALUES (?, ?, ?, ?)', [orderId, p.seller_id, Number(p.n), Number(p.gross ?? 0).toFixed(2)]);
    }
    const pending = (await this.db('order_seller_tasks').where({ order_id: orderId }).whereIn('status', PENDING).select('seller_id', 'status')) as { seller_id: number; status: SellerTaskStatus }[];
    const village = ((await this.db('orders').where({ id: orderId }).first('ship_village')) as { ship_village: string | null } | undefined)?.ship_village ?? null;
    for (const p of parts) {
      if (!pending.some((t) => Number(t.seller_id) === Number(p.seller_id) && t.status === 'NEW')) continue;
      await this.ringShop(Number(p.user_id), Number(p.seller_id), orderNumber, village, Number(p.n));
    }
    return pending.length > 0;
  }

  private async ringShop(userId: number, sellerId: number, orderNumber: string, village: string | null, items: number, turn = 1): Promise<void> {
    await this.notify
      .send({
        userId,
        type: 'seller.new_order',
        title: turn > 1 ? '⏰ ऑर्डर आपके इंतज़ार में है' : '🛎️ नया ऑर्डर — पैक करें',
        body: `${orderNumber}${village ? ` · ${village}` : ''} · ${items} सामान`,
        linkUrl: '/seller',
        channels: ['IN_APP', 'PUSH'],
        data: { ...SELLER_PUSH, orderNumber },
        dedupeKey: `seller:new:${orderNumber}:${sellerId}${turn > 1 ? `:${turn}` : ''}`,
      })
      .catch((e: unknown) => Log.warn('seller.notify_failed', { orderNumber, err: String(e) }));
    this.gateway.emitChat(userId, 'seller.order', { orderNumber, kind: 'NEW' });
  }

  /** Is any shop still packing this order? (pool list / claim gate) */
  pendingSubquery(db: Knex = this.db): Knex.QueryBuilder {
    return db('order_seller_tasks as st').whereRaw('st.order_id = o.id').whereIn('st.status', PENDING);
  }

  async isPacking(orderId: number, trx: Knex | Knex.Transaction = this.db): Promise<boolean> {
    return Boolean(await trx('order_seller_tasks').where({ order_id: orderId }).whereIn('status', PENDING).first('id'));
  }

  // ───────────── the shop's own screens ─────────────

  private async myShop(u: AuthUser): Promise<{ id: number; name: string; status: string }> {
    const s = await deskShop(this.db, u.id);
    if (!s) throw notFound();
    return s;
  }

  /**
   * v2 P7c (§11.3, §11.6) — the shop confirms its own pickup pin ("यही सही जगह है"). The server decides the source
   * (GPS_CONFIRMED only if unmoved from a fresh fix of this user). Past orders keep their own snapshot; nothing else moves.
   */
  async setPin(u: AuthUser, pin: { lat: number; lng: number; deviceFixId?: number | null }, ip: string): Promise<{ lat: string; lng: string; source: string }> {
    const shop = await this.myShop(u);
    const d = await this.location.decidePin(u.id, pin, 'pin');
    await this.db.transaction(async (trx) => {
      const before = await trx('sellers').where({ id: shop.id }).forUpdate().first('lat', 'lng', 'pin_source');
      await trx('sellers').where({ id: shop.id }).update({ lat: d.lat, lng: d.lng, pin_source: d.source, pin_accuracy_m: d.accuracyM, pin_confirmed_at: trx.fn.now(), pin_confirmed_by: u.id });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'seller.pin', entityType: 'seller', entityId: shop.id, before, after: { lat: d.lat, lng: d.lng, source: d.source }, ip }, trx);
    });
    return { lat: String(d.lat), lng: String(d.lng), source: d.source };
  }

  async home(u: AuthUser): Promise<SellerHome> {
    const shop = await this.myShop(u);
    const acceptMinutes = await this.settings.int('seller_accept_minutes', 20);
    const counts = (await this.db('order_seller_tasks as t')
      .join('orders as o', 'o.id', 't.order_id')
      .where('t.seller_id', shop.id)
      .select(
        this.db.raw("SUM(t.status = 'NEW' AND o.status IN (?)) AS n_new", [OPEN_ORDER]),
        this.db.raw("SUM(t.status = 'ACCEPTED' AND o.status IN (?)) AS n_packing", [OPEN_ORDER]),
        this.db.raw("SUM(t.status = 'READY' AND t.ready_at >= CURDATE()) AS n_ready"),
        this.db.raw("COALESCE(SUM(CASE WHEN t.status = 'READY' AND t.ready_at >= CURDATE() THEN t.gross ELSE 0 END), 0) AS gross_today"),
      )
      .first()) as Record<string, unknown>;
    return {
      shop,
      counts: { new: Number(counts.n_new ?? 0), packing: Number(counts.n_packing ?? 0), readyToday: Number(counts.n_ready ?? 0) },
      listed: Number(((await this.db('seller_offers').where({ seller_id: shop.id }).whereNotIn('status', ['REMOVED', 'REJECTED']).count({ n: '*' }).first()) as { n: number } | undefined)?.n ?? 0),
      grossToday: Number(counts.gross_today ?? 0).toFixed(2),
      acceptMinutes,
      pin: await this.db('sellers').where({ id: shop.id }).first('lat', 'lng', 'pin_source as source', 'pin_confirmed_at as confirmedAt').then((p: { lat: string | null; lng: string | null; source: string | null; confirmedAt: Date | null } | undefined) => (p && p.lat !== null ? { lat: String(p.lat), lng: String(p.lng), source: p.source, confirmedAt: p.confirmedAt ? new Date(p.confirmedAt).toISOString() : null } : null)),
      care: await this.care(shop.id),
      medical: (await this.settings.bool('feature_medstore_enabled', false)) && Boolean(await this.db('med_stores').where({ seller_id: shop.id }).first('seller_id')),
      due: Number(((await this.db('seller_ledger').where({ seller_id: shop.id }).whereNull('payout_id').sum({ v: 'net' }).first()) as { v: string | null } | undefined)?.v ?? 0).toFixed(2),
    };
  }

  /** v2 P14h, P14i — a test centre or a hospital, while its own switch is on */
  private async care(sellerId: number): Promise<SellerHome['care']> {
    const c = (await this.db('care_centres').where({ seller_id: sellerId }).first('kind')) as { kind: string } | undefined;
    if (!c) return null;
    const kind = c.kind === 'HOSPITAL' ? 'HOSPITAL' : 'LAB';
    return (await this.settings.feature(kind === 'HOSPITAL' ? 'hospital' : 'labs')) ? kind : null;
  }

  async list(u: AuthUser, scope: 'open' | 'done'): Promise<SellerTask[]> {
    const shop = await this.myShop(u);
    const acceptMinutes = await this.settings.int('seller_accept_minutes', 20);
    const q = this.db('order_seller_tasks as t')
      .join('orders as o', 'o.id', 't.order_id')
      .where('t.seller_id', shop.id)
      .select('t.order_id', 't.status', 't.created_at', 't.accepted_at', 't.ready_at', 't.gross', 'o.order_number', 'o.status as order_status', 'o.ship_village', 'o.starts_at')
      .limit(50);
    if (scope === 'open') q.whereIn('t.status', PENDING).whereIn('o.status', OPEN_ORDER).orderBy('t.created_at', 'asc');
    else q.where((w) => w.whereIn('t.status', ['READY', 'CANCELLED']).orWhereNotIn('o.status', OPEN_ORDER)).orderBy('t.created_at', 'desc');
    const rows = (await q) as Record<string, unknown>[];
    const ids = rows.map((r) => Number(r.order_id));
    const items = ids.length
      ? ((await this.db('order_items').whereIn('order_id', ids).where({ seller_id: shop.id, is_removed: 0 }).select('order_id', 'product_name_hi', 'product_name', 'quantity', 'final_quantity', 'unit', 'unit_value', 'variant_label')) as Record<string, unknown>[])
      : [];
    const now = Date.now();
    return rows.map((r) => {
      const created = iso(r.created_at)!;
      const left = r.status === 'NEW' ? Math.ceil(acceptMinutes - (now - Math.max(Date.parse(created), r.starts_at ? new Date(r.starts_at as string).getTime() : 0)) / 60000) : null;
      return {
        orderNumber: String(r.order_number),
        status: (['CANCELLED', 'REJECTED', 'PAYMENT_FAILED'].includes(String(r.order_status)) ? 'CANCELLED' : r.status) as SellerTaskStatus,
        orderStatus: String(r.order_status),
        village: (r.ship_village as string | null) ?? null,
        createdAt: created,
        acceptedAt: iso(r.accepted_at),
        readyAt: iso(r.ready_at),
        acceptMinutesLeft: left,
        gross: Number(r.gross ?? 0).toFixed(2),
        items: items
          .filter((i) => Number(i.order_id) === Number(r.order_id))
          .map((i) => ({ name: String(i.product_name_hi ?? i.product_name), quantity: String(Number(i.final_quantity ?? i.quantity)), unit: packUnit({ unit: String(i.unit), unit_value: i.unit_value as string, label: i.variant_label as string | null }) })),
      };
    });
  }

  /** "पैक करना शुरू करें" (start) or "पिकअप के लिए तैयार" (ready). The last ready shop sends the order to the riders. */
  async act(u: AuthUser, orderNumber: string, to: 'ACCEPTED' | 'READY'): Promise<{ status: SellerTaskStatus; poolReady: boolean }> {
    const shop = await this.myShop(u);
    let poolReady = false;
    let taskId = 0;
    await this.db.transaction(async (trx) => {
      const o = (await trx('orders').where({ order_number: orderNumber }).forUpdate().first('id', 'status')) as { id: number; status: string } | undefined;
      if (!o) throw notFound();
      const t = (await trx('order_seller_tasks').where({ order_id: o.id, seller_id: shop.id }).forUpdate().first('id', 'status')) as { id: number; status: SellerTaskStatus } | undefined;
      if (!t) throw notFound();
      if (!OPEN_ORDER.includes(o.status) || t.status === 'CANCELLED') throw conflict('यह ऑर्डर रद्द हो चुका है', { reason: 'CANCELLED' }, 'This order was cancelled');
      taskId = Number(t.id);
      if (t.status === 'READY' || t.status === to) return; // a second tap changes nothing
      if (to === 'ACCEPTED') await trx('order_seller_tasks').where({ id: t.id }).update({ status: 'ACCEPTED', accepted_at: trx.fn.now() });
      else await trx('order_seller_tasks').where({ id: t.id }).update({ status: 'READY', ready_at: trx.fn.now(), accepted_at: trx.raw('COALESCE(accepted_at, NOW())') });
      if (to === 'READY') poolReady = !(await this.isPacking(o.id, trx));
    });
    this.gateway.emitAlert('ops:orders', 'seller.progress', { orderNumber, shop: shop.name, status: to });
    if (taskId) await this.escalations.resolve('SELLER_PACK', taskId, 'STARTED', u.id); // v2 P9c — no-op unless it was escalated
    if (poolReady) this.events.orderPacked(orderNumber);
    return { status: to, poolReady };
  }

  // ───────────── late shops ─────────────

  /** Cron: a shop that has not started packing within seller_accept_minutes → customer care is told, once. */
  async escalate(): Promise<string> {
    const mins = await this.settings.int('seller_accept_minutes', 20);
    const since = 'GREATEST(t.created_at, COALESCE(o.starts_at, t.created_at))'; // C238: the shop's minutes run from its opening
    const waiting = (await this.db('order_seller_tasks as t')
      .join('orders as o', 'o.id', 't.order_id')
      .join('sellers as s', 's.id', 't.seller_id')
      .where('t.status', 'NEW')
      .whereNull('t.escalated_at')
      .whereNotNull('s.user_id')
      .whereIn('o.status', OPEN_ORDER)
      .whereRaw(`${since} >= NOW() - INTERVAL ? MINUTE AND ${since} <= NOW()`, [mins])
      .limit(100)
      .select('t.id', 't.seller_id', 't.item_count', 's.user_id', 'o.order_number', 'o.ship_village', this.db.raw(`${since} AS since`))) as { id: number; seller_id: number; item_count: number; user_id: number; order_number: string; ship_village: string | null; since: Date }[];
    for (const w of waiting) {
      const turn = await this.rings.next('seller', 'SELLER_PACK', Number(w.id), w.since, mins * 60);
      if (turn) await this.ringShop(Number(w.user_id), Number(w.seller_id), w.order_number, w.ship_village, Number(w.item_count), turn);
    }
    const late = (await this.db('order_seller_tasks as t')
      .join('orders as o', 'o.id', 't.order_id')
      .join('sellers as s', 's.id', 't.seller_id')
      .where('t.status', 'NEW')
      .whereNull('t.escalated_at')
      .whereIn('o.status', OPEN_ORDER)
      .whereRaw(`${since} < NOW() - INTERVAL ? MINUTE`, [mins])
      .limit(50)
      .select('t.id', 't.created_at', 'o.order_number', 's.name')) as { id: number; created_at: Date; order_number: string; name: string }[];
    for (const r of late) {
      await this.db('order_seller_tasks').where({ id: r.id }).whereNull('escalated_at').update({ escalated_at: this.db.fn.now() });
      await this.escalations.open('SELLER_PACK', { type: 'order_seller_task', id: Number(r.id), label: r.order_number }, 'NOT_STARTED', r.created_at);
      await this.notify.sendToPermission('support.manage', {
        type: 'seller.late',
        title: '⚠️ दुकान ने पैकिंग शुरू नहीं की',
        body: `${r.name} · ${r.order_number} — ${mins}+ मिनट से जवाब नहीं। दुकान से बात करें या ऑर्डर दूसरी दुकान को दें।`,
        linkUrl: `/admin/orders/${r.order_number}`,
        channels: ['IN_APP', 'PUSH'],
        dedupeKey: `seller:late:${r.id}`,
      });
      this.gateway.emitAlert('ops:orders', 'seller.late', { orderNumber: r.order_number, shop: r.name, minutes: mins });
    }
    return `escalated ${late.length}`;
  }
}
