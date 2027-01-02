import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { careLawPapers, type CareType, type PartnerRole, type Role } from '@fb/shared-types';
import { heldRoles, writeRoles, notOwn } from '../../common/held-role';
import { kindOfShop, type ShopKind } from '../../common/shop-kind';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound, rule } from '../../common/errors';
import { hasPhone, localPhone, normalizePhone } from '../../common/utils/phone';
import { sealBank } from '../../common/utils/secretbox';
import { LocationService } from '../location/location.service';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { IdentityService } from '../identity/identity.service';
import { NotificationService } from '../notifications/notification.service';
import { TokenService } from '../auth/token.service';
import { StaffService } from '../staff/staff.service';
import { CareService } from '../care/care.service';
import type { ApplyDto, ShopKyc } from './partners.schemas';
import { KYC_KINDS } from './kyc-documents.service';
import { dateOnly, istDate } from '../../common/utils/time';

const PAGE = 50;
const ROLE_HI: Record<PartnerRole, string> = { SELLER: 'सेलर (दुकान)', WORKER: 'वर्कर (मज़दूर/कारीगर)', DELIVERY_BOY: 'डिलीवरी पार्टनर', DOCTOR: 'डॉक्टर' };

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
const shopKind = (med: Record<string, unknown>, care: Record<string, unknown>): ShopKind => (med.med_licence_no ? 'MED' : care.care_kind ? 'CARE' : 'SHOP');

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
    private readonly location: LocationService,
    private readonly care: CareService,
    @Inject(CACHE) private readonly cache: ICacheProvider,
  ) {}

  /** While the owner keeps the feature OFF the public endpoints do not exist (404, not 403). */
  private async assertOpen(): Promise<void> {
    if (!(await this.settings.feature('partner_apply'))) throw notFound();
  }

  async apply(user: AuthUser, dto: ApplyDto, ip: string): Promise<{ id: number; status: 'PENDING' }> {
    await this.assertOpen();
    if (!hasPhone(user.phone)) throw rule('पहले अपने खाते में मोबाइल नंबर जोड़ें (मेरा खाता → प्रोफ़ाइल)। काम के लिए आपसे उसी पर बात होगी।', undefined, 'Add a mobile number to your account first (My account → Profile). It is needed for this work.');
    const kyc = dto.requestedRole === 'SELLER' && dto.shop ? await this.kycColumns(user.id, dto.shop) : {};
    const doc = dto.requestedRole === 'DOCTOR' ? await this.doctorColumns(dto) : {};
    // v2 P9b — an unknown slug is simply dropped (it only tells the reviewer where the shop came from)
    const cat = dto.categorySlug ? ((await this.db('categories').where({ slug: dto.categorySlug }).first('id', 'name', 'name_hi', 'feature_key')) as { id: number; name: string; name_hi: string | null; feature_key: string | null } | undefined) : undefined;
    const med = dto.requestedRole === 'SELLER' && cat?.feature_key === 'medstore' ? await this.medColumns(dto) : {};
    const care = dto.requestedRole === 'SELLER' && (cat?.feature_key === 'labs' || cat?.feature_key === 'hospital') ? await this.careColumns(dto, cat.feature_key === 'hospital') : {};
    // C292 — one number may do several kinds of work, but each only once
    const has = dto.requestedRole === 'SELLER' ? await this.shopOfKind(this.db, user.id, shopKind(med, care)) : user.roles.includes(dto.requestedRole as Role);
    if (has) throw conflict('यह काम आपके खाते में पहले से है — आवेदन की ज़रूरत नहीं', undefined, 'Your account already has this work — no application needed');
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
        category_id: cat?.id ?? null,
        ip_address: ip.slice(0, 45),
        ...kyc,
        ...doc,
        ...med,
        ...care,
      });
      await this.audit.log({ actorId: user.id, actorRole: user.role, action: 'partner.apply', entityType: 'partner_application', entityId: newId, after: { requestedRole: dto.requestedRole }, ip }, trx);
      return newId as number;
    });
    await this.notify
      .sendToPermission('partners.review', { type: 'partner.applied', title: 'नया आवेदन', body: `${dto.fullName} — ${ROLE_HI[dto.requestedRole as PartnerRole]}${cat ? ` · ${cat.name_hi ?? cat.name}` : ''}`, linkUrl: '/admin/partners', channels: ['IN_APP', 'PUSH'], dedupeKey: `partner:${id}` })
      .catch(() => undefined); // a notification failure must never undo an accepted application
    return { id, status: 'PENDING' };
  }

  /** KYC → columns. The pin is decided by the server (GPS_CONFIRMED only if unmoved); the bank goes in sealed. */
  private async kycColumns(userId: number, k: ShopKyc): Promise<Record<string, unknown>> {
    const pin = await this.location.decidePin(userId, k.pin, 'shop.pin');
    return {
      shop_address: k.address,
      gstin: k.gstin ?? null,
      fssai: k.fssai ?? null,
      aadhaar_last4: k.aadhaarLast4 ?? null,
      pin_lat: pin.lat,
      pin_lng: pin.lng,
      pin_source: pin.source,
      pin_accuracy_m: pin.accuracyM,
      bank_enc: sealBank(JSON.stringify(k.bank)),
      bank_last4: k.bank.account.slice(-4),
      bank_ifsc: k.bank.ifsc,
    };
  }

  /** C203 — a medical store: its drug licence must still be running. */
  private async medColumns(dto: ApplyDto): Promise<Record<string, unknown>> {
    if (!(await this.settings.feature('medstore'))) throw notFound();
    if (!dto.med) throw new AppError('VALIDATION_FAILED', {}, { field: 'med' });
    if (dto.med.licenceTill <= istDate()) throw new AppError('BUSINESS_RULE', { reason: 'ड्रग लाइसेंस की तारीख़ निकल चुकी है — पहले नया करवाएँ', reasonEn: 'The drug licence has run out — renew it first' }, { field: 'med.licenceTill' });
    return { med_licence_no: dto.med.licenceNo, med_licence_till: dto.med.licenceTill, med_pharmacist: dto.med.pharmacist, med_pharmacist_reg: dto.med.pharmacistReg };
  }

  /** C211 — a test centre: its registration must still be running. */
  private async careColumns(dto: ApplyDto, hospital: boolean): Promise<Record<string, unknown>> {
    await this.care.gate(hospital ? 'HOSPITAL' : 'PATHOLOGY');
    if (!dto.care || (dto.care.kind === 'HOSPITAL') !== hospital || !this.care.typesFit(dto.care.kind, dto.care.types)) throw new AppError('VALIDATION_FAILED', {}, { field: 'care' });
    if (dto.care.regTill <= istDate()) throw new AppError('BUSINESS_RULE', { reason: 'रजिस्ट्रेशन की तारीख़ निकल चुकी है — पहले नया करवाएँ', reasonEn: 'The registration has run out — renew it first' }, { field: 'care.regTill' });
    return { care_kind: dto.care.kind, care_reg_no: dto.care.regNo, care_reg_till: dto.care.regTill, care_doctor: dto.care.doctor, care_doctor_reg: dto.care.doctorReg, care_types: [...new Set(dto.care.types)].join(','), care_dept_ids: hospital ? (await this.care.realDepts(dto.care.deptIds ?? [])).join(',') || null : null };
  }

  /**
   * v2 P9d-1 — a doctor applies only while doctor consultation is on (404 otherwise, like every switched-off door),
   * with a fee inside the panel's limit.
   */
  private async doctorColumns(dto: ApplyDto): Promise<Record<string, unknown>> {
    if (!(await this.settings.feature('doctor'))) throw notFound();
    const d = dto.doctor!;
    const max = await this.settings.int('doctor_fee_max', 2000);
    if (d.fee > max) throw new AppError('BUSINESS_RULE', { reason: `फ़ीस ₹${max} से ज़्यादा नहीं रख सकते`, reasonEn: `The fee cannot be more than ₹${max}` }, { field: 'doctor.fee' });
    const ids = [...new Set(d.deptIds ?? [])];
    const depts = ids.length ? ((await this.db('doctor_depts').whereIn('id', ids).where({ is_active: 1 }).select('id', 'name_hi')) as { id: number; name_hi: string }[]) : [];
    if (depts.length !== ids.length) throw new AppError('BUSINESS_RULE', { reason: 'विभाग दोबारा चुनें', reasonEn: 'Pick the departments again' }, { field: 'doctor.deptIds' });
    return {
      doctor_dept_ids: ids.length ? ids.join(',') : null,
      doctor_reg_no: d.regNo,
      doctor_council: d.council,
      doctor_qualification: d.qualification,
      doctor_speciality: d.speciality ?? depts.find((x) => Number(x.id) === ids[0])!.name_hi,
      doctor_experience: d.experienceYears ?? null,
      doctor_fee: d.fee.toFixed(2),
    };
  }

  async mine(user: AuthUser): Promise<unknown[]> {
    await this.assertOpen();
    const rows = await this.db('partner_applications')
      .where({ user_id: user.id })
      .orderBy('id', 'desc')
      .limit(10)
      .select('id', 'requested_role', 'status', 'full_name', 'business_name', 'village_text', 'review_note', 'created_at', 'reviewed_at', 'med_licence_no', 'care_types', 'care_kind');
    return rows.map((r) => ({
      id: r.id,
      requestedRole: r.requested_role,
      status: r.status,
      fullName: r.full_name,
      businessName: r.business_name,
      villageText: r.village_text,
      reviewNote: r.review_note,
      medical: r.med_licence_no !== null,
      /** the kinds of test it asked for — decides which papers it must send */
      care: (r.care_types as string | null)?.split(',') ?? null,
      careKind: r.care_kind ?? null,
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
      .leftJoin('categories as c', 'c.id', 'a.category_id')
      .orderBy([{ column: 'a.status', order: 'desc' }, { column: 'a.id', order: 'desc' }])
      .limit(PAGE)
      .offset((page - 1) * PAGE)
      .select('a.id', 'a.user_id', 'u.phone', 'u.role as current_role', 'a.requested_role', 'a.status', 'a.full_name', 'a.business_name', 'a.village_text', 'a.about', 'a.review_note', 'a.created_at', 'a.reviewed_at', 'r.name as reviewer_name')
      .select('a.shop_address', 'a.gstin', 'a.fssai', 'a.aadhaar_last4', 'a.pin_lat', 'a.pin_lng', 'a.pin_source', 'a.pin_accuracy_m', 'a.bank_last4', 'a.bank_ifsc', 'a.seller_id', 'c.name_hi as category_hi')
      .select('a.doctor_reg_no', 'a.doctor_council', 'a.doctor_qualification', 'a.doctor_speciality', 'a.doctor_experience', 'a.doctor_fee')
      .select('a.med_licence_no', 'a.med_licence_till', 'a.med_pharmacist', 'a.med_pharmacist_reg')
      .select('a.care_kind', 'a.care_reg_no', 'a.care_reg_till', 'a.care_doctor', 'a.care_doctor_reg', 'a.care_types');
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
        categoryHi: r.category_hi ?? null,
        // v2 P7c — KYC as the reviewer needs it; the bank only as IFSC + last 4 (the full number is for the payer, audited)
        shop: r.shop_address
          ? { address: r.shop_address, gstin: r.gstin, fssai: r.fssai, aadhaarLast4: r.aadhaar_last4, pin: r.pin_lat !== null ? { lat: String(r.pin_lat), lng: String(r.pin_lng), source: r.pin_source, accuracyM: r.pin_accuracy_m } : null, bank: r.bank_last4 ? { ifsc: r.bank_ifsc, last4: r.bank_last4 } : null, sellerId: r.seller_id }
          : null,
        med: r.med_licence_no ? { licenceNo: r.med_licence_no, licenceTill: dateOnly(r.med_licence_till), pharmacist: r.med_pharmacist, pharmacistReg: r.med_pharmacist_reg } : null,
        care: r.care_kind ? { kind: r.care_kind, regNo: r.care_reg_no, regTill: dateOnly(r.care_reg_till), doctor: r.care_doctor, doctorReg: r.care_doctor_reg, types: String(r.care_types).split(',') } : null,
        // v2 P9d-1 — what the reviewer checks against the council register
        doctor: r.doctor_reg_no
          ? { regNo: r.doctor_reg_no, council: r.doctor_council, qualification: r.doctor_qualification, speciality: r.doctor_speciality, experienceYears: r.doctor_experience, fee: String(r.doctor_fee) }
          : null,
      })),
      meta: { page, perPage: PAGE, total: Number(total) },
    };
  }

  /** The one place a CUSTOMER becomes a SELLER / WORKER / DELIVERY_BOY. */
  async approve(id: number, actor: AuthUser, note: string | undefined, ip: string, linkSellerId?: number): Promise<void> {
    let desk: string | null = null; // where a seller puts up what he sells
    const userId = await this.db.transaction(async (trx) => {
      const app = await this.lockPending(trx, id);
      notOwn(actor, app.user_id);
      // v2 P9d-1 — a doctor is let in only by someone who checks the council register (doctors.verify), not by
      // whoever reviews shops and riders.
      if (app.requested_role === 'DOCTOR' && !isGlobalAdmin(actor) && !actor.permissions.has('doctors.verify')) throw new AppError('FORBIDDEN');
      if (app.requested_role === 'DOCTOR') await this.assertPapers(trx, app.user_id, await this.settings.str('doctor_docs_required', 'REGISTRATION,DEGREE,PAN,AADHAAR'));
      if (app.requested_role === 'DELIVERY_BOY') await this.assertPapers(trx, app.user_id, await this.settings.str('rider_docs_required', 'AADHAAR'));
      const medical = Boolean((await trx('partner_applications').where({ id }).first('med_licence_no'))?.med_licence_no);
      if (medical && !isGlobalAdmin(actor) && !actor.permissions.has('medstore.manage')) throw new AppError('FORBIDDEN');
      if (medical) await this.assertPapers(trx, app.user_id, await this.settings.str('med_docs_required', 'DRUG_LICENCE,PHARMACIST,SHOP_PHOTO,PAN,AADHAAR'));
      const { care_types: care, care_kind: careKind } = (await trx('partner_applications').where({ id }).first('care_types', 'care_kind')) as { care_types: string | null; care_kind: string | null };
      if (care && !isGlobalAdmin(actor) && !actor.permissions.has('care.manage')) throw new AppError('FORBIDDEN');
      if (care) await this.assertPapers(trx, app.user_id, [careKind === 'HOSPITAL' ? await this.settings.str('hospital_docs_required', 'CLINIC_REG,REGISTRATION,FIRE_NOC,BMW,SHOP_PHOTO,PAN,AADHAAR') : await this.settings.str('care_docs_required', 'CLINIC_REG,REGISTRATION,SHOP_PHOTO,PAN,AADHAAR'), ...careLawPapers(care.split(',') as CareType[])].join(','));
      if (app.requested_role === 'SELLER') desk = medical ? '/seller/dawa' : care ? '/seller/jaanch' : '/seller?tab=items';
      if (app.requested_role === 'SELLER' && !medical && !care) await this.assertPapers(trx, app.user_id, await this.settings.str('shop_docs_required', 'NONE'));
      const u = await trx('users').where({ id: app.user_id }).forUpdate().first('id', 'role', 'status', 'phone');
      if (!u) throw notFound();
      // Decided on the account as it is NOW, not as it was when he applied: the same work may have been given meanwhile.
      const had = await heldRoles(trx, u.id);
      if (app.requested_role !== 'SELLER' && had.includes(app.requested_role as Role)) throw conflict('यह काम इस खाते में पहले से है — आवेदन अस्वीकार करें', undefined, 'This account already has this work — reject the application instead');
      if (u.status !== 'ACTIVE') throw conflict('यह खाता बंद है', undefined, 'This account is disabled');
      // Same door StaffService shuts: the Play-review login is a published credential.
      if (this.env.PLAY_REVIEW_PHONE && localPhone(u.phone) === this.env.PLAY_REVIEW_PHONE) {
        throw conflict('यह नंबर Google Play समीक्षा के लिए रखा गया है', undefined, 'This number is reserved for Google Play review access');
      }
      // An account made with phone + OTP has no name yet: the one on his form is used from now on (staff list, payouts, customers' screens).
      const { full_name: fullName } = await trx('partner_applications').where({ id }).first('full_name');
      await trx('users').where({ id: u.id }).update({ name: trx.raw("COALESCE(NULLIF(TRIM(name), ''), ?)", [fullName]) });
      const { after } = await writeRoles(trx, u.id, [...had, app.requested_role as Role], actor.id);
      // Riders need a staff profile (duty on/off, COD in hand) for the delivery board to see them.
      if (app.requested_role === 'DELIVERY_BOY' && !(await trx('staff_profiles').where({ user_id: u.id }).first('user_id'))) {
        await trx('staff_profiles').insert({ user_id: u.id, employee_code: await this.staff.nextEmployeeCode(trx) });
      }
      // C191 — he applied on the rides page: he only does rides (the admin can change it)
      if (app.requested_role === 'DELIVERY_BOY') {
        const from = await trx('partner_applications as a').join('categories as c', 'c.id', 'a.category_id').where('a.id', id).first('c.feature_key');
        if (from?.feature_key === 'rides') await trx('staff_profiles').where({ user_id: u.id }).update({ ride_only: 1 });
      }
      // v2 P7c — a shop gets its shop: a new one from the application, or an existing one without a login.
      const sellerId = app.requested_role === 'SELLER' ? await this.shopFor(trx, id, u.id, actor, medical ? 'MED' : care ? 'CARE' : 'SHOP', linkSellerId) : null;
      if (medical && sellerId) await this.medStoreFor(trx, id, sellerId, actor);
      if (care && sellerId) await this.care.centreFor(trx, id, sellerId, actor);
      if (app.requested_role === 'DOCTOR') await this.doctorProfileFor(trx, id, u.id, actor);
      // v2 P12c — he came from a category whose bookings go to workers: that work is his first skill (he adds more in his panel)
      if (app.requested_role === 'WORKER') await trx.raw('INSERT IGNORE INTO worker_skills (user_id, category_id) SELECT ?, c.id FROM partner_applications a JOIN categories c ON c.id = a.category_id AND c.worker_booking = 1 WHERE a.id = ?', [u.id, id]);
      await trx('partner_applications').where({ id }).update({ status: 'APPROVED', reviewed_by: actor.id, reviewed_at: trx.fn.now(), review_note: note ?? null, seller_id: sellerId });
      await this.tokens.revokeAll(u.id, 'role_change', trx);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'partner.approve', entityType: 'user', entityId: u.id, before: { roles: had }, after: { roles: after, applicationId: id, sellerId }, reason: note, ip }, trx);
      return u.id as number;
    });
    this.identity.invalidate(userId);
    this.cache.delPrefix('catalog:'); // he stands in the "our shops" line from now on
    await this.notify
      .send({ userId, type: 'partner.approved', title: 'आवेदन मंज़ूर ✓', ...(desk ? { body: 'दोबारा लॉगिन करें, फिर अपने पैनल में सामान या सेवा फ़ोटो के साथ डालें', linkUrl: desk } : { body: 'दोबारा लॉगिन करें — आपका नया पैनल खुल जाएगा' }), channels: ['IN_APP', 'PUSH'], dedupeKey: `partner:ok:${id}` })
      .catch(() => undefined);
  }

  /** C199, C203, C237 — no doctor, medical store or rider is let in before every paper the panel asks for was looked at and accepted. */
  private async assertPapers(trx: Knex.Transaction, userId: number, list: string): Promise<void> {
    const need = list.split(',').map((x) => x.trim().toUpperCase()).filter((x) => (KYC_KINDS as readonly string[]).includes(x));
    if (!need.length) return;
    const have = (await trx('kyc_documents').where({ user_id: userId, status: 'ACCEPTED' }).whereIn('kind', need).pluck('kind')) as string[];
    const missing = need.filter((k) => !have.includes(k));
    if (missing.length) throw new AppError('BUSINESS_RULE', { reason: `पहले ये काग़ज़ जाँचकर मंज़ूर करें: ${missing.join(', ')}`, reasonEn: `Check and accept these papers first: ${missing.join(', ')}`, missing: missing.join(',') });
  }

  /** C203 — the shop becomes a medical store; its commission is the medical one, not the shop's. */
  private async medStoreFor(trx: Knex.Transaction, appId: number, sellerId: number, actor: AuthUser): Promise<void> {
    const a = await trx('partner_applications').where({ id: appId }).first('med_licence_no', 'med_licence_till', 'med_pharmacist', 'med_pharmacist_reg');
    const row = { licence_no: a.med_licence_no, licence_till: a.med_licence_till, pharmacist: a.med_pharmacist, pharmacist_reg: a.med_pharmacist_reg, blocked_reason: null, verified_by: actor.id, verified_at: trx.fn.now() };
    await trx('med_stores').insert({ seller_id: sellerId, ...row }).onConflict('seller_id').merge(row);
    await trx('sellers').where({ id: sellerId }).update({ commission_pct: String(Math.min(50, Math.max(0, await this.settings.num('med_commission_pct', 0)))) });
  }

  /** v2 P9d-1 — the doctor's profile from his application; the fee he typed is the first line of his fee history. */
  private async doctorProfileFor(trx: Knex.Transaction, appId: number, userId: number, actor: AuthUser): Promise<void> {
    const a = await trx('partner_applications').where({ id: appId }).first();
    if (!a.doctor_reg_no) throw conflict('आवेदन में रजिस्ट्रेशन नंबर नहीं है', undefined, 'The application has no registration number');
    const row = {
      display_name: a.full_name,
      qualification: a.doctor_qualification,
      speciality: a.doctor_speciality,
      reg_no: a.doctor_reg_no,
      council: a.doctor_council,
      experience_years: a.doctor_experience,
      about: a.about ?? null,
      fee: a.doctor_fee,
      is_listed: 1,
      is_available: 0,
      application_id: appId,
      verified_by: actor.id,
      verified_at: trx.fn.now(),
    };
    const had = await trx('doctor_profiles').where({ user_id: userId }).forUpdate().first('user_id');
    if (had) await trx('doctor_profiles').where({ user_id: userId }).update(row);
    else await trx('doctor_profiles').insert({ user_id: userId, ...row });
    await trx('doctor_dept_map').where({ doctor_id: userId }).delete();
    const depts = String(a.doctor_dept_ids ?? '').split(',').map(Number).filter(Boolean);
    if (depts.length) await trx('doctor_dept_map').insert(depts.map((dept_id) => ({ doctor_id: userId, dept_id })));
    await trx('doctor_fee_history').insert({ doctor_id: userId, old_fee: null, new_fee: a.doctor_fee, changed_by: userId, changed_role: 'DOCTOR', reason: 'registration' });
  }

  private async shopOfKind(conn: Knex | Knex.Transaction, userId: number, kind: ShopKind): Promise<boolean> {
    for (const id of (await conn('sellers').where({ user_id: userId }).whereNot('status', 'ARCHIVED').pluck('id')) as number[]) if ((await kindOfShop(conn, id)) === kind) return true;
    return false;
  }

  /** Make (or link) the applicant's shop; copies KYC, pin and the sealed bank. Never the default shop, never one with a login. */
  private async shopFor(trx: Knex.Transaction, appId: number, userId: number, actor: AuthUser, kind: ShopKind, linkSellerId?: number): Promise<number> {
    const a = await trx('partner_applications').where({ id: appId }).first();
    if (await this.shopOfKind(trx, userId, kind)) throw conflict('इस नंबर की दुकान पहले से है', undefined, 'This number already has a shop');
    const kyc = {
      address: a.shop_address ?? null,
      lat: a.pin_lat ?? null,
      lng: a.pin_lng ?? null,
      pin_source: a.pin_source ?? null,
      pin_accuracy_m: a.pin_accuracy_m ?? null,
      pin_confirmed_at: a.pin_lat !== null ? a.created_at : null,
      pin_confirmed_by: a.pin_lat !== null ? userId : null,
      gstin: a.gstin ?? null,
      fssai: a.fssai ?? null,
      aadhaar_last4: a.aadhaar_last4 ?? null,
      bank_enc: a.bank_enc ?? null,
      bank_last4: a.bank_last4 ?? null,
      bank_ifsc: a.bank_ifsc ?? null,
    };
    if (linkSellerId) {
      const s = await trx('sellers').where({ id: linkSellerId }).forUpdate().first('id', 'user_id', 'is_default', 'status');
      if (!s || Number(s.is_default) === 1 || s.status === 'ARCHIVED') throw notFound();
      if (s.user_id) throw conflict('इस दुकान से पहले से कोई लॉगिन जुड़ा है', undefined, 'This shop already has a login');
      // The application's KYC fills what the shop does not have yet; nothing the admin already set is overwritten.
      const cur = await trx('sellers').where({ id: s.id }).first();
      const fill = Object.fromEntries(Object.entries(kyc).filter(([k, v]) => v !== null && (cur[k] === null || cur[k] === undefined)));
      await trx('sellers').where({ id: s.id }).update({ ...fill, user_id: userId });
      await trx('kyc_documents').where({ application_id: appId }).update({ seller_id: s.id }); // P7c-2: papers go with the shop
      return Number(s.id);
    }
    const name = (a.business_name || a.full_name) as string;
    const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'shop';
    const [sid] = await trx('sellers').insert({
      user_id: userId,
      name,
      slug: `${base}-${appId}`,
      is_default: 0,
      status: 'ACTIVE',
      commission_pct: String(await this.settings.num('seller_commission_pct', 10)),
      cod_enabled: 1,
      rating_avg: 0,
      created_by: actor.id,
      ...kyc,
    });
    await trx('kyc_documents').where({ application_id: appId }).update({ seller_id: sid }); // P7c-2: papers go with the shop
    return Number(sid);
  }

  /**
   * v2 P7c — link a login to a shop the admin made by hand (a shop that sells but never applied). The phone must
   * already have an account (OTP login once). A customer becomes SELLER; sessions are revoked so the new panel opens.
   */
  async linkOwner(sellerId: number, phoneInput: string, actor: AuthUser, ip: string): Promise<{ userId: number }> {
    const phone = normalizePhone(phoneInput);
    if (!phone) throw conflict('मोबाइल नंबर सही नहीं है', undefined, 'Mobile number is not valid');
    const userId = await this.db.transaction(async (trx) => {
      const s = await trx('sellers').where({ id: sellerId }).forUpdate().first('id', 'user_id', 'is_default', 'status', 'name');
      if (!s || s.status === 'ARCHIVED') throw notFound();
      if (Number(s.is_default) === 1) throw conflict('डिफ़ॉल्ट दुकान का कोई लॉगिन नहीं होता', undefined, 'The default shop never has a login');
      if (s.user_id) throw conflict('इस दुकान से पहले से कोई लॉगिन जुड़ा है — पहले हटाएँ', undefined, 'This shop already has a login — remove it first');
      const u = await trx('users').where({ phone }).forUpdate().first('id', 'role', 'status', 'phone');
      if (!u) throw conflict('इस नंबर से अभी कोई खाता नहीं — दुकानदार एक बार OTP से लॉगिन करे', undefined, 'No account with this number yet — the shopkeeper should log in once with OTP');
      if (u.status !== 'ACTIVE') throw conflict('यह खाता बंद है', undefined, 'This account is disabled');
      if (this.env.PLAY_REVIEW_PHONE && localPhone(u.phone) === this.env.PLAY_REVIEW_PHONE) throw conflict('यह नंबर Google Play समीक्षा के लिए रखा गया है', undefined, 'This number is reserved for Google Play review access');
      if (await this.shopOfKind(trx, u.id, await kindOfShop(trx, Number(s.id)))) throw conflict('इस नंबर की दुकान पहले से है', undefined, 'This number already has a shop');
      await trx('sellers').where({ id: s.id }).update({ user_id: u.id });
      const had = await heldRoles(trx, u.id);
      if (!had.includes('SELLER')) {
        await writeRoles(trx, u.id, [...had, 'SELLER'], actor.id);
        await this.tokens.revokeAll(u.id, 'role_change', trx);
      }
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'seller.owner_link', entityType: 'seller', entityId: s.id, before: { role: u.role }, after: { userId: u.id, role: 'SELLER' }, ip }, trx);
      return Number(u.id);
    });
    this.identity.invalidate(userId);
    await this.notify.send({ userId, type: 'seller.linked', title: 'आपकी दुकान जुड़ गई ✓', body: 'दोबारा लॉगिन करें — "दुकान पैनल" खुलेगा', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    return { userId };
  }

  /** Remove the login from a shop. The person goes back to CUSTOMER (open tasks stay with customer care). */
  async unlinkOwner(sellerId: number, actor: AuthUser, ip: string): Promise<void> {
    const userId = await this.db.transaction(async (trx) => {
      const s = await trx('sellers').where({ id: sellerId }).forUpdate().first('id', 'user_id');
      if (!s || !s.user_id) throw notFound();
      await trx('sellers').where({ id: s.id }).update({ user_id: null });
      const u = await trx('users').where({ id: s.user_id }).forUpdate().first('id', 'role');
      // his last shop: the seller's desk goes with it, any other work stays
      if (u && !(await trx('sellers').where({ user_id: u.id }).whereNot('status', 'ARCHIVED').first('id'))) {
        await writeRoles(trx, u.id, (await heldRoles(trx, u.id)).filter((r) => r !== 'SELLER'), actor.id);
        await this.tokens.revokeAll(u.id, 'role_change', trx);
      }
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'seller.owner_unlink', entityType: 'seller', entityId: s.id, before: { userId: s.user_id }, after: { userId: null }, ip }, trx);
      return Number(s.user_id);
    });
    this.identity.invalidate(userId);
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
