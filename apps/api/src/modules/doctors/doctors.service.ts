import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { DoctorDept } from '@fb/shared-types';
import { holdsRole } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { AppError, conflict, notFound } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { FeedbackService } from '../feedback/feedback.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';

type Row = Record<string, unknown>;
export type DoctorEdit = { fee?: number; about?: string | null; languages?: string | null; available?: boolean; reason?: string };
export type AdminDoctorEdit = { fee?: number; listed?: boolean; displayName?: string; qualification?: string; speciality?: string; deptIds?: number[]; reason: string };
export type DeptInput = { parentId: number | null; name: string; nameHi: string; hint?: string; hintHi?: string; active: boolean; sortOrder: number };
const PHONE = /(?:\+?91[\s-]*)?[6-9](?:[\s-]*\d){9}/;

/**
 * v2 P9d-1 (C157, A64) — doctors after they are let in. The fee is the doctor's own (typed at registration, he can
 * change it); an admin with doctors.verify can change it too. Every change, by either, is a row in doctor_fee_history
 * and an audit entry. Public list: verified + listed doctors only, while `doctor` is on — no phone number (C120).
 */
@Injectable()
export class DoctorsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly feedback: FeedbackService,
  ) {}

  private view(r: Row): Record<string, unknown> {
    return {
      id: Number(r.user_id),
      name: String(r.display_name),
      qualification: String(r.qualification),
      speciality: String(r.speciality),
      regNo: String(r.reg_no),
      council: String(r.council),
      experienceYears: r.experience_years === null ? null : Number(r.experience_years),
      languages: (r.languages as string | null) ?? null,
      about: (r.about as string | null) ?? null,
      fee: String(r.fee),
      available: Number(r.is_available) === 1,
    };
  }

  private async maxFee(): Promise<number> {
    return this.settings.int('doctor_fee_max', 2000);
  }

  private async checkFee(fee: number): Promise<void> {
    const max = await this.maxFee();
    if (fee > max) throw new AppError('BUSINESS_RULE', { reason: `फ़ीस ₹${max} से ज़्यादा नहीं रख सकते`, reasonEn: `The fee cannot be more than ₹${max}` }, { field: 'fee' });
  }

  private noPhone(v: string | null | undefined, field: string): void {
    if (v && PHONE.test(v)) throw new AppError('BUSINESS_RULE', { reason: 'मोबाइल नंबर न लिखें — मरीज़ ऐप के अंदर ही बात करेंगे', reasonEn: 'No phone numbers — patients talk inside the app' }, { field });
  }

  // ── public ──
  /** Departments (C199). Off ones only for the admin; the count is of doctors a patient can see. */
  async depts(all = false): Promise<(DoctorDept & { active: boolean; sortOrder: number })[]> {
    if (!all && !(await this.settings.feature('doctor'))) throw notFound();
    const [rows, maps] = (await Promise.all([
      this.db('doctor_depts').orderBy([{ column: 'sort_order' }, { column: 'id' }]),
      this.db('doctor_dept_map as m').join('doctor_profiles as d', 'd.user_id', 'm.doctor_id').join('users as u', 'u.id', 'd.user_id').where({ 'd.is_listed': 1, 'u.status': 'ACTIVE' }).where(holdsRole('u', 'DOCTOR')).whereNotNull('d.verified_at').select('m.doctor_id', 'm.dept_id'),
    ])) as [Row[], { doctor_id: number; dept_id: number }[]];
    const off = new Set(rows.filter((r) => Number(r.is_active) !== 1).map((r) => Number(r.id)));
    return rows
      .filter((r) => all || (!off.has(Number(r.id)) && !off.has(Number(r.parent_id))))
      .map((r) => {
        const own = new Set([Number(r.id), ...rows.filter((c) => Number(c.parent_id) === Number(r.id)).map((c) => Number(c.id))]);
        return {
          id: Number(r.id), parentId: r.parent_id === null ? null : Number(r.parent_id), slug: String(r.slug), nameHi: String(r.name_hi), nameEn: String(r.name), hintHi: (r.hint_hi as string | null) ?? null, hintEn: (r.hint as string | null) ?? null,
          doctors: new Set(maps.filter((m) => own.has(Number(m.dept_id))).map((m) => Number(m.doctor_id))).size, active: Number(r.is_active) === 1, sortOrder: Number(r.sort_order),
        };
      });
  }

  async list(speciality: string | undefined, dept?: string): Promise<unknown[]> {
    if (!(await this.settings.feature('doctor'))) throw notFound();
    const q = this.db('doctor_profiles as d')
      .join('users as u', 'u.id', 'd.user_id')
      .where({ 'd.is_listed': 1, 'u.status': 'ACTIVE' }).where(holdsRole('u', 'DOCTOR'))
      .whereNotNull('d.verified_at')
      .orderBy([{ column: 'd.is_available', order: 'desc' }, { column: 'd.display_name' }])
      .limit(100)
      .select('d.*');
    if (speciality) q.where('d.speciality', speciality);
    if (dept) {
      const x = (await this.db('doctor_depts').where({ slug: dept, is_active: 1 }).first('id')) as { id: number } | undefined;
      if (!x) throw notFound();
      q.whereIn('d.user_id', this.db('doctor_dept_map as m').join('doctor_depts as p', 'p.id', 'm.dept_id').where((w) => w.where('p.id', x.id).orWhere('p.parent_id', x.id)).select('m.doctor_id'));
    }
    const rows = (await q) as Row[];
    const own = await this.deptsOf(rows.map((r) => Number(r.user_id)));
    return this.dressed(rows.map((r) => ({ ...this.view(r), depts: own.get(Number(r.user_id)) ?? [] })));
  }

  async one(id: number): Promise<unknown> {
    if (!(await this.settings.feature('doctor'))) throw notFound();
    const r = (await this.db('doctor_profiles as d')
      .join('users as u', 'u.id', 'd.user_id')
      .where({ 'd.user_id': id, 'd.is_listed': 1, 'u.status': 'ACTIVE' }).where(holdsRole('u', 'DOCTOR'))
      .whereNotNull('d.verified_at')
      .first('d.*')) as Row | undefined;
    if (!r) throw notFound();
    return (await this.dressed([{ ...this.view(r), depts: (await this.deptsOf([id])).get(id) ?? [] }]))[0];
  }

  private dressed(cards: Record<string, unknown>[]): Promise<unknown[]> {
    return this.feedback.dress(cards, ['DOCTOR', (c) => Number(c.id)], ['DOCTOR', (c) => Number(c.id)]);
  }

  private async deptsOf(ids: number[]): Promise<Map<number, { id: number; nameHi: string; nameEn: string }[]>> {
    const m = new Map<number, { id: number; nameHi: string; nameEn: string }[]>();
    if (!ids.length) return m;
    const rows = (await this.db('doctor_dept_map as m').join('doctor_depts as d', 'd.id', 'm.dept_id').whereIn('m.doctor_id', ids).orderBy('d.sort_order').select('m.doctor_id', 'd.id', 'd.name', 'd.name_hi')) as Row[];
    for (const r of rows) m.set(Number(r.doctor_id), [...(m.get(Number(r.doctor_id)) ?? []), { id: Number(r.id), nameHi: String(r.name_hi), nameEn: String(r.name) }]);
    return m;
  }

  // ── the doctor's own ──
  async me(u: AuthUser): Promise<unknown> {
    const r = (await this.db('doctor_profiles').where({ user_id: u.id }).first()) as Row | undefined;
    if (!r) throw notFound();
    return { ...this.view(r), depts: (await this.deptsOf([u.id])).get(u.id) ?? [], listed: Number(r.is_listed) === 1, feeMax: await this.maxFee(), commissionPct: String(await this.settings.num('doctor_commission_pct', 0)), feeHistory: await this.history(u.id) };
  }

  async editMine(u: AuthUser, b: DoctorEdit, ip: string): Promise<unknown> {
    if (b.fee !== undefined) await this.checkFee(b.fee);
    this.noPhone(b.about, 'about');
    this.noPhone(b.languages, 'languages');
    await this.db.transaction(async (trx) => {
      const cur = (await trx('doctor_profiles').where({ user_id: u.id }).forUpdate().first()) as Row | undefined;
      if (!cur) throw notFound();
      const patch: Row = {};
      if (b.about !== undefined) patch.about = b.about || null;
      if (b.languages !== undefined) patch.languages = b.languages || null;
      if (b.available !== undefined) patch.is_available = b.available ? 1 : 0;
      const feeChanged = b.fee !== undefined && Number(cur.fee) !== b.fee;
      if (feeChanged) patch.fee = b.fee!.toFixed(2);
      if (!Object.keys(patch).length) return;
      await trx('doctor_profiles').where({ user_id: u.id }).update(patch);
      if (feeChanged) {
        await trx('doctor_fee_history').insert({ doctor_id: u.id, old_fee: cur.fee, new_fee: patch.fee, changed_by: u.id, changed_role: 'DOCTOR', reason: b.reason ?? null });
        await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'doctor.fee', entityType: 'doctor', entityId: u.id, before: { fee: String(cur.fee) }, after: { fee: patch.fee }, reason: b.reason, ip }, trx);
      }
    });
    return this.me(u);
  }

  async history(doctorId: number): Promise<unknown[]> {
    const rows = (await this.db('doctor_fee_history as h')
      .leftJoin('users as u', 'u.id', 'h.changed_by')
      .where('h.doctor_id', doctorId)
      .orderBy('h.id', 'desc')
      .limit(30)
      .select('h.old_fee', 'h.new_fee', 'h.changed_role', 'h.reason', 'h.created_at', 'u.name as by_name')) as Row[];
    return rows.map((r) => ({ oldFee: r.old_fee === null ? null : String(r.old_fee), newFee: String(r.new_fee), byRole: String(r.changed_role), byName: (r.by_name as string | null) ?? null, reason: (r.reason as string | null) ?? null, at: r.created_at }));
  }

  // ── admin (doctors.verify) ──
  async adminList(): Promise<unknown[]> {
    const rows = (await this.db('doctor_profiles as d')
      .join('users as u', 'u.id', 'd.user_id')
      .orderBy('d.display_name')
      .limit(200)
      .select('d.*', 'u.status as user_status', 'u.role as user_role')) as Row[];
    const own = await this.deptsOf(rows.map((r) => Number(r.user_id)));
    return rows.map((r) => ({ ...this.view(r), depts: own.get(Number(r.user_id)) ?? [], listed: Number(r.is_listed) === 1, verifiedAt: r.verified_at, accountActive: r.user_status === 'ACTIVE' && r.user_role === 'DOCTOR' }));
  }

  async adminEdit(id: number, b: AdminDoctorEdit, actor: AuthUser, ip: string): Promise<unknown> {
    if (b.fee !== undefined) await this.checkFee(b.fee);
    let feeTo: string | null = null;
    await this.db.transaction(async (trx) => {
      const cur = (await trx('doctor_profiles').where({ user_id: id }).forUpdate().first()) as Row | undefined;
      if (!cur) throw notFound();
      const patch: Row = {};
      if (b.listed !== undefined) patch.is_listed = b.listed ? 1 : 0;
      if (b.displayName !== undefined) patch.display_name = b.displayName;
      if (b.qualification !== undefined) patch.qualification = b.qualification;
      if (b.speciality !== undefined) patch.speciality = b.speciality;
      if (b.fee !== undefined && Number(cur.fee) !== b.fee) patch.fee = feeTo = b.fee.toFixed(2);
      if (b.deptIds) {
        const ids = [...new Set(b.deptIds)];
        const ok = (await trx('doctor_depts').whereIn('id', ids).select('id', 'name_hi')) as { id: number; name_hi: string }[];
        if (ok.length !== ids.length) throw new AppError('BUSINESS_RULE', { reason: 'विभाग दोबारा चुनें', reasonEn: 'Pick the departments again' }, { field: 'deptIds' });
        await trx('doctor_dept_map').where({ doctor_id: id }).delete();
        await trx('doctor_dept_map').insert(ids.map((dept_id) => ({ doctor_id: id, dept_id })));
        patch.speciality = b.speciality ?? ok.find((x) => Number(x.id) === ids[0])!.name_hi;
      }
      if (!Object.keys(patch).length) return;
      await trx('doctor_profiles').where({ user_id: id }).update(patch);
      if (feeTo) await trx('doctor_fee_history').insert({ doctor_id: id, old_fee: cur.fee, new_fee: feeTo, changed_by: actor.id, changed_role: actor.role, reason: b.reason });
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, cur[k] === null ? null : String(cur[k])]));
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'doctor.admin_edit', entityType: 'doctor', entityId: id, before, after: patch, reason: b.reason, ip }, trx);
    });
    if (feeTo) await this.notify.send({ userId: id, type: 'doctor.fee_changed', title: 'आपकी फ़ीस बदली गई', body: `नई फ़ीस ₹${feeTo} — वजह: ${b.reason}`, linkUrl: '/doctor-panel', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    return { ok: true, history: await this.history(id) };
  }

  async saveDept(id: number | null, b: DeptInput, actor: AuthUser, ip: string): Promise<{ id: number }> {
    if (b.parentId !== null) {
      const p = (await this.db('doctor_depts').where({ id: b.parentId }).first('parent_id')) as { parent_id: number | null } | undefined;
      if (!p || p.parent_id !== null || b.parentId === id) throw new AppError('BUSINESS_RULE', { reason: 'बड़ा विभाग चुनें', reasonEn: 'Pick a broad department' }, { field: 'parentId' });
      if (id && (await this.db('doctor_depts').where({ parent_id: id }).first('id'))) throw conflict('इसके अंदर छोटे विभाग हैं — इसे किसी के अंदर नहीं डाल सकते', undefined, 'It has small departments inside — it cannot go under another');
    }
    const row = { parent_id: b.parentId, name: b.name, name_hi: b.nameHi, hint: b.hint || null, hint_hi: b.hintHi || null, is_active: b.active ? 1 : 0, sort_order: b.sortOrder };
    let out = id;
    if (id) {
      if (!(await this.db('doctor_depts').where({ id }).first('id'))) throw notFound();
      await this.db('doctor_depts').where({ id }).update(row); // the address stays: links and search results stay good
    } else {
      const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
      if (slug.length < 2) throw new AppError('VALIDATION_FAILED', {}, { field: 'name' });
      if (await this.db('doctor_depts').where({ slug }).first('id')) throw conflict('इस नाम का विभाग पहले से है', undefined, 'This department already exists');
      [out] = await this.db('doctor_depts').insert({ slug, ...row });
    }
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'doctor_dept.save', entityType: 'doctor_dept', entityId: Number(out), after: row, ip });
    return { id: Number(out) };
  }
}
