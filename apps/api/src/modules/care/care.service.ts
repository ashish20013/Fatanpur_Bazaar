import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { CARE_DAY_TYPES, CARE_RX_TYPES, HOME_TYPES, HOSPITAL_TYPES, LAB_TYPES, careLawPapers, type CareCentreCard, type CareCentreMine, type CareKind, type CareServiceCard, type CareServiceMine, type CareSlot, type CareType } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { AppError, conflict, notFound } from '../../common/errors';
import { dateOnly, istDate } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { rule, type Row } from '../medical/medical.service';
import { FeedbackService } from '../feedback/feedback.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';

const PAGE = 24;
const MAX_SERVICES = 500;
/** bookings that hold a place in a slot */
export const HOLDS = ['UNPAID', 'BOOKED', 'ACCEPTED', 'COMING', 'DONE', 'REPORTED'];

export type ServiceInput = { type: CareType; name: string; detail?: string; prep?: string; price: number; reportHours: number; rxRequired: boolean; atHome: boolean; doctor?: string; freeNow?: number | null };
export type CentreInput = { isOpen: boolean; openFrom: string; openTo: string; offDays: number[]; slotMin: number; slotCap: number; homeOn: boolean; homeFee: number; rideOn: boolean; rideFee: number; paperOn: boolean; paperFee: number; ambulanceOn: boolean; ambulanceFee: number; emergency: boolean; about?: string; deptIds?: number[] };
export type AdminCentreInput = { regNo: string; regTill: string; doctor: string; doctorReg: string; types: CareType[]; blockedReason: string | null; homeFee: number; rideFee: number; paperFee: number; ambulanceFee: number };
export type Group = 'LAB' | 'HOSPITAL';
const KINDS: Record<Group, CareKind[]> = { LAB: ['PATHOLOGY', 'DIAGNOSTIC'], HOSPITAL: ['HOSPITAL'] };

export const slotIso = (date: string, time: string): Date => new Date(`${date}T${time}:00+05:30`);

/**
 * v2 P14h (C211, C212) — the centres, their tests and their times. A centre whose registration has run out, or which the admin
 * stopped, disappears by itself; ultrasound, X-ray and CT are listed only by a centre whose own paper for it was accepted.
 */
@Injectable()
export class CareService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly feedback: FeedbackService,
  ) {}

  /** Test centres and hospitals have a switch each. */
  async gate(kind: CareKind): Promise<void> {
    if (!(await this.settings.feature(kind === 'HOSPITAL' ? 'hospital' : 'labs'))) throw notFound();
  }
  /** Either is on: for what belongs to both (a prescription photo). */
  async gateAny(): Promise<void> {
    if (!(await this.settings.feature('labs')) && !(await this.settings.feature('hospital'))) throw notFound();
  }
  typesFit(kind: CareKind, types: readonly CareType[]): boolean {
    const may: readonly CareType[] = kind === 'HOSPITAL' ? HOSPITAL_TYPES : LAB_TYPES;
    return types.every((x) => may.includes(x));
  }
  async realDepts(ids: number[]): Promise<number[]> {
    return ids.length ? ((await this.db('doctor_depts').whereIn('id', ids).where({ is_active: 1 }).pluck('id')) as number[]).map(Number) : [];
  }
  async depts(): Promise<{ id: number; parentId: number | null; slug: string; nameHi: string; nameEn: string }[]> {
    await this.gate('HOSPITAL');
    const rows = (await this.db('doctor_depts').where({ is_active: 1 }).orderBy([{ column: 'sort_order' }, { column: 'name' }]).select('id', 'parent_id', 'slug', 'name', 'name_hi')) as Row[];
    return rows.map((r) => ({ id: Number(r.id), parentId: r.parent_id === null ? null : Number(r.parent_id), slug: String(r.slug), nameHi: String(r.name_hi), nameEn: String(r.name) }));
  }
  private async deptsOf(ids: number[]): Promise<Map<number, CareCentreCard['depts']>> {
    const rows = ids.length ? ((await this.db('care_centre_depts as m').join('doctor_depts as d', 'd.id', 'm.dept_id').whereIn('m.seller_id', ids).where('d.is_active', 1).orderBy('d.sort_order').select('m.seller_id', 'd.id', 'd.name', 'd.name_hi')) as Row[]) : [];
    const out = new Map<number, CareCentreCard['depts']>();
    for (const r of rows) out.set(Number(r.seller_id), [...(out.get(Number(r.seller_id)) ?? []), { id: Number(r.id), nameHi: String(r.name_hi), nameEn: String(r.name) }]);
    return out;
  }

  /** Centres customers may see. Synchronous on purpose: a query builder must not be awaited by accident. */
  live(conn: Knex | Knex.Transaction = this.db): Knex.QueryBuilder {
    return conn('care_centres as c').join('sellers as s', 's.id', 'c.seller_id').where('s.status', 'ACTIVE').whereNotNull('s.user_id').whereNull('c.blocked_reason').where('c.reg_till', '>=', istDate());
  }

  // ── public ──
  private card(r: Row, name = String(r.name), depts: CareCentreCard['depts'] = []): CareCentreCard {
    const fee = (on: unknown, v: unknown): string | null => (Number(on) === 1 ? String(v) : null);
    return {
      id: Number(r.seller_id), name, kind: r.kind as CareKind, address: (r.address as string | null) ?? null, regNo: String(r.reg_no), doctor: String(r.doctor), isOpen: Number(r.is_open) === 1,
      openFrom: String(r.open_from), openTo: String(r.open_to), homeFee: fee(r.home_on, r.home_fee), rideFee: fee(r.ride_on, r.ride_fee), paperFee: fee(r.paper_on, r.paper_fee), ambulanceFee: fee(r.ambulance_on, r.ambulance_fee), emergency: Number(r.emergency) === 1, about: (r.about as string | null) ?? null, depts,
    };
  }
  /** `dept`: a broad department also finds the hospitals of its small ones. `q`: the name, the place, or something on its list. */
  async centres(f: { group: Group; dept?: string; q?: string }): Promise<CareCentreCard[]> {
    await this.gate(KINDS[f.group][0]!);
    const q = this.live().whereIn('c.kind', KINDS[f.group]);
    if (f.dept) q.whereIn('c.seller_id', this.db('care_centre_depts as m').join('doctor_depts as d', 'd.id', 'm.dept_id').leftJoin('doctor_depts as p', 'p.id', 'd.parent_id').where((w) => w.where('d.slug', f.dept!).orWhere('p.slug', f.dept!)).select('m.seller_id'));
    for (const w of this.words(f.q)) q.where((b) => b.where('s.name', 'like', w).orWhere('s.address', 'like', w).orWhere('c.about', 'like', w).orWhereIn('c.seller_id', this.db('care_services').where({ is_on: 1, is_removed: 0 }).whereNull('stopped').where((x) => x.where('name', 'like', w).orWhere('doctor', 'like', w)).select('seller_id')));
    const rows = (await q.orderBy([{ column: 'c.is_open', order: 'desc' }, { column: 'c.emergency', order: 'desc' }, { column: 's.name' }]).limit(100).select('c.*', 's.name', 's.address')) as Row[];
    const depts = await this.deptsOf(rows.map((r) => Number(r.seller_id)));
    return this.dressed(rows.map((r) => this.card(r, undefined, depts.get(Number(r.seller_id)) ?? [])));
  }
  async centre(id: number): Promise<CareCentreCard> {
    const r = (await this.live().where('c.seller_id', id).first('c.*', 's.name', 's.address')) as Row | undefined;
    if (!r) throw notFound();
    await this.gate(r.kind as CareKind);
    return (await this.dressed([this.card(r, undefined, (await this.deptsOf([id])).get(id) ?? [])]))[0]!;
  }
  private dressed(cards: CareCentreCard[]): Promise<CareCentreCard[]> {
    return this.feedback.dress(cards, ['SELLER', (c) => c.id], ['SELLER', (c) => c.id]);
  }
  private words(q?: string): string[] {
    return (q ?? '').split(/\s+/).filter(Boolean).slice(0, 4).map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
  }
  async services(f: { group: Group; q?: string; type?: CareType; centreId?: number; page: number }): Promise<{ items: CareServiceCard[]; total: number }> {
    await this.gate(KINDS[f.group][0]!);
    const q = this.live().whereIn('c.kind', KINDS[f.group]).join('care_services as x', 'x.seller_id', 'c.seller_id').where({ 'x.is_on': 1, 'x.is_removed': 0 }).whereNull('x.stopped').whereRaw('FIND_IN_SET(x.type, c.types) > 0');
    if (f.type) q.where('x.type', f.type);
    if (f.centreId) q.where('c.seller_id', f.centreId);
    for (const w of this.words(f.q)) q.where((b) => b.where('x.name', 'like', w).orWhere('x.detail', 'like', w).orWhere('x.doctor', 'like', w).orWhere('s.name', 'like', w));
    const [{ n }] = (await q.clone().count({ n: '*' })) as [{ n: number }];
    const rows = (await q.orderByRaw(f.group === 'HOSPITAL' ? "FIELD(x.type, 'OPD', 'OPERATION', 'BED', 'ICU', 'VENTILATOR') = 0, FIELD(x.type, 'OPD', 'OPERATION', 'BED', 'ICU', 'VENTILATOR'), x.name, x.price" : 'c.is_open DESC, x.name, x.price').limit(PAGE).offset((f.page - 1) * PAGE).select('c.*', 's.name as centre_name', 's.address', 'x.id', 'x.type', 'x.name', 'x.detail', 'x.prep', 'x.price', 'x.report_hours', 'x.rx_required', 'x.at_home', 'x.doctor as x_doctor', 'x.free_now')) as Row[];
    const centres = new Map((await this.dressed([...new Map(rows.map((r) => [Number(r.seller_id), this.card(r, String(r.centre_name))])).values()])).map((c) => [c.id, c]));
    const items = await this.feedback.dress(rows.map((r) => ({ ...this.base({ ...r, doctor: r.x_doctor }), centre: centres.get(Number(r.seller_id))! })), ['CARE_SERVICE', (c) => c.id], null);
    return { total: Number(n), items };
  }
  private base(r: Row): Omit<CareServiceCard, 'centre'> {
    return {
      id: Number(r.id), type: r.type as CareType, name: String(r.name), detail: (r.detail as string | null) ?? null, prep: (r.prep as string | null) ?? null, price: String(r.price), reportHours: Number(r.report_hours), rxRequired: Number(r.rx_required) === 1, atHome: Number(r.at_home) === 1, doctor: (r.doctor as string | null) ?? null, freeNow: r.free_now === null || r.free_now === undefined ? null : Number(r.free_now),
    };
  }

  /** Free times of one day, in the centre's own steps. A closed day, a past time and a full one are simply not there. */
  async slots(centreId: number, date: string): Promise<CareSlot[]> {
    const c = (await this.live().where('c.seller_id', centreId).first('c.*')) as Row | undefined;
    if (!c) throw notFound();
    await this.gate(c.kind as CareKind);
    return this.freeSlots(this.db, c, date);
  }
  async freeSlots(conn: Knex | Knex.Transaction, c: Row, date: string): Promise<CareSlot[]> {
    const last = istDate(new Date(Date.now() + (await this.settings.int('care_days_ahead', 7)) * 86_400_000));
    if (Number(c.is_open) !== 1 || date < istDate() || date > last) return [];
    if (String(c.off_days).split(',').includes(String(new Date(`${date}T00:00:00Z`).getUTCDay()))) return [];
    const from = Date.now() + (await this.settings.int('care_lead_minutes', 60)) * 60_000;
    const taken = new Map(((await conn('care_bookings').where({ seller_id: c.seller_id }).whereIn('status', HOLDS).whereBetween('slot_at', [`${date} 00:00:00`, `${date} 23:59:59`]).groupByRaw('DATE_FORMAT(slot_at, "%H:%i")').select(conn.raw('DATE_FORMAT(slot_at, "%H:%i") AS t')).count({ n: '*' })) as unknown as { t: string; n: number }[]).map((x) => [x.t, Number(x.n)]));
    const min = (t: unknown): number => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));
    const out: CareSlot[] = [];
    for (let m = min(c.open_from); m < min(c.open_to); m += Number(c.slot_min)) {
      const time = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const left = Number(c.slot_cap) - (taken.get(time) ?? 0);
      if (left > 0 && slotIso(date, time).getTime() >= from) out.push({ time, left });
    }
    return out;
  }

  // ── the centre's own panel ──
  /** 404 for a shop that is not a test centre. */
  async centreOf(u: AuthUser): Promise<Row> {
    const r = (await this.db('care_centres as c').join('sellers as s', 's.id', 'c.seller_id').where('s.user_id', u.id).whereNot('s.status', 'ARCHIVED').first('c.*', 's.name', 's.address', 's.status as shop_status')) as Row | undefined;
    if (!r) throw notFound();
    await this.gate(r.kind as CareKind);
    return r;
  }
  static stopped(r: Row): string | null {
    if (r.blocked_reason) return String(r.blocked_reason);
    if (r.shop_status && r.shop_status !== 'ACTIVE') return 'केंद्र एडमिन ने रोका है';
    return dateOnly(r.reg_till) < istDate() ? 'रजिस्ट्रेशन की तारीख़ निकल गई — नया प्रमाण-पत्र डालें और एडमिन को बताएँ' : null;
  }
  async working(u: AuthUser): Promise<Row> {
    const r = await this.centreOf(u);
    const why = CareService.stopped(r);
    if (why) throw rule(why, 'This centre is stopped or its registration has run out');
    return r;
  }
  private full(r: Row, services: Row[], depts: CareCentreCard['depts'] = []): CareCentreMine {
    return {
      ...this.card(r, undefined, depts), regTill: dateOnly(r.reg_till), doctorReg: String(r.doctor_reg), types: String(r.types).split(',') as CareType[], offDays: String(r.off_days).split(',').filter(Boolean).map(Number), slotMin: Number(r.slot_min), slotCap: Number(r.slot_cap),
      fees: { home: String(r.home_fee), ride: String(r.ride_fee), paper: String(r.paper_fee), ambulance: String(r.ambulance_fee) }, stopped: CareService.stopped(r), services: services.map((x) => this.mineService(x)),
    };
  }
  private mineService(r: Row): CareServiceMine {
    return { ...this.base(r), isOn: Number(r.is_on) === 1, stopped: (r.stopped as string | null) ?? null, ...(r.centre_name ? { centreName: String(r.centre_name) } : {}) };
  }
  async mine(u: AuthUser): Promise<CareCentreMine> {
    const r = await this.centreOf(u);
    const depts = (await this.deptsOf([Number(r.seller_id)])).get(Number(r.seller_id));
    return this.full(r, (await this.db('care_services').where({ seller_id: r.seller_id, is_removed: 0 }).orderBy([{ column: 'type' }, { column: 'name' }]).limit(MAX_SERVICES)) as Row[], depts);
  }

  private async feeOk(ambulance: number, ...fees: number[]): Promise<void> {
    const top = await this.settings.int('care_max_ambulance_fee', 3000);
    if (ambulance > top) throw rule(`एम्बुलेंस का चार्ज ₹${top} से ज़्यादा नहीं`, `The ambulance charge cannot be more than ₹${top}`, 'ambulanceFee');
    const max = await this.settings.int('care_max_trip_fee', 500);
    if (fees.some((f) => f > max)) throw rule(`यह चार्ज ₹${max} से ज़्यादा नहीं`, `This charge cannot be more than ₹${max}`, 'fee');
  }
  async saveCentre(u: AuthUser, b: CentreInput): Promise<CareCentreMine> {
    const r = await this.centreOf(u);
    const hospital = r.kind === 'HOSPITAL';
    await this.feeOk(b.ambulanceFee, b.homeFee, b.rideFee, b.paperFee);
    if (b.ambulanceOn && hospital && !(await this.db('kyc_documents').where({ user_id: u.id, kind: 'AMBULANCE', status: 'ACCEPTED' }).first('id'))) throw rule('पहले एम्बुलेंस का काग़ज़ (RC) भेजें — मंज़ूर होते ही चालू कर सकते हैं', 'Send the ambulance’s paper (RC) first — you can switch it on once it is accepted', 'ambulanceOn');
    if (b.openTo <= b.openFrom) throw rule('बंद होने का समय खुलने के बाद का रखें', 'Closing time must be after opening time', 'openTo');
    await this.db('care_centres').where({ seller_id: r.seller_id }).update({
      is_open: b.isOpen ? 1 : 0, open_from: b.openFrom, open_to: b.openTo, off_days: [...new Set(b.offDays)].sort().join(','), slot_min: b.slotMin, slot_cap: b.slotCap,
      home_on: b.homeOn ? 1 : 0, home_fee: b.homeFee.toFixed(2), ride_on: b.rideOn ? 1 : 0, ride_fee: b.rideFee.toFixed(2), paper_on: b.paperOn ? 1 : 0, paper_fee: b.paperFee.toFixed(2),
      ...(hospital ? { ambulance_on: b.ambulanceOn ? 1 : 0, ambulance_fee: b.ambulanceFee.toFixed(2), emergency: b.emergency ? 1 : 0, about: b.about || null } : {}),
    });
    if (hospital && b.deptIds) await this.setDepts(this.db, Number(r.seller_id), await this.realDepts(b.deptIds));
    return this.mine(u);
  }

  private async setDepts(conn: Knex | Knex.Transaction, sellerId: number, ids: number[]): Promise<void> {
    await conn('care_centre_depts').where({ seller_id: sellerId }).delete();
    if (ids.length) await conn('care_centre_depts').insert(ids.map((dept_id) => ({ seller_id: sellerId, dept_id })));
  }

  async assertAllowed(text: string): Promise<void> {
    const words = (await this.settings.str('care_blocked_words', '')).split(',').map((w) => w.trim().toLowerCase()).filter((w) => w.length > 2);
    if (words.some((w) => text.toLowerCase().includes(w))) throw rule('यह जाँच यहाँ नहीं दी जा सकती — भ्रूण का लिंग बताना अपराध है', 'This cannot be listed — telling the sex of an unborn child is a crime', 'name');
  }

  async saveService(u: AuthUser, id: number | null, b: ServiceInput, ip: string): Promise<CareCentreMine> {
    const c = await this.working(u);
    if (!String(c.types).split(',').includes(b.type)) throw rule('इस तरह की जाँच के लिए पहले उसका सरकारी काग़ज़ भेजें — एडमिन जाँचकर चालू करेंगे', 'Send the government paper for this kind of test first — the admin will switch it on', 'type');
    await this.assertAllowed(`${b.name} ${b.detail ?? ''} ${b.prep ?? ''}`);
    const row = {
      type: b.type, name: b.name, detail: b.detail || null, prep: b.prep || null, price: b.price.toFixed(2), report_hours: b.reportHours,
      rx_required: b.rxRequired || CARE_RX_TYPES.includes(b.type) ? 1 : 0, at_home: b.atHome && HOME_TYPES.includes(b.type) ? 1 : 0, doctor: b.doctor || null, free_now: CARE_DAY_TYPES.includes(b.type) ? (b.freeNow ?? null) : null,
    };
    let sid = id;
    if (id) {
      if (!(await this.db('care_services').where({ id, seller_id: c.seller_id, is_removed: 0 }).update(row))) throw notFound();
    } else {
      const [{ n }] = (await this.db('care_services').where({ seller_id: c.seller_id, is_removed: 0 }).count({ n: '*' })) as [{ n: number }];
      if (Number(n) >= MAX_SERVICES) throw conflict('सूची भर गई है — पुरानी जाँचें हटाएँ', undefined, 'The list is full — remove old tests');
      [sid] = (await this.db('care_services').insert({ seller_id: c.seller_id, ...row })) as [number];
    }
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: id ? 'care.service_edit' : 'care.service_add', entityType: 'care_service', entityId: sid ?? undefined, after: { type: b.type, name: b.name, price: row.price }, ip });
    return this.mine(u);
  }
  async changeService(u: AuthUser, id: number, what: 'ON' | 'OFF' | 'REMOVE'): Promise<CareCentreMine> {
    const c = await this.centreOf(u);
    if (!(await this.db('care_services').where({ id, seller_id: c.seller_id, is_removed: 0 }).update(what === 'REMOVE' ? { is_removed: 1 } : { is_on: what === 'ON' ? 1 : 0 }))) throw notFound();
    return this.mine(u);
  }

  // ── admin ──
  async adminCentres(): Promise<unknown[]> {
    const rows = (await this.db('care_centres as c').join('sellers as s', 's.id', 'c.seller_id').orderBy('c.reg_till').limit(300).select('c.*', 's.name', 's.address', 's.status as shop_status', 's.user_id', 's.commission_pct')) as Row[];
    return rows.map((r) => ({ ...this.full(r, []), userId: r.user_id === null ? null : Number(r.user_id), commissionPct: String(r.commission_pct), blockedReason: r.blocked_reason ?? null }));
  }
  /** Which papers the law wants for these kinds of test and he has not had accepted. */
  async missingLaw(conn: Knex | Knex.Transaction, userId: number, types: readonly CareType[]): Promise<string[]> {
    const need = careLawPapers(types);
    if (!need.length) return [];
    const have = (await conn('kyc_documents').where({ user_id: userId, status: 'ACCEPTED' }).whereIn('kind', need).pluck('kind')) as string[];
    return need.filter((k) => !have.includes(k));
  }
  async adminSaveCentre(id: number, b: AdminCentreInput, actor: AuthUser, ip: string): Promise<void> {
    const had = (await this.db('care_centres as c').join('sellers as s', 's.id', 'c.seller_id').where('c.seller_id', id).first('c.*', 's.user_id')) as Row | undefined;
    if (!had) throw notFound();
    await this.feeOk(b.ambulanceFee, b.homeFee, b.rideFee, b.paperFee);
    if (!this.typesFit(had.kind as CareKind, b.types)) throw new AppError('VALIDATION_FAILED', {}, { field: 'types' });
    // asked for what is being added: a centre whose paper was turned down later must still be stoppable
    const added = b.types.filter((x) => !String(had.types).split(',').includes(x));
    const missing = had.user_id ? await this.missingLaw(this.db, Number(had.user_id), added) : [];
    if (missing.length) throw rule(`पहले ये काग़ज़ मंज़ूर करें: ${missing.join(', ')}`, `Accept these papers first: ${missing.join(', ')}`, 'types');
    const fees = { home_fee: b.homeFee.toFixed(2), ride_fee: b.rideFee.toFixed(2), paper_fee: b.paperFee.toFixed(2), ambulance_fee: b.ambulanceFee.toFixed(2) };
    await this.db('care_centres').where({ seller_id: id }).update({ reg_no: b.regNo, reg_till: b.regTill, doctor: b.doctor, doctor_reg: b.doctorReg, types: b.types.join(','), blocked_reason: b.blockedReason, reg_alert: null, verified_by: actor.id, verified_at: this.db.fn.now(), ...fees });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'care.centre_edit', entityType: 'seller', entityId: id, before: { regTill: dateOnly(had.reg_till), types: had.types, blocked: had.blocked_reason ?? null, home: had.home_fee, ride: had.ride_fee, paper: had.paper_fee, ambulance: had.ambulance_fee }, after: { ...b, types: b.types.join(',') }, ip });
    if (!had.user_id) return;
    const tell = (title: string, body: string): Promise<unknown> => this.notify.send({ userId: Number(had.user_id), type: 'care.centre', title, body, linkUrl: '/seller/jaanch', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    if ((had.blocked_reason ?? null) !== b.blockedReason) await tell(b.blockedReason ? 'आपका केंद्र रोका गया है' : 'आपका केंद्र फिर चालू है', b.blockedReason ?? 'ग्राहक अब आपकी जाँचें देख सकते हैं');
    if (Number(had.home_fee) !== b.homeFee || Number(had.ride_fee) !== b.rideFee || Number(had.paper_fee) !== b.paperFee || Number(had.ambulance_fee) !== b.ambulanceFee) await tell('एडमिन ने आपके चार्ज बदले', `घर आने का ₹${b.homeFee}, गाड़ी का ₹${b.rideFee}, काग़ज़ी रिपोर्ट का ₹${b.paperFee}${had.kind === 'HOSPITAL' ? `, एम्बुलेंस का ₹${b.ambulanceFee}` : ''}`);
  }
  async adminServices(f: { q?: string; page: number }): Promise<{ items: CareServiceMine[]; total: number }> {
    const q = this.db('care_services as x').join('sellers as s', 's.id', 'x.seller_id').where('x.is_removed', 0);
    if (f.q) {
      const like = `%${f.q.replace(/[\\%_]/g, '\\$&')}%`;
      q.where((b) => b.where('x.name', 'like', like).orWhere('s.name', 'like', like));
    }
    const [{ n }] = (await q.clone().count({ n: '*' })) as [{ n: number }];
    const rows = (await q.orderBy('x.updated_at', 'desc').limit(50).offset((f.page - 1) * 50).select('x.*', 's.name as centre_name')) as Row[];
    return { total: Number(n), items: rows.map((r) => this.mineService(r)) };
  }
  /** A listed test is live at once (the centre was verified); the admin can stop one, with his reason, and let it back. */
  async stopService(id: number, reason: string | null, actor: AuthUser, ip: string): Promise<void> {
    const x = (await this.db('care_services as x').join('sellers as s', 's.id', 'x.seller_id').where({ 'x.id': id, 'x.is_removed': 0 }).first('x.name', 'x.stopped', 's.user_id')) as Row | undefined;
    if (!x) throw notFound();
    await this.db('care_services').where({ id }).update({ stopped: reason });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'care.service_stop', entityType: 'care_service', entityId: id, before: { stopped: x.stopped ?? null }, after: { stopped: reason }, ip });
    if (x.user_id) await this.notify.send({ userId: Number(x.user_id), type: 'care.service', title: reason ? 'यह जाँच नहीं दिखेगी' : 'जाँच फिर दिखने लगी', body: `${String(x.name)}${reason ? ` — ${reason}` : ''}`, linkUrl: '/seller/jaanch', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
  }

  /** From the application (C211): what it may list is what its papers allow. */
  async centreFor(trx: Knex.Transaction, appId: number, sellerId: number, actor: AuthUser): Promise<void> {
    const a = (await trx('partner_applications').where({ id: appId }).first()) as Row;
    const row = { kind: a.care_kind, reg_no: a.care_reg_no, reg_till: a.care_reg_till, doctor: a.care_doctor, doctor_reg: a.care_doctor_reg, types: a.care_types, blocked_reason: null, verified_by: actor.id, verified_at: trx.fn.now() };
    await trx('care_centres').insert({ seller_id: sellerId, ...row }).onConflict('seller_id').merge(row);
    await trx('sellers').where({ id: sellerId }).update({ commission_pct: String(Math.min(50, Math.max(0, await this.settings.num(a.care_kind === 'HOSPITAL' ? 'hospital_commission_pct' : 'care_commission_pct', 0)))) });
    if (a.care_dept_ids) await this.setDepts(trx, sellerId, String(a.care_dept_ids).split(',').map(Number));
  }

  async regAlerts(): Promise<number> {
    const soon = istDate(new Date(Date.now() + 30 * 86_400_000));
    const again = istDate(new Date(Date.now() - 14 * 86_400_000));
    const rows = (await this.db('care_centres as c').join('sellers as s', 's.id', 'c.seller_id').where('c.reg_till', '<=', soon).where((b) => b.whereNull('c.reg_alert').orWhere('c.reg_alert', '<', again).orWhereRaw('c.reg_alert <= c.reg_till AND c.reg_till < ?', [istDate()])).limit(50).select('c.seller_id', 'c.reg_till', 's.name', 's.user_id')) as Row[];
    for (const r of rows) {
      await this.db('care_centres').where({ seller_id: r.seller_id }).update({ reg_alert: istDate() });
      const till = dateOnly(r.reg_till);
      const over = till < istDate();
      const title = over ? 'केंद्र के रजिस्ट्रेशन की तारीख़ निकल गई' : 'केंद्र का रजिस्ट्रेशन जल्द ख़त्म होगा';
      if (r.user_id) await this.notify.send({ userId: Number(r.user_id), type: 'care.reg', title, body: over ? 'नया प्रमाण-पत्र डालने तक आपकी जाँचें नहीं दिखेंगी' : `आख़िरी तारीख़ ${till}. नया प्रमाण-पत्र पैनल में डालें।`, linkUrl: '/seller/jaanch', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
      await this.notify.sendToPermission('care.manage', { type: 'care.reg', title, body: `${String(r.name)} · ${till}`, linkUrl: '/admin/jaanch', channels: ['IN_APP', 'PUSH'], dedupeKey: `care:reg:${String(r.seller_id)}:${istDate()}` }).catch(() => undefined);
    }
    return rows.length;
  }
}
