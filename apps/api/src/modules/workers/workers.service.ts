import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { holdsRole } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { AppError, conflict, forbidden, notFound } from '../../common/errors';
import { fromPaise, toPaise } from '../../common/utils/money';
import { istDate, dateOnly } from '../../common/utils/time';
import { Log } from '../../common/logger';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { CronService } from '../jobs/cron.service';
import { NotificationService } from '../notifications/notification.service';
import { OrderStateService, SYSTEM_ACTOR, type TransitionCtx } from '../orders/order-state.service';
import { SettingsService } from '../settings/settings.service';
import { EscalationsService } from '../escalations/escalations.service';
import { RingsService } from '../escalations/rings.service';

const ACTIVE = ['OFFERED', 'ACCEPTED', 'PICKED_UP'];
type OrderRow = { id: number; order_number: string; status: string; customer_id: number; order_type: string; items_total: string; final_items_total: string | null; visiting_charge: string | null; ship_village: string | null; confirmed_at: Date | null };
/** The job's value (work + visiting charge) — the worker's share comes from this, not from what the wallet left to pay. */
const jobValue = (o: { items_total?: unknown; final_items_total?: unknown; visiting_charge?: unknown }): string => fromPaise(toPaise(String(o.final_items_total ?? o.items_total)) + toPaise(String(o.visiting_charge ?? '0')));

/**
 * v2 P9c-2 (C156, A49) — worker booking on top of service orders. A SERVICE category with `worker_booking` on:
 *  - the order is paid first (the quote turns COD off for these items),
 *  - once it is SCHEDULED it is offered to every available worker with that skill (ring + push),
 *  - one worker takes it (order row lock; the same rule as a rider's claim), does the job and finishes it with
 *    the customer's completion code (the services OTP gate) — his share lands in his wallet (delivery hook) and is
 *    paid out by the admin (P7b),
 *  - not taken within `worker_accept_minutes`, or given back by the worker → the admin is alerted and the wait is
 *    recorded (C155). The admin gives it to someone or cancels it (cancel refunds a paid order — existing rule).
 */
@Injectable()
export class WorkersService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly state: OrderStateService,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly cron: CronService,
    private readonly gateway: TrackingGateway,
    private readonly escalations: EscalationsService,
    private readonly rings: RingsService,
  ) {}

  onModuleInit(): void {
    this.state.registerHook({ name: 'workers', after: (c) => this.after(c) });
    this.cron.register({ name: 'workers:escalate', schedule: { fast: true }, run: () => this.escalate() });
  }

  /** Category ids (the worker category itself and its children) of a product set that are worker bookings. */
  async workerProductIds(productIds: number[], conn: Knex | Knex.Transaction = this.db): Promise<Set<number>> {
    if (!productIds.length) return new Set();
    const rows = (await conn('products as p')
      .join('categories as c', 'c.id', 'p.category_id')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .whereIn('p.id', productIds)
      .where((w) => w.where('c.worker_booking', 1).orWhere('pc.worker_booking', 1))
      .select('p.id')) as { id: number }[];
    return new Set(rows.map((r) => Number(r.id)));
  }

  /** Category ids an order's items fall in (own + parent) — what a worker's skill is matched against. */
  private async orderCategories(orderId: number, conn: Knex | Knex.Transaction = this.db): Promise<number[]> {
    const rows = (await conn('order_items as i')
      .join('products as p', 'p.id', 'i.product_id')
      .join('categories as c', 'c.id', 'p.category_id')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .where('i.order_id', orderId)
      .where((w) => w.where('c.worker_booking', 1).orWhere('pc.worker_booking', 1))
      .select('c.id as cid', 'pc.id as pid')) as { cid: number; pid: number | null }[];
    const out = new Set<number>();
    for (const r of rows) {
      out.add(Number(r.cid));
      if (r.pid) out.add(Number(r.pid));
    }
    return [...out];
  }

  private async after(ctx: TransitionCtx): Promise<void> {
    const { order, to } = ctx;
    if (order.order_type !== 'SERVICE' || to !== 'SCHEDULED') return;
    const cats = await this.orderCategories(Number(order.id), ctx.trx);
    if (!cats.length) return;
    const no = String(order.order_number);
    ctx.afterCommit.push(async () => {
      await this.offer(no, cats).catch((e) => Log.warn('worker.offer_failed', { orderNumber: no, err: String(e) }));
    });
  }

  /** Ring every available worker with a matching skill. */
  private async offer(orderNumber: string, cats: number[], turn = 1): Promise<void> {
    const workers = (await this.db('users as u')
      .join('worker_profiles as w', 'w.user_id', 'u.id')
      .join('worker_skills as s', 's.user_id', 'u.id')
      .where({ 'u.status': 'ACTIVE', 'w.is_available': 1 })
      .where(holdsRole('u', 'WORKER'))
      .whereIn('s.category_id', cats)
      .distinct('u.id')) as { id: number }[];
    const o = (await this.db('orders').where({ order_number: orderNumber }).first('ship_village')) as { ship_village: string | null } | undefined;
    for (const w of workers) {
      await this.notify.send({
        userId: Number(w.id),
        type: 'worker.offer',
        title: '🔔 नया काम',
        body: `${orderNumber}${o?.ship_village ? ` · ${o.ship_village}` : ''} — पहले लेने वाले को मिलेगा`,
        linkUrl: '/worker',
        channels: ['IN_APP', 'PUSH'],
        data: { kind: 'worker_offer', orderNumber, ring: '1' },
        dedupeKey: `worker:offer:${orderNumber}:${w.id}${turn > 1 ? `:${turn}` : ''}`,
      });
      this.gateway.emitChat(Number(w.id), 'worker.offer', { orderNumber });
    }
  }

  private async profile(u: AuthUser): Promise<{ is_available: number }> {
    if (u.role !== 'WORKER') throw forbidden();
    let p = await this.db('worker_profiles').where({ user_id: u.id }).first('is_available');
    if (!p) {
      await this.db('worker_profiles').insert({ user_id: u.id, is_available: 0 }).onConflict('user_id').ignore();
      p = { is_available: 0 };
    }
    return p as { is_available: number };
  }

  private async share(jobTotal: string, conn: Knex | Knex.Transaction = this.db): Promise<string> {
    const pct = Math.min(50, Math.max(0, Number((await conn('settings').where({ key: 'worker_commission_pct' }).first('value'))?.value ?? 0) || 0));
    const total = toPaise(jobTotal);
    return fromPaise(total - Math.round((total * pct) / 100));
  }

  // ── the worker's panel ──
  async home(u: AuthUser): Promise<unknown> {
    const p = await this.profile(u);
    const skills = (await this.db('worker_skills as s').join('categories as c', 'c.id', 's.category_id').where('s.user_id', u.id).select('c.id', 'c.name', 'c.name_hi')) as { id: number; name: string; name_hi: string | null }[];
    const choices = (await this.db('categories').where({ worker_booking: 1, is_active: 1 }).orderBy('sort_order').select('id', 'name', 'name_hi')) as { id: number; name: string; name_hi: string | null }[];
    const w = (await this.db('wallets').where({ user_id: u.id }).first('balance')) as { balance: string } | undefined;
    return {
      available: !!Number(p.is_available),
      skills: skills.map((s) => ({ id: Number(s.id), name: s.name, nameHi: s.name_hi })),
      skillChoices: choices.map((s) => ({ id: Number(s.id), name: s.name, nameHi: s.name_hi })),
      walletBalance: w ? String(w.balance) : '0.00',
    };
  }

  async setAvailable(u: AuthUser, on: boolean): Promise<{ available: boolean }> {
    await this.profile(u);
    await this.db('worker_profiles').where({ user_id: u.id }).update({ is_available: on ? 1 : 0 });
    return { available: on };
  }

  async setSkills(userId: number, categoryIds: number[], actor: AuthUser, ip: string): Promise<{ ok: true }> {
    const valid = (await this.db('categories').whereIn('id', categoryIds.length ? categoryIds : [0]).where({ worker_booking: 1 }).select('id')) as { id: number }[];
    if (valid.length !== new Set(categoryIds).size) throw new AppError('BUSINESS_RULE', { reason: 'यह श्रेणी मज़दूर/कारीगर बुकिंग की नहीं है', reasonEn: 'Not a worker-booking category' }, { field: 'categoryIds' });
    const u = await this.db('users').where({ id: userId }).where(holdsRole('users', 'WORKER')).first('id');
    if (!u) throw notFound();
    await this.db.transaction(async (trx) => {
      await trx('worker_skills').where({ user_id: userId }).delete();
      if (valid.length) await trx('worker_skills').insert(valid.map((c) => ({ user_id: userId, category_id: c.id })));
      await trx('worker_profiles').insert({ user_id: userId, is_available: 0 }).onConflict('user_id').ignore();
    });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'worker.skills', entityType: 'user', entityId: userId, after: { categoryIds: valid.map((c) => c.id) }, ip });
    return { ok: true };
  }

  /** Open jobs this worker can take: SCHEDULED worker bookings in his skills with nobody on them. */
  async offers(u: AuthUser): Promise<unknown[]> {
    await this.profile(u);
    const skills = ((await this.db('worker_skills').where({ user_id: u.id }).select('category_id')) as { category_id: number }[]).map((s) => Number(s.category_id));
    if (!skills.length) return [];
    const rows = (await this.db('orders as o')
      .join('service_bookings as b', 'b.order_id', 'o.id')
      .join('order_items as i', 'i.order_id', 'o.id')
      .join('products as p', 'p.id', 'i.product_id')
      .join('categories as c', 'c.id', 'p.category_id')
      .where('o.status', 'SCHEDULED')
      .where('o.order_type', 'SERVICE')
      .where((w) => w.whereIn('c.id', skills).orWhereIn('c.parent_id', skills))
      .whereNotExists(this.db('delivery_assignments as d').whereRaw('d.order_id = o.id').whereIn('d.status', ACTIVE))
      .orderBy([{ column: 'b.scheduled_date' }, { column: 'b.slot_start' }])
      .limit(50)
      .select('o.order_number', 'o.items_total', 'o.final_items_total', 'o.visiting_charge', 'o.ship_village', 'b.scheduled_date', 'b.slot_start', 'b.slot_end', 'b.customer_note', 'i.product_name', 'i.product_name_hi', 'i.variant_label', 'i.quantity')) as Record<string, unknown>[];
    const seen = new Set<string>();
    const out: unknown[] = [];
    for (const r of rows) {
      const no = String(r.order_number);
      if (seen.has(no)) continue;
      seen.add(no);
      out.push({
        orderNumber: no,
        job: r.product_name_hi ?? r.product_name,
        jobEn: r.product_name,
        pack: r.variant_label ?? null,
        quantity: Number(r.quantity),
        village: r.ship_village ?? null,
        date: dateOnly(r.scheduled_date),
        slotStart: String(r.slot_start).slice(0, 5),
        slotEnd: String(r.slot_end).slice(0, 5),
        note: r.customer_note ?? null,
        earning: await this.share(jobValue(r)),
      });
    }
    return out;
  }

  async accept(u: AuthUser, orderNumber: string, ip: string): Promise<{ orderNumber: string; status: 'ACCEPTED' }> {
    const p = await this.profile(u);
    if (!Number(p.is_available)) throw new AppError('BUSINESS_RULE', { reason: 'पहले "काम पर हूँ" चालू करें', reasonEn: 'Turn "available" on first' });
    const ac: TransitionCtx['afterCommit'] = [];
    let customerId = 0;
    let orderId = 0;
    await this.db.transaction(async (trx) => {
      const o = (await trx('orders').where({ order_number: orderNumber }).forUpdate().first()) as OrderRow | undefined;
      if (!o || o.order_type !== 'SERVICE') throw notFound();
      if (o.status !== 'SCHEDULED') throw conflict('यह काम अब उपलब्ध नहीं है', undefined, 'This job is no longer available');
      const cats = await this.orderCategories(o.id, trx);
      const mine = await trx('worker_skills').where({ user_id: u.id }).whereIn('category_id', cats.length ? cats : [0]).first('category_id');
      if (!cats.length || !mine) throw notFound();
      if (await trx('delivery_assignments').where({ order_id: o.id }).whereIn('status', ACTIVE).forUpdate().first('id')) throw conflict('यह काम किसी और ने ले लिया', undefined, 'Another worker already took this job');
      // C165 — one person, one place at a time: lock him, then refuse a job that overlaps one he already took
      await trx('worker_profiles').where({ user_id: u.id }).forUpdate().first('user_id');
      const slot = (await trx('service_bookings').where({ order_id: o.id }).first('scheduled_date', 'slot_start', 'slot_end')) as { scheduled_date: string; slot_start: string; slot_end: string } | undefined;
      const clash = slot
        ? await trx('service_bookings as b')
            .join('delivery_assignments as d', 'd.order_id', 'b.order_id')
            .where({ 'd.rider_id': u.id, 'b.scheduled_date': slot.scheduled_date })
            .whereIn('d.status', ACTIVE)
            .where('b.slot_start', '<', slot.slot_end)
            .where('b.slot_end', '>', slot.slot_start)
            .first('b.id')
        : undefined;
      if (clash) throw conflict('इस समय आपका दूसरा काम पहले से है', undefined, 'You already have another job at this time');
      const earning = await this.share(jobValue(o), trx);
      await trx('delivery_assignments').insert({ order_id: o.id, rider_id: u.id, job_type: 'SERVICE_VISIT', status: 'ACCEPTED', assigned_by: null, earning, delivery_otp: null, accepted_at: trx.fn.now() });
      await trx('service_bookings').where({ order_id: o.id }).update({ technician_id: u.id });
      await this.state.changeStatusInTrx(trx, orderNumber, 'ASSIGNED', SYSTEM_ACTOR, { note: `कारीगर ने काम लिया (#${u.id})`, ip }, ac);
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'worker.accept', entityType: 'order', entityId: orderNumber, after: { workerId: u.id, earning }, ip }, trx);
      const name = ((await trx('users').where({ id: u.id }).first('name')) as { name: string | null } | undefined)?.name;
      await this.notify.send({ userId: o.customer_id, type: 'worker.assigned', title: 'कारीगर तय हुआ', body: `${name ?? 'कारीगर'} आपका काम करेंगे। काम पूरा होने पर ऑर्डर पेज वाला कोड बताएं।`, linkUrl: `/mera/order/${orderNumber}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `worker:assigned:${orderNumber}:${u.id}` }, trx);
      customerId = o.customer_id;
      orderId = o.id;
    });
    for (const f of ac) await f();
    void customerId;
    await this.escalations.resolve('WORKER_ACCEPT', orderId, 'ACCEPTED', u.id);
    return { orderNumber, status: 'ACCEPTED' };
  }

  async jobs(u: AuthUser): Promise<unknown[]> {
    await this.profile(u);
    const rows = (await this.db('delivery_assignments as d')
      .join('orders as o', 'o.id', 'd.order_id')
      .join('service_bookings as b', 'b.order_id', 'o.id')
      .where({ 'd.rider_id': u.id, 'd.job_type': 'SERVICE_VISIT' })
      .whereIn('d.status', [...ACTIVE, 'DELIVERED'])
      .orderBy('d.id', 'desc')
      .limit(30)
      .select('o.id', 'o.order_number', 'o.status', 'o.ship_name', 'o.ship_line1', 'o.ship_landmark', 'o.ship_village', 'd.earning', 'd.status as a_status', 'b.scheduled_date', 'b.slot_start', 'b.slot_end', 'b.customer_note')) as Record<string, unknown>[];
    const items = rows.length
      ? ((await this.db('order_items').whereIn('order_id', rows.map((r) => Number(r.id))).select('order_id', 'product_name', 'product_name_hi', 'variant_label', 'quantity')) as Record<string, unknown>[])
      : [];
    return rows.map((r) => ({
      orderNumber: r.order_number,
      status: r.status,
      done: r.a_status === 'DELIVERED',
      customerName: r.ship_name ?? null,
      address: [r.ship_line1, r.ship_landmark, r.ship_village].filter(Boolean).join(', '),
      date: dateOnly(r.scheduled_date),
      slotStart: String(r.slot_start).slice(0, 5),
      slotEnd: String(r.slot_end).slice(0, 5),
      note: r.customer_note ?? null,
      earning: String(r.earning),
      items: items.filter((i) => Number(i.order_id) === Number(r.id)).map((i) => ({ name: i.product_name_hi ?? i.product_name, pack: i.variant_label ?? null, quantity: Number(i.quantity) })),
    }));
  }

  private async myJob(u: AuthUser, orderNumber: string): Promise<{ id: number; order_number: string; status: string }> {
    const r = (await this.db('orders as o')
      .join('service_bookings as b', 'b.order_id', 'o.id')
      .where({ 'o.order_number': orderNumber, 'b.technician_id': u.id })
      .first('o.id', 'o.order_number', 'o.status')) as { id: number; order_number: string; status: string } | undefined;
    if (!r) throw notFound();
    return r;
  }

  async start(u: AuthUser, orderNumber: string): Promise<unknown> {
    const o = await this.myJob(u, orderNumber);
    if (o.status !== 'ASSIGNED') throw conflict('यह काम शुरू नहीं हो सकता', undefined, 'This job cannot be started');
    return this.state.changeStatus(orderNumber, 'IN_PROGRESS', SYSTEM_ACTOR, { note: `कारीगर ने काम शुरू किया (#${u.id})` });
  }

  /** The customer's completion code (services OTP gate); the share reaches the wallet through the delivery hook. */
  async complete(u: AuthUser, orderNumber: string, otp: string): Promise<unknown> {
    const o = await this.myJob(u, orderNumber);
    if (o.status !== 'IN_PROGRESS' && o.status !== 'ASSIGNED') throw conflict('यह काम पूरा नहीं हो सकता', undefined, 'This job cannot be completed');
    if (o.status === 'ASSIGNED') await this.state.changeStatus(orderNumber, 'IN_PROGRESS', SYSTEM_ACTOR, { note: 'काम शुरू (पूरा करते समय)' });
    return this.state.changeStatus(orderNumber, 'COMPLETED', SYSTEM_ACTOR, { otp, note: `कारीगर ने काम पूरा किया (#${u.id})` });
  }

  /** "नहीं कर पाऊँगा" — the job goes back to SCHEDULED and the admin is alerted at once (owner 22 Dec). */
  async giveBack(u: AuthUser, orderNumber: string, reason: string, ip: string): Promise<{ ok: true }> {
    const o = await this.myJob(u, orderNumber);
    if (o.status !== 'ASSIGNED') throw conflict('शुरू किया हुआ काम वापस नहीं हो सकता — कस्टमर केयर से बात करें', undefined, 'A started job cannot be given back — talk to customer care');
    const ac: TransitionCtx['afterCommit'] = [];
    await this.db.transaction(async (trx) => {
      await trx('delivery_assignments').where({ order_id: o.id, rider_id: u.id }).whereIn('status', ACTIVE).update({ status: 'REJECTED', reject_reason: reason.slice(0, 200) });
      await trx('service_bookings').where({ order_id: o.id }).update({ technician_id: null });
      await this.state.changeStatusInTrx(trx, orderNumber, 'SCHEDULED', SYSTEM_ACTOR, { note: `कारीगर ने काम वापस किया: ${reason}`, ip }, ac);
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'worker.give_back', entityType: 'order', entityId: orderNumber, after: { reason }, ip }, trx);
    });
    for (const f of ac) await f();
    await this.alertAdmin(o.id, orderNumber, 'WORKER_GAVE_BACK', new Date());
    return { ok: true };
  }

  private async alertAdmin(orderId: number, orderNumber: string, cause: string, since: Date | null): Promise<void> {
    await this.notify.sendToPermission('delivery.assign', {
      type: 'worker.unaccepted',
      title: '⚠️ कारीगर बुकिंग किसी ने नहीं ली',
      body: `${orderNumber} — किसी कारीगर को दें या ऑर्डर रद्द करें (पैसा वापस होगा)।`,
      linkUrl: `/admin/orders/${orderNumber}`,
      channels: ['IN_APP', 'PUSH'],
      dedupeKey: `worker:esc:${orderNumber}:${cause}:${Math.floor(Date.now() / 600_000)}`,
    });
    await this.escalations.open('WORKER_ACCEPT', { type: 'order', id: orderId, label: orderNumber }, cause, since);
  }

  /** Cron: a paid worker booking nobody took within worker_accept_minutes → admin alert + record, once per wait. */
  async escalate(): Promise<string> {
    const mins = await this.settings.int('worker_accept_minutes', 30);
    const young = (await this.db('orders as o')
      .join('service_bookings as b', 'b.order_id', 'o.id')
      .where({ 'o.status': 'SCHEDULED', 'o.order_type': 'SERVICE' })
      .whereNull('b.worker_escalated_at')
      .whereNull('b.technician_id')
      .whereRaw('COALESCE(o.confirmed_at, o.placed_at) >= NOW() - INTERVAL ? MINUTE', [mins])
      .limit(100)
      .select('o.id', 'o.order_number', this.db.raw('COALESCE(o.confirmed_at, o.placed_at) AS since'))) as { id: number; order_number: string; since: Date }[];
    for (const r of young) {
      const cats = await this.orderCategories(r.id);
      const turn = cats.length ? await this.rings.next('worker', 'WORKER_ACCEPT', Number(r.id), r.since, mins * 60) : null;
      if (turn) await this.offer(r.order_number, cats, turn);
    }
    const late = (await this.db('orders as o')
      .join('service_bookings as b', 'b.order_id', 'o.id')
      .where('o.status', 'SCHEDULED')
      .where('o.order_type', 'SERVICE')
      .whereNull('b.worker_escalated_at')
      .whereRaw('COALESCE(o.confirmed_at, o.placed_at) < NOW() - INTERVAL ? MINUTE', [mins])
      .limit(50)
      .select('o.id', 'o.order_number', 'o.confirmed_at', 'o.placed_at', 'b.id as booking_id')) as { id: number; order_number: string; confirmed_at: Date | null; placed_at: Date; booking_id: number }[];
    let n = 0;
    for (const r of late) {
      if (!(await this.orderCategories(r.id)).length) continue; // an ordinary service visit — the admin assigns those
      const busy = await this.db('delivery_assignments').where({ order_id: r.id }).whereIn('status', ACTIVE).first('id');
      if (busy) continue;
      await this.db('service_bookings').where({ id: r.booking_id }).whereNull('worker_escalated_at').update({ worker_escalated_at: this.db.fn.now() });
      await this.alertAdmin(r.id, r.order_number, 'NOT_ACCEPTED', r.confirmed_at ?? r.placed_at);
      n++;
    }
    return `escalated ${n} (${istDate()})`;
  }

  // ── admin ──
  async list(): Promise<unknown[]> {
    const rows = (await this.db('users as u')
      .leftJoin('worker_profiles as w', 'w.user_id', 'u.id')
      .where(holdsRole('u', 'WORKER'))
      .orderBy('u.name')
      .limit(500)
      .select('u.id', 'u.name', 'u.status', 'w.is_available')) as { id: number; name: string | null; status: string; is_available: number | null }[];
    const skills = rows.length ? ((await this.db('worker_skills').whereIn('user_id', rows.map((r) => r.id)).select('user_id', 'category_id')) as { user_id: number; category_id: number }[]) : [];
    const done = rows.length
      ? ((await this.db('delivery_assignments').whereIn('rider_id', rows.map((r) => r.id)).where({ job_type: 'SERVICE_VISIT', status: 'DELIVERED' }).groupBy('rider_id').select('rider_id', this.db.raw('COUNT(*) AS n'))) as { rider_id: number; n: number }[])
      : [];
    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      status: r.status,
      available: !!Number(r.is_available ?? 0),
      skillIds: skills.filter((s) => Number(s.user_id) === Number(r.id)).map((s) => Number(s.category_id)),
      jobsDone: Number(done.find((d) => Number(d.rider_id) === Number(r.id))?.n ?? 0),
    }));
  }
}
