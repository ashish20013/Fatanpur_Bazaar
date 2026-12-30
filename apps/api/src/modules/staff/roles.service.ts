import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { ACCOUNT_HOLDS, roleWords, SCOPED_ADMIN_DEFAULT_PERMISSIONS, WORKS, type AccountHold, type PersonWorks, type Role, type Work, type WorkState } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { heldRoles, writeRoles } from '../../common/held-role';
import { kindOfShop, type ShopKind } from '../../common/shop-kind';
import { localPhone } from '../../common/utils/phone';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { TokenService } from '../auth/token.service';
import { IdentityService } from '../identity/identity.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';
import { StaffService } from './staff.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { PeopleService } from '../people/people.service';

interface Person {
  id: number;
  name: string | null;
  phone: string;
  role: Role;
  status: string;
  is_global_admin: number;
}
interface Shop {
  id: number;
  kind: ShopKind;
  status: string;
}
type Conn = Knex | Knex.Transaction;

const PANEL: readonly Work[] = ['ADMIN', 'SUPERVISOR'];
const SHOP_OF: Partial<Record<Work, ShopKind>> = { SELLER: 'SHOP', MED_STORE: 'MED', LAB: 'CARE', HOSPITAL: 'CARE' };
/** What must not be left lying when this work ends. */
const HOLDS_OF: Partial<Record<Work, readonly AccountHold[]>> = { DELIVERY_BOY: ['PARCEL', 'RIDE', 'CASH'], WORKER: ['JOB'], DOCTOR: ['PATIENT'], SELLER: ['SHOP_ORDER'], MED_STORE: ['SHOP_ORDER'], LAB: ['SHOP_ORDER'], HOSPITAL: ['SHOP_ORDER'] };

/**
 * C292 (owner 31 Dec) — the Global Admin gives and takes any kind of work, for any number, at any time.
 *
 * A doctor, medical store, test centre, hospital or CSC centre stands on a registration somebody has to look at, so the
 * first time it comes in through the form (partners.approve, board.decidePoster). After that this switch turns it off
 * and on like the rest.
 */
@Injectable()
export class RolesService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly people: PeopleService,
    private readonly staff: StaffService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly identity: IdentityService,
    private readonly tokens: TokenService,
    private readonly gateway: TrackingGateway,
    private readonly notify: NotificationService,
  ) {}

  async works(id: number, actor: AuthUser): Promise<PersonWorks> {
    this.ownerOnly(actor);
    const p = await this.person(this.db, id);
    return { id: Number(p.id), name: p.name, phone: localPhone(p.phone), isOwner: Number(p.is_global_admin) === 1, isActive: p.status === 'ACTIVE', works: await this.states(this.db, id) };
  }

  async set(id: number, work: Work, on: boolean, reason: string, actor: AuthUser, ip: string): Promise<PersonWorks> {
    this.ownerOnly(actor);
    if (!on && (work === 'DELIVERY_BOY' || work === 'WORKER')) await this.people.handBackWork(await this.person(this.db, id), ip, work);
    await this.db.transaction(async (trx) => {
      const p = await this.person(trx, id, true);
      if (p.status !== 'ACTIVE') throw conflict('यह खाता बंद है', undefined, 'This account is blocked');
      const now = (await this.states(trx, id)).find((w) => w.work === work)!.state;
      if ((now === 'ON') === on) return;
      const had = await heldRoles(trx, id);
      const roles = on ? await this.give(trx, p, work, now, had, actor) : await this.take(trx, p, work, had);
      const { after } = await writeRoles(trx, id, roles, actor.id);
      // an old login never saw the second lock, so the panel opens only after a new one
      if (PANEL.includes(work) && id !== actor.id) await this.tokens.revokeAll(id, 'role_change', trx);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: on ? 'roles.give' : 'roles.take', entityType: 'user', entityId: id, before: { roles: had }, after: { work, roles: after }, reason, ip }, trx);
    });
    this.identity.invalidate(id);
    this.gateway.dropUser(id); // his open pages come back by themselves with the roles he has now
    const name = roleWords.hi.works[work];
    await this.notify
      .send({ userId: id, type: 'roles.changed', title: on ? 'नया काम जुड़ा' : 'काम हटाया गया', body: on ? `अब आप "${name}" का काम भी कर सकते हैं` : `"${name}" का काम अब आपके खाते में नहीं है`, channels: ['IN_APP', 'PUSH'], dedupeKey: `role:${id}:${work}:${Date.now()}` })
      .catch(() => undefined);
    return this.works(id, actor);
  }

  private ownerOnly(actor: AuthUser): void {
    if (!isGlobalAdmin(actor)) throw new AppError('FORBIDDEN', { reason: 'भूमिकाएँ सिर्फ़ मुख्य एडमिन (Global Admin) बदल सकते हैं', reasonEn: 'Only the main admin can change roles' });
  }

  private async person(conn: Conn, id: number, lock = false): Promise<Person> {
    const q = conn('users').where({ id });
    if (lock) void q.forUpdate();
    const p = (await q.first('id', 'name', 'phone', 'role', 'status', 'is_global_admin')) as Person | undefined;
    if (!p || p.status === 'DELETED') throw notFound();
    return p;
  }

  private async shops(conn: Conn, userId: number): Promise<Shop[]> {
    const rows = (await conn('sellers').where({ user_id: userId }).whereNot('status', 'ARCHIVED').orderBy('id').select('id', 'status')) as { id: number; status: string }[];
    return Promise.all(rows.map(async (r) => ({ id: Number(r.id), status: r.status, kind: await kindOfShop(conn, Number(r.id)) })));
  }

  private async states(conn: Conn, id: number): Promise<{ work: Work; state: WorkState }[]> {
    const roles = await heldRoles(conn, id);
    const shops = await this.shops(conn, id);
    const care = shops.find((s) => s.kind === 'CARE');
    const centre = care && ((await conn('care_centres').where({ seller_id: care.id }).first('kind')) as { kind: string }).kind;
    const doctor = Boolean(await conn('doctor_profiles').where({ user_id: id }).first('user_id'));
    const csc = (await conn('board_posters').where({ user_id: id, kind: 'CSC' }).first('status')) as { status: string } | undefined;
    const form = (await conn('partner_applications').where({ user_id: id, status: 'PENDING' }).first('requested_role', 'med_licence_no', 'care_kind')) as { requested_role: string; med_licence_no: string | null; care_kind: string | null } | undefined;
    const asked: Work | null = !form ? null : form.med_licence_no ? 'MED_STORE' : form.care_kind ? (form.care_kind === 'HOSPITAL' ? 'HOSPITAL' : 'LAB') : (form.requested_role as Work);
    /** on papers: with them it is a switch, without them the form comes first */
    const paper = (has: boolean, on: boolean, work: Work): WorkState => (has ? (on ? 'ON' : 'OFF') : asked === work ? 'WAITING' : 'FORM');
    const open = (s: Shop | undefined): boolean => s?.status === 'ACTIVE' && roles.includes('SELLER');
    const state = (w: Work): WorkState => {
      switch (w) {
        case 'SELLER': return open(shops.find((s) => s.kind === 'SHOP')) ? 'ON' : 'OFF';
        case 'MED_STORE': return paper(shops.some((s) => s.kind === 'MED'), open(shops.find((s) => s.kind === 'MED')), w);
        case 'LAB': return paper(Boolean(centre && centre !== 'HOSPITAL'), open(care), w);
        case 'HOSPITAL': return paper(centre === 'HOSPITAL', open(care), w);
        case 'DOCTOR': return paper(doctor, roles.includes('DOCTOR'), w);
        case 'CSC': return csc?.status === 'PENDING' ? 'WAITING' : paper(csc?.status === 'APPROVED' || csc?.status === 'STOPPED', csc?.status === 'APPROVED', w);
        default: return roles.includes(w) ? 'ON' : 'OFF';
      }
    };
    return WORKS.map((work) => ({ work, state: state(work) }));
  }

  private async give(trx: Knex.Transaction, p: Person, work: Work, now: WorkState, had: Role[], actor: AuthUser): Promise<Role[]> {
    if (now === 'WAITING') throw conflict('इनका फ़ॉर्म जाँच में है, वहीं से मंज़ूर करें', undefined, 'Their form is under review; approve it there');
    if (now === 'FORM') throw new AppError('BUSINESS_RULE', { reason: roleWords.hi.form, reasonEn: roleWords.en.form });
    // Its login code is printed in the Play Console for strangers to use, so this number never becomes anything but a customer.
    if (this.env.PLAY_REVIEW_PHONE && localPhone(p.phone) === this.env.PLAY_REVIEW_PHONE) throw conflict('यह नंबर Google Play समीक्षा के लिए रखा गया है', undefined, 'This number is reserved for Google Play review access');

    if (work === 'CSC') {
      await trx('board_posters').where({ user_id: p.id, kind: 'CSC' }).update({ status: 'APPROVED', reason: null, reviewed_by: actor.id, reviewed_at: trx.fn.now() });
      return had;
    }
    const kind = SHOP_OF[work];
    if (kind) {
      const shop = (await this.shops(trx, p.id)).find((s) => s.kind === kind);
      if (shop) await trx('sellers').where({ id: shop.id }).update({ status: 'ACTIVE', paused_with_account: 0 });
      else await this.openShop(trx, p, actor);
      return [...had, 'SELLER'];
    }
    if (work === 'ADMIN') {
      if (!(await this.settings.bool('allow_admin_creation', false))) throw new AppError('FORBIDDEN', { reason: 'नया एडमिन बनाने का स्विच बंद है — Settings में allow_admin_creation चालू करें', reasonEn: 'Admin creation is switched off — turn on allow_admin_creation in Settings' });
      await trx('user_permissions').where({ user_id: p.id }).delete();
      await trx('user_permissions').insert(SCOPED_ADMIN_DEFAULT_PERMISSIONS.map((permission_code) => ({ user_id: p.id, permission_code, granted: 1, granted_by: actor.id })));
    }
    if (work === 'DOCTOR') await trx('doctor_profiles').where({ user_id: p.id }).update({ is_listed: 1 });
    if ((PANEL.includes(work) || work === 'DELIVERY_BOY') && !(await trx('staff_profiles').where({ user_id: p.id }).first('user_id'))) {
      await trx('staff_profiles').insert({ user_id: p.id, employee_code: await this.staff.nextEmployeeCode(trx) });
    }
    return [...had, work as Role];
  }

  private async take(trx: Knex.Transaction, p: Person, work: Work, had: Role[]): Promise<Role[]> {
    if (work === 'ADMIN' && Number(p.is_global_admin) === 1) throw new AppError('FORBIDDEN', { reason: 'मुख्य एडमिन का एडमिन काम नहीं हटता', reasonEn: 'The main admin always stays an admin' });
    const kind = SHOP_OF[work];
    const shops = await this.shops(trx, p.id);
    const mine = shops.filter((s) => s.kind === kind).map((s) => s.id);
    const left = (await this.people.partnerHolds(p.id, trx('sellers').whereIn('id', mine).select('id'))).filter((h) => HOLDS_OF[work]?.includes(h));
    if (left.length) throw conflict(`पहले यह पूरा करवाएँ: ${left.map((h) => ACCOUNT_HOLDS[h].hi).join(', ')}`, { holds: left }, `Finish this first: ${left.map((h) => ACCOUNT_HOLDS[h].en).join(', ')}`);

    if (work === 'CSC') {
      await trx('board_posters').where({ user_id: p.id, kind: 'CSC' }).update({ status: 'STOPPED', reason: 'मुख्य एडमिन ने रोका' });
      return had;
    }
    if (kind) {
      await trx('sellers').whereIn('id', mine).update({ status: 'PAUSED' });
      return shops.some((s) => s.kind !== kind && s.status === 'ACTIVE') ? had : had.filter((r) => r !== 'SELLER');
    }
    if (work === 'DELIVERY_BOY') await trx('staff_profiles').where({ user_id: p.id }).update({ is_available: 0 });
    if (work === 'WORKER') await trx('worker_profiles').where({ user_id: p.id }).update({ is_available: 0 });
    if (work === 'DOCTOR') await trx('doctor_profiles').where({ user_id: p.id }).update({ is_listed: 0, is_available: 0 });
    return had.filter((r) => r !== work);
  }

  /** An empty shop in his name; he (or the admin under Shops) fills in the rest. Nothing sells until an offer is approved. */
  private async openShop(trx: Knex.Transaction, p: Person, actor: AuthUser): Promise<void> {
    await trx('sellers').insert({ user_id: p.id, name: p.name?.trim() || `दुकान ${p.id}`, slug: `dukan-${p.id}-${Date.now().toString(36)}`, is_default: 0, status: 'ACTIVE', commission_pct: String(await this.settings.num('seller_commission_pct', 10)), cod_enabled: 1, rating_avg: 0, created_by: actor.id });
  }
}
