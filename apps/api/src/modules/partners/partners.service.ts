import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { PartnerRole } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { conflict, notFound } from '../../common/errors';
import { localPhone } from '../../common/utils/phone';
import type { AuthUser } from '../../common/types';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { IdentityService } from '../identity/identity.service';
import { NotificationService } from '../notifications/notification.service';
import { TokenService } from '../auth/token.service';
import { StaffService } from '../staff/staff.service';
import type { ApplyDto } from './partners.schemas';

const PAGE = 50;
const FEATURE = 'feature_partner_apply_enabled';
const ROLE_HI: Record<PartnerRole, string> = { SELLER: 'सेलर (दुकान)', WORKER: 'वर्कर (मज़दूर/कारीगर)', DELIVERY_BOY: 'डिलीवरी पार्टनर' };

interface AppRow {
  id: number;
  user_id: number;
  requested_role: PartnerRole;
  status: string;
}

/**
 * Seller / worker / rider applications (v2 §3).
 *
 * The rule this whole file exists to keep: a role is never taken, it is given. The applicant only
 * ever writes a row saying what he would like; `users.role` changes in exactly one place —
 * `approve()` — under the reviewer's permission, inside the same transaction as the audit entry,
 * and every session of the applicant is revoked so his next request carries the new role from the
 * database, not from an old token.
 */
@Injectable()
export class PartnersService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly identity: IdentityService,
    private readonly notify: NotificationService,
    private readonly tokens: TokenService,
    private readonly staff: StaffService,
  ) {}

  /** While the owner keeps the feature OFF the public endpoints do not exist (404, not 403). */
  private async assertOpen(): Promise<void> {
    if (!(await this.settings.bool(FEATURE, false))) throw notFound();
  }

  async apply(user: AuthUser, dto: ApplyDto, ip: string): Promise<{ id: number; status: 'PENDING' }> {
    await this.assertOpen();
    if (user.role !== 'CUSTOMER') throw conflict('आपका खाता पहले से एक भूमिका में है — आवेदन की ज़रूरत नहीं', undefined, 'Your account already has a role — no application needed');
    const id = await this.db.transaction(async (trx) => {
      // Lock the applicant so two taps of "submit" cannot create two PENDING rows.
      await trx('users').where({ id: user.id }).forUpdate().first('id');
      const open = await trx('partner_applications').where({ user_id: user.id, status: 'PENDING' }).first('id');
      if (open) throw conflict('आपका एक आवेदन पहले से जाँच में है', { applicationId: open.id }, 'You already have an application under review');
      const [newId] = await trx('partner_applications').insert({
        user_id: user.id,
        requested_role: dto.requestedRole,
        full_name: dto.fullName,
        business_name: dto.businessName ?? null,
        village_text: dto.villageText,
        about: dto.about ?? null,
        ip_address: ip.slice(0, 45),
      });
      await this.audit.log({ actorId: user.id, actorRole: user.role, action: 'partner.apply', entityType: 'partner_application', entityId: newId, after: { requestedRole: dto.requestedRole }, ip }, trx);
      return newId as number;
    });
    await this.notify
      .sendToPermission('partners.review', { type: 'partner.applied', title: 'नया आवेदन', body: `${dto.fullName} — ${ROLE_HI[dto.requestedRole as PartnerRole]}`, linkUrl: '/admin/partners', channels: ['IN_APP', 'PUSH'], dedupeKey: `partner:${id}` })
      .catch(() => undefined); // a notification failure must never undo an accepted application
    return { id, status: 'PENDING' };
  }

  async mine(user: AuthUser): Promise<unknown[]> {
    await this.assertOpen();
    const rows = await this.db('partner_applications')
      .where({ user_id: user.id })
      .orderBy('id', 'desc')
      .limit(10)
      .select('id', 'requested_role', 'status', 'full_name', 'business_name', 'village_text', 'review_note', 'created_at', 'reviewed_at');
    return rows.map((r) => ({
      id: r.id,
      requestedRole: r.requested_role,
      status: r.status,
      fullName: r.full_name,
      businessName: r.business_name,
      villageText: r.village_text,
      reviewNote: r.review_note,
      createdAt: r.created_at,
      reviewedAt: r.reviewed_at,
    }));
  }

  async withdraw(user: AuthUser, id: number): Promise<void> {
    await this.assertOpen();
    const n = await this.db('partner_applications').where({ id, user_id: user.id, status: 'PENDING' }).update({ status: 'WITHDRAWN' });
    if (!n) throw notFound(); // someone else's, already decided, or never existed — all look the same
  }

  async list(status: string | undefined, page: number): Promise<{ items: unknown[]; meta: { page: number; perPage: number; total: number } }> {
    const base = this.db('partner_applications as a').join('users as u', 'u.id', 'a.user_id');
    if (status) base.where('a.status', status);
    const [{ total }] = (await base.clone().count({ total: 'a.id' })) as { total: number }[];
    const rows = await base
      .clone()
      .leftJoin('users as r', 'r.id', 'a.reviewed_by')
      .orderBy([{ column: 'a.status', order: 'desc' }, { column: 'a.id', order: 'desc' }])
      .limit(PAGE)
      .offset((page - 1) * PAGE)
      .select('a.id', 'a.user_id', 'u.phone', 'u.role as current_role', 'a.requested_role', 'a.status', 'a.full_name', 'a.business_name', 'a.village_text', 'a.about', 'a.review_note', 'a.created_at', 'a.reviewed_at', 'r.name as reviewer_name');
    return {
      items: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        phone: localPhone(r.phone),
        currentRole: r.current_role,
        requestedRole: r.requested_role,
        status: r.status,
        fullName: r.full_name,
        businessName: r.business_name,
        villageText: r.village_text,
        about: r.about,
        reviewNote: r.review_note,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at,
        reviewerName: r.reviewer_name,
      })),
      meta: { page, perPage: PAGE, total: Number(total) },
    };
  }

  /** The one place a CUSTOMER becomes a SELLER / WORKER / DELIVERY_BOY. */
  async approve(id: number, actor: AuthUser, note: string | undefined, ip: string): Promise<void> {
    const userId = await this.db.transaction(async (trx) => {
      const app = await this.lockPending(trx, id);
      const u = await trx('users').where({ id: app.user_id }).forUpdate().first('id', 'role', 'status', 'phone');
      if (!u) throw notFound();
      // Decided on the account as it is NOW, not as it was when he applied: an admin may have
      // made him staff, or disabled him, in between.
      if (u.role !== 'CUSTOMER') throw conflict('यह खाता अब ग्राहक नहीं है — आवेदन अस्वीकार करें', undefined, 'This account is no longer a customer — reject the application instead');
      if (u.status !== 'ACTIVE') throw conflict('यह खाता बंद है', undefined, 'This account is disabled');
      // Same door StaffService shuts: the Play-review login is a published credential.
      if (this.env.PLAY_REVIEW_PHONE && localPhone(u.phone) === this.env.PLAY_REVIEW_PHONE) {
        throw conflict('यह नंबर Google Play समीक्षा के लिए रखा गया है', undefined, 'This number is reserved for Google Play review access');
      }
      await trx('users').where({ id: u.id }).update({ role: app.requested_role });
      // Riders need a staff profile (duty on/off, COD in hand) for the delivery board to see them.
      if (app.requested_role === 'DELIVERY_BOY' && !(await trx('staff_profiles').where({ user_id: u.id }).first('user_id'))) {
        await trx('staff_profiles').insert({ user_id: u.id, employee_code: await this.staff.nextEmployeeCode(trx) });
      }
      await trx('partner_applications').where({ id }).update({ status: 'APPROVED', reviewed_by: actor.id, reviewed_at: trx.fn.now(), review_note: note ?? null });
      await this.tokens.revokeAll(u.id, 'role_change', trx);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'partner.approve', entityType: 'user', entityId: u.id, before: { role: 'CUSTOMER' }, after: { role: app.requested_role, applicationId: id }, reason: note, ip }, trx);
      return u.id as number;
    });
    this.identity.invalidate(userId);
    await this.notify
      .send({ userId, type: 'partner.approved', title: 'आवेदन मंज़ूर ✓', body: 'दोबारा लॉगिन करें — आपका नया पैनल खुल जाएगा', channels: ['IN_APP', 'PUSH'], dedupeKey: `partner:ok:${id}` })
      .catch(() => undefined);
  }

  async reject(id: number, actor: AuthUser, note: string, ip: string): Promise<void> {
    const userId = await this.db.transaction(async (trx) => {
      const app = await this.lockPending(trx, id);
      await trx('partner_applications').where({ id }).update({ status: 'REJECTED', reviewed_by: actor.id, reviewed_at: trx.fn.now(), review_note: note });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'partner.reject', entityType: 'partner_application', entityId: id, after: { requestedRole: app.requested_role }, reason: note, ip }, trx);
      return app.user_id;
    });
    await this.notify
      .send({ userId, type: 'partner.rejected', title: 'आवेदन पर फ़ैसला', body: note, channels: ['IN_APP'], dedupeKey: `partner:no:${id}` })
      .catch(() => undefined);
  }

  private async lockPending(trx: Knex.Transaction, id: number): Promise<AppRow> {
    const app = (await trx('partner_applications').where({ id }).forUpdate().first('id', 'user_id', 'requested_role', 'status')) as AppRow | undefined;
    if (!app) throw notFound();
    if (app.status !== 'PENDING') throw conflict('इस आवेदन पर फ़ैसला पहले हो चुका है', { status: app.status }, 'This application has already been decided');
    return app;
  }
}
