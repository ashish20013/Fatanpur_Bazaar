import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { emailKey, maskEmail } from '@fb/shared-types';
import type { AccountActionResult, AccountHold, BlockedNumber, PersonRow, Role, UserStatus } from '@fb/shared-types';
import { holdsRole } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { Log } from '../../common/logger';
import { hasPhone, localPhone, maskPhone } from '../../common/utils/phone';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { DeliveryService } from '../delivery/delivery.service';
import { IdentityService } from '../identity/identity.service';
import { CronService } from '../jobs/cron.service';
import { MedTripsService } from '../medical/med-trips.service';
import { RidesService } from '../rides/rides.service';
import { ContactService } from '../auth/contact.service';
import { TokenService } from '../auth/token.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { UsersService } from '../users/users.service';
import { WorkersService } from '../workers/workers.service';
import { numberHash } from './blocked-number';

interface Target {
  id: number;
  phone: string;
  login_email: string | null;
  role: Role;
  status: UserStatus;
  is_global_admin: number;
}
export interface PeopleQuery {
  q?: string;
  role?: Role;
  status?: 'ACTIVE' | 'DISABLED';
  page: number;
  perPage: number;
}

const HANDED_BACK_NOTE = 'खाता बंद किया गया';

/**
 * C267 (owner 29 Dec) — any customer, partner or staff member can be blocked or removed at any time, and it takes
 * hold at once: sessions, sockets and push end with the same call, and work he had not started goes to others.
 *
 * Removing also has to wait for money and parcels that belong to somebody else. The account stays blocked meanwhile
 * and `accounts:remove-waiting` finishes the job as soon as nothing is open.
 */
@Injectable()
export class PeopleService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
    private readonly identity: IdentityService,
    private readonly tokens: TokenService,
    private readonly gateway: TrackingGateway,
    private readonly users: UsersService,
    private readonly delivery: DeliveryService,
    private readonly rides: RidesService,
    private readonly medTrips: MedTripsService,
    private readonly workers: WorkersService,
    private readonly cron: CronService,
    private readonly contacts: ContactService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'accounts:remove-waiting', schedule: { everyMinutes: 60 }, run: async () => `${await this.removeWaiting()} removed` });
  }

  async list(q: PeopleQuery, actor: AuthUser): Promise<{ items: PersonRow[]; total: number }> {
    const base = this.db('users as u').whereNot('u.status', 'DELETED');
    if (!this.may(actor, 'customers.view')) base.whereNot('u.role', 'CUSTOMER');
    if (!this.may(actor, 'staff.view')) base.where('u.role', 'CUSTOMER');
    if (q.role) base.where(q.role === 'CUSTOMER' ? (b) => b.where('u.role', 'CUSTOMER') : holdsRole('u', q.role));
    if (q.status) base.where('u.status', q.status);
    if (q.q) base.where((w) => w.where('u.name', 'like', `%${q.q}%`).orWhere('u.email', 'like', `%${q.q}%`).orWhere('u.login_email', emailKey(q.q!.toLowerCase())).orWhere((p) => p.where('u.phone', 'like', `%${q.q}%`).where('u.phone', 'like', '91%')));
    const [{ total }] = (await base.clone().count({ total: '*' })) as { total: number }[];
    const rows = (await base
      .clone()
      .leftJoin('users as b', 'b.id', 'u.disabled_by')
      .orderBy('u.id', 'desc')
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage)
      .select('u.id', 'u.name', 'u.phone', 'u.email', 'u.login_email', 'u.login_email_at', 'u.role', 'u.status', 'u.is_global_admin', 'u.created_at', 'u.last_login_at', 'u.disabled_at', 'u.disable_reason', 'u.removal_requested_at', 'b.name as blocked_by')
      .select(this.db.raw("(SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id AND o.status IN ('DELIVERED','COMPLETED')) AS delivered"))) as (Target & Record<string, unknown>)[];
    const date = (d: unknown): string | null => (d ? new Date(d as string).toISOString() : null);
    return {
      total: Number(total),
      items: rows.map((r) => ({
        id: Number(r.id),
        name: (r.name as string | null) ?? null,
        phone: localPhone(r.phone),
        email: r.login_email ? ((r.email as string | null) ?? r.login_email) : null,
        emailProved: Boolean(r.login_email_at),
        role: r.role,
        status: r.status,
        isOwner: Number(r.is_global_admin) === 1,
        joinedAt: date(r.created_at)!,
        lastLoginAt: date(r.last_login_at),
        deliveredOrders: Number(r.delivered),
        blockedAt: date(r.disabled_at),
        blockedBy: (r.blocked_by as string | null) ?? null,
        blockReason: (r.disable_reason as string | null) ?? null,
        removalAskedAt: date(r.removal_requested_at),
        canBlock: this.refusal(r, actor) === null,
        canRemove: this.refusal(r, actor) === null && this.may(actor, 'accounts.remove'),
        canLinkEmail: this.mailRefusal(r, actor) === null,
      })),
    };
  }

  async block(id: number, reason: string, actor: AuthUser, ip: string): Promise<AccountActionResult> {
    const target = await this.target(id, actor);
    if (target.status === 'ACTIVE') {
      await this.db.transaction(async (trx) => {
        if (target.role === 'ADMIN' && !(await trx('users').where({ role: 'ADMIN', status: 'ACTIVE' }).whereNot({ id }).forUpdate().first('id'))) {
          throw conflict('सिस्टम में कम से कम एक एडमिन ज़रूरी है', undefined, 'The system needs at least one active admin');
        }
        await trx('users').where({ id }).update({ status: 'DISABLED', disabled_at: trx.fn.now(), disabled_by: actor.id, disable_reason: reason });
        await trx('staff_profiles').where({ user_id: id }).update({ is_available: 0 });
        await trx('sellers').where({ user_id: id, status: 'ACTIVE' }).update({ status: 'PAUSED', paused_with_account: 1 });
        await trx('device_tokens').where({ user_id: id }).update({ is_active: 0 });
        await trx('push_subscriptions').where({ user_id: id }).delete();
        await this.tokens.revokeAll(id, 'disabled', trx);
        await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'account.block', entityType: 'user', entityId: id, before: { status: 'ACTIVE' }, after: { status: 'DISABLED', role: target.role, phone: maskPhone(target.phone) }, reason, ip }, trx);
      });
    }
    this.identity.invalidate(id);
    this.gateway.dropUser(id);
    const handedBack = await this.handBackWork(target, ip);
    return { status: 'DISABLED', handedBack, holds: await this.holds(id) };
  }

  async unblock(id: number, actor: AuthUser, ip: string): Promise<AccountActionResult> {
    await this.target(id, actor);
    await this.db.transaction(async (trx) => {
      await trx('users').where({ id }).update({ status: 'ACTIVE', disabled_at: null, disabled_by: null, disable_reason: null, removal_requested_at: null, removal_requested_by: null });
      await trx('sellers').where({ user_id: id, paused_with_account: 1 }).update({ status: 'ACTIVE', paused_with_account: 0 });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'account.unblock', entityType: 'user', entityId: id, after: { status: 'ACTIVE' }, ip }, trx);
    });
    this.identity.invalidate(id);
    return { status: 'ACTIVE', handedBack: 0, holds: [] };
  }

  /** Blocks at once and removes when nothing is open. `blockNumber` also stops the number from opening a new account. */
  async remove(id: number, b: { reason: string; blockNumber: boolean }, actor: AuthUser, ip: string): Promise<AccountActionResult> {
    const target = await this.target(id, actor);
    const blocked = await this.block(id, b.reason, actor, ip);
    if (b.blockNumber && hasPhone(target.phone)) await this.blockContact(target.phone, maskPhone(target.phone), b.reason, actor, ip);
    if (b.blockNumber && target.login_email) await this.blockContact(target.login_email, maskEmail(target.login_email).slice(-20), b.reason, actor, ip);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'account.remove_ask', entityType: 'user', entityId: id, after: { role: target.role, phone: maskPhone(target.phone), waitingFor: blocked.holds }, reason: b.reason, ip });
    if (blocked.holds.length) {
      await this.db('users').where({ id }).update({ removal_requested_at: this.db.fn.now(), removal_requested_by: actor.id });
      return blocked;
    }
    await this.erase(target, b.reason);
    return { ...blocked, status: 'DELETED' };
  }

  /** C305 — which email opens this account. An admin may decide it for customers and partners, only the owner for the panel's own people. */
  async setEmail(id: number, email: string | null, actor: AuthUser, ip: string): Promise<void> {
    const target = await this.target(id, actor, (t) => this.mailRefusal(t, actor));
    await this.contacts.setByAdmin(target, email, actor, ip);
    this.identity.invalidate(id);
  }

  private mailRefusal(t: { id: number; role: Role; is_global_admin: number }, actor: AuthUser): AppError | null {
    if (isGlobalAdmin(actor)) return Number(t.is_global_admin) === 1 && Number(t.id) !== actor.id ? new AppError('FORBIDDEN') : null;
    if (!actor.permissions.has('accounts.link_email')) return new AppError('FORBIDDEN');
    if (t.role === 'ADMIN' || t.role === 'SUPERVISOR') return new AppError('FORBIDDEN', {}, { hi: 'एडमिन और सुपरवाइज़र के खाते में ईमेल सिर्फ़ मुख्य एडमिन जोड़ सकते हैं', en: 'Only the main admin can set the email of an admin or a supervisor' });
    return this.refusal(t, actor);
  }

  async blockedNumbers(): Promise<BlockedNumber[]> {
    const rows = (await this.db('blocked_numbers as n').leftJoin('users as u', 'u.id', 'n.blocked_by').orderBy('n.id', 'desc').limit(200).select('n.id', 'n.hint', 'n.reason', 'n.created_at', 'u.name as by')) as { id: number; hint: string; reason: string | null; created_at: string; by: string | null }[];
    return rows.map((r) => ({ id: Number(r.id), hint: r.hint, reason: r.reason, blockedAt: new Date(r.created_at).toISOString(), by: r.by }));
  }

  async freeNumber(id: number, actor: AuthUser, ip: string): Promise<void> {
    const row = (await this.db('blocked_numbers').where({ id }).first('hint')) as { hint: string } | undefined;
    if (!row) throw notFound();
    await this.db('blocked_numbers').where({ id }).delete();
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'account.number_free', entityType: 'blocked_number', entityId: id, before: { hint: row.hint }, ip });
  }

  async removeWaiting(): Promise<number> {
    const rows = (await this.db('users').where({ status: 'DISABLED' }).whereNotNull('removal_requested_at').limit(50).select('id', 'phone', 'login_email', 'role', 'status', 'is_global_admin', 'disable_reason')) as (Target & { disable_reason: string | null })[];
    let n = 0;
    for (const r of rows) {
      if ((await this.holds(r.id)).length) continue;
      await this.erase(r, r.disable_reason ?? 'removed by the shop');
      n++;
    }
    return n;
  }

  // ───────────── who may do this to whom ─────────────

  private may(actor: AuthUser, code: Parameters<AuthUser['permissions']['has']>[0]): boolean {
    return isGlobalAdmin(actor) || actor.permissions.has(code);
  }

  private refusal(t: { id: number; role: Role; is_global_admin: number }, actor: AuthUser): AppError | null {
    if (Number(t.is_global_admin) === 1) return new AppError('FORBIDDEN', { reason: 'मुख्य एडमिन का खाता यहाँ से नहीं बदला जा सकता', reasonEn: 'The main admin account cannot be changed from here' });
    if (Number(t.id) === actor.id) return new AppError('FORBIDDEN', { reason: 'अपना खाता यहाँ से बंद नहीं कर सकते', reasonEn: 'You cannot block your own account' });
    if (t.role === 'ADMIN' && !isGlobalAdmin(actor)) return new AppError('FORBIDDEN', { reason: 'एडमिन खाते सिर्फ़ मुख्य एडमिन (मालिक) संभाल सकते हैं', reasonEn: 'Only the main admin (the owner) can manage admin accounts' });
    if (t.role === 'CUSTOMER') return this.may(actor, 'customers.manage') ? null : new AppError('FORBIDDEN');
    if (this.may(actor, 'staff.manage')) return null;
    if (this.may(actor, 'staff.manage_riders')) return t.role === 'DELIVERY_BOY' ? null : new AppError('FORBIDDEN', { reason: 'आप सिर्फ़ डिलीवरी पार्टनर संभाल सकते हैं', reasonEn: 'You can manage delivery partners only' });
    return new AppError('FORBIDDEN');
  }

  private async target(id: number, actor: AuthUser, refuse = (t: Target): AppError | null => this.refusal(t, actor)): Promise<Target> {
    const t = (await this.db('users').where({ id }).first('id', 'phone', 'login_email', 'role', 'status', 'is_global_admin')) as Target | undefined;
    if (!t || t.status === 'DELETED') throw notFound();
    const no = refuse(t);
    if (no) throw no;
    return t;
  }

  // ───────────── what he leaves behind ─────────────

  /** Work he had only accepted goes back to the others; what he has already picked up shows as a hold. `only` = one of his roles ends, not the account. */
  async handBackWork(t: Pick<Target, 'id' | 'phone'>, ip: string, only?: 'DELIVERY_BOY' | 'WORKER'): Promise<number> {
    const as = (role: Role): AuthUser => ({ id: t.id, role, roles: [role], status: 'DISABLED', name: null, phone: t.phone, permissions: new Set(), isGlobalAdmin: false });
    const [rider, worker] = [as('DELIVERY_BOY'), as('WORKER')];
    const work: [string, () => Promise<unknown>][] = [];
    for (const a of (await this.db('delivery_assignments').where({ rider_id: t.id, job_type: 'DELIVERY' }).whereIn('status', ['OFFERED', 'ACCEPTED']).select('id', 'rider_id', 'status', 'order_id')) as { id: number; rider_id: number; status: string; order_id: number }[]) {
      work.push(['delivery', () => this.delivery.reject(a, HANDED_BACK_NOTE, rider)]);
    }
    const jobs = (await this.db('delivery_assignments as a').join('orders as o', 'o.id', 'a.order_id').where({ 'a.rider_id': t.id, 'a.job_type': 'SERVICE_VISIT', 'o.status': 'ASSIGNED' }).whereIn('a.status', ['OFFERED', 'ACCEPTED']).pluck('o.order_number')) as string[];
    for (const no of jobs) work.push(['job', () => this.workers.giveBack(worker, no, HANDED_BACK_NOTE, ip)]);
    for (const no of (await this.db('rides').where({ rider_id: t.id }).whereIn('status', ['ACCEPTED', 'ARRIVED']).pluck('ride_number')) as string[]) work.push(['ride', () => this.rides.giveBack(rider, no, HANDED_BACK_NOTE, ip)]);
    for (const trip of (await this.db('med_trips').where({ rider_id: t.id, status: 'TAKEN' }).pluck('id')) as number[]) work.push(['medicine', () => this.medTrips.giveBack(rider, trip, HANDED_BACK_NOTE, ip)]);
    let done = 0;
    for (const [kind, give] of work) {
      if (only && (kind === 'job') !== (only === 'WORKER')) continue;
      try {
        await give();
        done++;
      } catch (e) {
        // the block itself stands; this one shows up in the holds for the admin to settle
        Log.warn('people.hand_back_failed', { userId: t.id, kind, err: String(e) });
      }
    }
    return done;
  }

  private async holds(id: number): Promise<AccountHold[]> {
    const own = (await this.users.deletionPreview(id)).holds;
    return [...new Set([...own, ...(await this.partnerHolds(id, this.db('sellers').where({ user_id: id }).select('id')))])];
  }

  /** What he still has open for others as a rider, worker, doctor, or in these shops of his. */
  async partnerHolds(id: number, shop: Knex.QueryBuilder): Promise<AccountHold[]> {
    const has = async (q: Knex.QueryBuilder): Promise<boolean> => Boolean(await q.first(this.db.raw('1')));
    const partner: [AccountHold, Knex.QueryBuilder][] = [
      ['PARCEL', this.db('delivery_assignments').where({ rider_id: id, job_type: 'DELIVERY' }).whereIn('status', ['OFFERED', 'ACCEPTED', 'PICKED_UP'])],
      ['PARCEL', this.db('med_trips').where({ rider_id: id }).whereIn('status', ['TAKEN', 'PICKED'])],
      ['RIDE', this.db('rides').where({ rider_id: id }).whereIn('status', ['ACCEPTED', 'ARRIVED', 'STARTED'])],
      ['JOB', this.db('delivery_assignments').where({ rider_id: id, job_type: 'SERVICE_VISIT' }).whereIn('status', ['OFFERED', 'ACCEPTED', 'PICKED_UP'])],
      ['CASH', this.db('staff_profiles').where({ user_id: id }).where('cod_in_hand', '>', 0)],
      ['SHOP_ORDER', this.db('order_seller_tasks').whereIn('seller_id', shop.clone()).whereIn('status', ['NEW', 'ACCEPTED'])],
      ['SHOP_ORDER', this.db('med_orders').whereIn('seller_id', shop.clone()).whereIn('status', ['PLACED', 'ACCEPTED', 'READY', 'OUT'])],
      ['SHOP_ORDER', this.db('care_bookings').whereIn('seller_id', shop.clone()).whereIn('status', ['BOOKED', 'ACCEPTED', 'COMING', 'DONE'])],
      ['SHOP_MONEY', this.db('seller_ledger').whereIn('seller_id', shop.clone()).whereNull('payout_id').groupBy('seller_id').havingRaw('SUM(net) > 0')],
      ['PATIENT', this.db('consultations').where({ doctor_id: id, status: 'CONFIRMED' })],
    ];
    const found = new Set<AccountHold>();
    for (const [code, q] of partner) if (!found.has(code) && (await has(q))) found.add(code);
    return [...found];
  }

  private async erase(t: Target, reason: string): Promise<void> {
    if (t.role === 'CUSTOMER') {
      await this.users.erase(t.id, reason);
    } else {
      await this.users.erase(t.id, reason, async (trx) => {
        await trx('user_permissions').where({ user_id: t.id }).delete();
        await trx('user_roles').where({ user_id: t.id }).delete();
        await trx('staff_profiles').where({ user_id: t.id }).update({ is_available: 0, vehicle_number: null, notes: null });
        await trx('worker_profiles').where({ user_id: t.id }).update({ is_available: 0, about: null });
        await trx('doctor_profiles').where({ user_id: t.id }).update({ is_listed: 0, is_available: 0 });
        await trx('sellers').where({ user_id: t.id }).update({ status: 'ARCHIVED', paused_with_account: 0 });
      });
    }
    this.gateway.dropUser(t.id);
    Log.warn('people.removed', { userId: t.id, role: t.role });
  }

  /** A number or an email address: neither may open an account again. */
  private async blockContact(value: string, hint: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db('blocked_numbers').insert({ phone_hash: numberHash(value, this.env), hint, reason, blocked_by: actor.id }).onConflict('phone_hash').merge(['reason', 'blocked_by']);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'account.number_block', entityType: 'user', after: { hint }, reason, ip });
  }
}
