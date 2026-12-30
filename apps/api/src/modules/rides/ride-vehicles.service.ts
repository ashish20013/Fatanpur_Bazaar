import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PAPERS_WITH_NUMBER, RIDE_DOC_KINDS, RIDE_DOCS_WITH_EXPIRY, RIDE_MAX_SEATS, RIDE_PERSON_DOCS, cleanPaperNumber, paperNumberError, type RideDocKind, type RideLegalCheck, type RideVehicle, type RideVehicleDoc, type RideVehicleKind } from '@fb/shared-types';
import { holdsRole, notOwn } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { openPhoto } from '../../common/utils/image';
import { isImage, sniffMime } from '../../common/utils/filetype';
import { signToken, verifyToken } from '../../common/utils/hash';
import { uuid } from '../../common/utils/ids';
import { dateOnly, istDate } from '../../common/utils/time';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';
import { CronService } from '../jobs/cron.service';

const TOKEN_TTL_SEC = 600; // MASTER §12: signed URL, 10 min
const MAX_VEHICLES = 3;
const bad = (field: string, hi: string, en: string): AppError => new AppError('BUSINESS_RULE', { reason: hi, reasonEn: en }, { field });
const MAX_DOCS_PER_VEHICLE = 20;
/** Indian registration number, stored without spaces or dashes: UP72AB1234, UP72 AB 1234, 22BH1234AA (BH series). */
const REG_NO = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2})$/;
export const normaliseRegNo = (s: string): string => s.toUpperCase().replace(/[\s\-.]/g, '');

type VehicleRow = { id: number; rider_id: number; kind: RideVehicleKind; reg_no: string; model: string; colour: string | null; seats: number; status: RideVehicle['status']; review_note: string | null; rider_name?: string | null; ride_only?: number | null };
type DocRow = { id: number; vehicle_id: number; rider_id: number; kind: RideDocKind; doc_no: string | null; expires_on: unknown; status: RideVehicleDoc['status']; review_note: string | null; created_at: unknown };

/**
 * v2 P10a (C161, C162) — a rider's ride vehicles and their papers, the reviewer's checks, and the owner's legal record.
 * Papers are private files like KYC (A41): real type from the bytes, images re-encoded, private folder, 10-minute signed
 * link bound to the viewer and re-checked against the DB, every view audited. A vehicle is "ready" only when the server
 * says so: approved + every paper the panel lists for its kind accepted and in date. Nothing is ever hard-deleted.
 */
@Injectable()
export class RideVehiclesService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    // C162: rides cannot be switched on without a current legal-check record from the owner
    this.settings.registerEnableGuard('feature_rides_enabled', async () =>
      (await this.currentLegalCheck()) ? null : 'सवारी चालू करने से पहले "कानूनी जाँच" का रिकॉर्ड डालें (आज तक मान्य)',
    );
    this.cron.register({ name: 'rides:paper-expiry', schedule: { dailyAt: '09:05' }, run: async () => `${await this.expiryAlerts()} alerts` });
  }

  private async requiredDocs(kind: RideVehicleKind): Promise<RideDocKind[]> {
    const raw = await this.settings.str(`ride_docs_${kind.toLowerCase()}`, kind === 'BIKE' ? 'RC,INSURANCE,LICENCE' : 'RC,INSURANCE,LICENCE,PERMIT');
    return raw
      .split(',')
      .map((x) => x.trim().toUpperCase())
      .filter((x): x is RideDocKind => (RIDE_DOC_KINDS as readonly string[]).includes(x));
  }

  private async riderGate(user: AuthUser): Promise<void> {
    if (!(await this.settings.feature('rides'))) throw notFound();
    if (user.role !== 'DELIVERY_BOY') throw notFound();
  }

  private link(docId: number, viewerId: number): string {
    return `/v1/files/ride-doc/${signToken({ rdocId: docId, uid: viewerId, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC }, this.env.APP_SECRET)}`;
  }

  /** Vehicles (+ papers with fresh links for THIS viewer) and the server's readiness verdict. */
  private async build(rows: VehicleRow[], viewer: AuthUser, withRider: boolean): Promise<RideVehicle[]> {
    if (!rows.length) return [];
    const docs = (await this.db('ride_vehicle_docs')
      .whereIn('rider_id', [...new Set(rows.map((r) => r.rider_id))])
      .orderBy('id', 'desc')
      .select('id', 'vehicle_id', 'rider_id', 'kind', 'doc_no', 'expires_on', 'status', 'review_note', 'created_at')) as DocRow[];
    const today = istDate();
    const warnDays = Math.min(90, Math.max(1, await this.settings.int('ride_doc_warn_days', 15)));
    const warnBy = istDate(new Date(Date.now() + warnDays * 86_400_000));
    const out: RideVehicle[] = [];
    for (const r of rows) {
      const mine = docs.filter((d) => Number(d.vehicle_id) === Number(r.id));
      const need = await this.requiredDocs(r.kind);
      const missing: RideDocKind[] = [];
      const expiringSoon: { kind: RideDocKind; expiresOn: string }[] = [];
      for (const k of need) {
        // the newest accepted paper of that kind that is still in date
        const ok = (RIDE_PERSON_DOCS.includes(k) ? docs.filter((d) => Number(d.rider_id) === Number(r.rider_id)) : mine).find((d) => d.kind === k && d.status === 'ACCEPTED' && (d.expires_on === null || dateOnly(d.expires_on) >= today));
        if (!ok) missing.push(k);
        else if (ok.expires_on !== null && dateOnly(ok.expires_on) <= warnBy) expiringSoon.push({ kind: k, expiresOn: dateOnly(ok.expires_on) });
      }
      out.push({
        id: Number(r.id),
        kind: r.kind,
        regNo: r.reg_no,
        model: r.model,
        colour: r.colour,
        seats: Number(r.seats),
        status: r.status,
        reviewNote: r.review_note,
        docs: mine.map((d) => ({
          id: Number(d.id),
          kind: d.kind,
          docNo: d.doc_no,
          expiresOn: d.expires_on === null ? null : dateOnly(d.expires_on),
          status: d.status,
          reviewNote: d.review_note,
          createdAt: new Date(d.created_at as string).toISOString(),
          fileUrl: this.link(Number(d.id), viewer.id),
        })),
        ready: r.status === 'APPROVED' && missing.length === 0,
        missing,
        expiringSoon,
        ...(withRider ? { riderId: Number(r.rider_id), riderName: r.rider_name ?? undefined, rideOnly: Number(r.ride_only ?? 0) === 1 } : {}),
      });
    }
    return out;
  }

  /**
   * P10b — on-duty, active riders whose vehicle of this kind is ready right now (same rule as `ready` above).
   * Returns one ready vehicle per rider (the oldest). `anyDuty` — the admin may also call one who is off duty (C191).
   */
  async readyRiders(kind: RideVehicleKind, riderId?: number, conn: Knex | Knex.Transaction = this.db, anyDuty = false): Promise<{ riderId: number; vehicleId: number; rideOnly: boolean }[]> {
    const q = conn('ride_vehicles as v')
      .join('users as u', 'u.id', 'v.rider_id')
      .join('staff_profiles as s', 's.user_id', 'u.id')
      .where({ 'v.kind': kind, 'v.status': 'APPROVED', 'u.status': 'ACTIVE' })
      .where(holdsRole('u', 'DELIVERY_BOY'))
      .orderBy('v.id', 'asc')
      .select('v.id', 'v.rider_id', 's.ride_only');
    if (!anyDuty) q.where('s.is_available', 1);
    if (riderId) q.where('v.rider_id', riderId);
    const rows = (await q) as { id: number; rider_id: number; ride_only: number }[];
    if (!rows.length) return [];
    const need = await this.requiredDocs(kind);
    const today = istDate();
    const docs = (await conn('ride_vehicle_docs')
      .whereIn('rider_id', [...new Set(rows.map((r) => r.rider_id))])
      .where('status', 'ACCEPTED')
      .where((w) => w.whereNull('expires_on').orWhere('expires_on', '>=', today))
      .select('vehicle_id', 'rider_id', 'kind')) as { vehicle_id: number; rider_id: number; kind: RideDocKind }[];
    const out: { riderId: number; vehicleId: number; rideOnly: boolean }[] = [];
    const seen = new Set<number>();
    for (const r of rows) {
      if (seen.has(Number(r.rider_id))) continue;
      const have = new Set(docs.filter((d) => Number(d.vehicle_id) === Number(r.id) || (RIDE_PERSON_DOCS.includes(d.kind) && Number(d.rider_id) === Number(r.rider_id))).map((d) => d.kind));
      if (need.every((k) => have.has(k))) {
        out.push({ riderId: Number(r.rider_id), vehicleId: Number(r.id), rideOnly: Number(r.ride_only) === 1 });
        seen.add(Number(r.rider_id));
      }
    }
    return out;
  }

  /** C192 — every vehicle that may carry passengers by its papers (duty does not matter: it is for a later time). */
  async readyVehicleIds(kind?: RideVehicleKind): Promise<number[]> {
    const rows = (await this.db('ride_vehicles as v')
      .join('users as u', 'u.id', 'v.rider_id')
      .where({ 'v.status': 'APPROVED', 'u.status': 'ACTIVE' })
      .where(holdsRole('u', 'DELIVERY_BOY'))
      .modify((q) => (kind ? q.where('v.kind', kind) : q))
      .select('v.id', 'v.rider_id', 'v.kind')) as { id: number; rider_id: number; kind: RideVehicleKind }[];
    if (!rows.length) return [];
    const docs = (await this.db('ride_vehicle_docs')
      .whereIn('rider_id', [...new Set(rows.map((r) => r.rider_id))])
      .where('status', 'ACCEPTED')
      .where((w) => w.whereNull('expires_on').orWhere('expires_on', '>=', istDate()))
      .select('vehicle_id', 'rider_id', 'kind')) as { vehicle_id: number; rider_id: number; kind: RideDocKind }[];
    const need = new Map<RideVehicleKind, RideDocKind[]>();
    for (const k of new Set(rows.map((r) => r.kind))) need.set(k, await this.requiredDocs(k));
    return rows
      .filter((r) => need.get(r.kind)!.every((k) => docs.some((d) => d.kind === k && (Number(d.vehicle_id) === Number(r.id) || (RIDE_PERSON_DOCS.includes(k) && Number(d.rider_id) === Number(r.rider_id))))))
      .map((r) => Number(r.id));
  }

  // ── rider ──
  async mine(user: AuthUser): Promise<RideVehicle[]> {
    await this.riderGate(user);
    const rows = (await this.db('ride_vehicles').where({ rider_id: user.id }).whereNot('status', 'ARCHIVED').orderBy('id', 'asc')) as VehicleRow[];
    return this.build(rows, user, false);
  }

  async add(user: AuthUser, b: { kind: RideVehicleKind; regNo: string; model: string; colour?: string; seats: number }, ip: string): Promise<RideVehicle> {
    await this.riderGate(user);
    const regNo = normaliseRegNo(b.regNo);
    if (!REG_NO.test(regNo)) throw bad('regNo', 'गाड़ी नंबर सही नहीं — जैसे UP72AB1234', 'Vehicle number not valid — like UP72AB1234');
    if (b.seats < 1 || b.seats > RIDE_MAX_SEATS[b.kind]) throw new AppError('VALIDATION_FAILED', {}, { field: 'seats' });
    const [{ n }] = (await this.db('ride_vehicles').where({ rider_id: user.id }).whereNot('status', 'ARCHIVED').count({ n: '*' })) as { n: number }[];
    if (Number(n) >= MAX_VEHICLES) throw conflict(`ज़्यादा से ज़्यादा ${MAX_VEHICLES} गाड़ियाँ`, undefined, `At most ${MAX_VEHICLES} vehicles`);
    const taken = await this.db('ride_vehicles').where({ reg_no: regNo }).first('id', 'rider_id', 'status');
    if (taken) throw conflict('यह गाड़ी नंबर पहले से दर्ज है — कस्टमर केयर से बात करें', undefined, 'This vehicle number is already registered — talk to customer care');
    const [id] = await this.db('ride_vehicles').insert({ rider_id: user.id, kind: b.kind, reg_no: regNo, model: b.model.trim(), colour: b.colour?.trim() || null, seats: b.seats });
    await this.audit.log({ actorId: user.id, actorRole: user.role, action: 'ride_vehicle.add', entityType: 'ride_vehicle', entityId: Number(id), after: { kind: b.kind, regNo }, ip });
    await this.notify.sendToPermission('rides.verify', { type: 'ride_vehicle.new', title: 'नई सवारी गाड़ी', body: `${b.kind} ${regNo} — काग़ज़ जाँचें`, linkUrl: '/admin/ride-vehicles', channels: ['IN_APP'], dedupeKey: `rv:new:${id}` }).catch(() => undefined);
    return (await this.mine(user)).find((v) => v.id === Number(id))!;
  }

  async addDoc(user: AuthUser, vehicleId: number, b: { kind: RideDocKind; docNo?: string; expiresOn?: string }, buf: Buffer, ip: string): Promise<RideVehicle> {
    await this.riderGate(user);
    const v = await this.db('ride_vehicles').where({ id: vehicleId, rider_id: user.id }).whereNot('status', 'ARCHIVED').first('id', 'reg_no');
    if (!v) throw notFound();
    const no = b.docNo ? cleanPaperNumber(b.docNo) : '';
    const wrong = PAPERS_WITH_NUMBER.includes(b.kind) ? paperNumberError(b.kind, no, v.reg_no as string) : null;
    if (wrong) throw bad('docNo', wrong.hi, wrong.en);
    const needsExpiry = RIDE_DOCS_WITH_EXPIRY.includes(b.kind);
    if (needsExpiry && !b.expiresOn) throw bad('expiresOn', 'इस काग़ज़ की आख़िरी तारीख़ डालें', 'Enter this paper’s expiry date');
    if (b.expiresOn && b.expiresOn < istDate()) throw bad('expiresOn', 'इस काग़ज़ की मियाद ख़त्म हो चुकी है — नया काग़ज़ डालें', 'This paper has expired — upload the new one');
    const [{ n }] = (await this.db('ride_vehicle_docs').where({ vehicle_id: vehicleId }).count({ n: '*' })) as { n: number }[];
    if (Number(n) >= MAX_DOCS_PER_VEHICLE) throw conflict('काग़ज़ों की सीमा पूरी — कस्टमर केयर से बात करें', undefined, 'Paper limit reached — talk to customer care');
    const mime = sniffMime(buf);
    if (!mime) throw new AppError('UNSUPPORTED_FILE');
    let out = buf;
    let ext = 'pdf';
    if (isImage(mime)) {
      out = await openPhoto(buf).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
      ext = 'jpg';
    } else if (!buf.subarray(0, 1024).toString('latin1').startsWith('%PDF-')) {
      throw new AppError('UNSUPPORTED_FILE');
    }
    await mkdir(join(this.env.STORAGE_PATH, 'private', 'ride-docs', String(user.id)), { recursive: true, mode: 0o700 });
    const rel = `private/ride-docs/${user.id}/${uuid()}.${ext}`;
    await writeFile(join(this.env.STORAGE_PATH, rel), out, { mode: 0o600 });
    const [id] = await this.db('ride_vehicle_docs').insert({
      vehicle_id: vehicleId,
      rider_id: user.id,
      kind: b.kind,
      doc_no: no || null,
      expires_on: b.expiresOn ?? null,
      file_path: rel,
      file_mime: ext === 'jpg' ? 'image/jpeg' : 'application/pdf',
      file_size: out.length,
    });
    await this.audit.log({ actorId: user.id, actorRole: user.role, action: 'ride_doc.add', entityType: 'ride_vehicle_doc', entityId: Number(id), after: { vehicleId, kind: b.kind, expiresOn: b.expiresOn ?? null }, ip });
    await this.notify.sendToPermission('rides.verify', { type: 'ride_doc.new', title: 'सवारी गाड़ी का काग़ज़', body: `${b.kind} — जाँचें`, linkUrl: '/admin/ride-vehicles', channels: ['IN_APP'], dedupeKey: `rv:doc:${vehicleId}:${new Date().toISOString().slice(0, 13)}` }).catch(() => undefined);
    return (await this.mine(user)).find((x) => x.id === vehicleId)!;
  }

  // ── reviewer (rides.verify) ──
  async adminList(viewer: AuthUser, status?: RideVehicle['status']): Promise<RideVehicle[]> {
    const q = this.db('ride_vehicles as v')
      .leftJoin('users as u', 'u.id', 'v.rider_id')
      .leftJoin('staff_profiles as s', 's.user_id', 'v.rider_id')
      .orderByRaw("FIELD(v.status, 'PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED'), v.id DESC")
      .limit(200)
      .select('v.id', 'v.rider_id', 'v.kind', 'v.reg_no', 'v.model', 'v.colour', 'v.seats', 'v.status', 'v.review_note', 'u.name as rider_name', 's.ride_only');
    if (status) q.where('v.status', status);
    return this.build((await q) as VehicleRow[], viewer, true);
  }

  /** C191 — "only rides": deliveries never ring him; a ride rings him after the delivery riders had their turn. */
  async setRideOnly(riderId: number, rideOnly: boolean, actor: AuthUser, ip: string): Promise<void> {
    const p = await this.db('staff_profiles as s').join('users as u', 'u.id', 's.user_id').where({ 's.user_id': riderId }).where(holdsRole('u', 'DELIVERY_BOY')).first('s.ride_only');
    if (!p) throw notFound();
    await this.db('staff_profiles').where({ user_id: riderId }).update({ ride_only: rideOnly ? 1 : 0 });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'rider.ride_only', entityType: 'user', entityId: riderId, before: { rideOnly: Number(p.ride_only) === 1 }, after: { rideOnly }, ip });
  }

  async reviewVehicle(id: number, status: 'APPROVED' | 'REJECTED' | 'ARCHIVED', note: string | undefined, actor: AuthUser, ip: string): Promise<void> {
    const v = await this.db('ride_vehicles').where({ id }).first('id', 'rider_id', 'status', 'reg_no');
    if (!v) throw notFound();
    notOwn(actor, Number(v.rider_id));
    if (status !== 'APPROVED' && (note ?? '').trim().length < 3) throw bad('note', 'वजह लिखें (राइडर को दिखेगी)', 'Write a reason (the rider sees it)');
    await this.db('ride_vehicles').where({ id }).update({ status, review_note: note?.trim().slice(0, 255) || null, reviewed_by: actor.id, reviewed_at: this.db.fn.now() });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: `ride_vehicle.${status.toLowerCase()}`, entityType: 'ride_vehicle', entityId: id, before: { status: v.status }, after: { status }, reason: note, ip });
    const title = status === 'APPROVED' ? 'आपकी सवारी गाड़ी मंज़ूर' : status === 'REJECTED' ? 'सवारी गाड़ी मंज़ूर नहीं' : 'सवारी गाड़ी हटाई गई';
    await this.notify.send({ userId: Number(v.rider_id), type: 'ride_vehicle.review', title, body: `${v.reg_no}${note ? ` — ${note.trim().slice(0, 160)}` : ''}`, linkUrl: '/delivery/vehicles', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
  }

  async reviewDoc(id: number, status: 'ACCEPTED' | 'REJECTED', note: string | undefined, actor: AuthUser, ip: string): Promise<void> {
    const d = await this.db('ride_vehicle_docs').where({ id }).first('id', 'rider_id', 'status', 'kind');
    if (!d) throw notFound();
    notOwn(actor, Number(d.rider_id));
    if (status === 'REJECTED' && (note ?? '').trim().length < 3) throw bad('note', 'वजह लिखें (राइडर को दिखेगी)', 'Write a reason (the rider sees it)');
    await this.db('ride_vehicle_docs').where({ id }).update({ status, review_note: note?.trim().slice(0, 255) || null, reviewed_by: actor.id, reviewed_at: this.db.fn.now() });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: `ride_doc.${status.toLowerCase()}`, entityType: 'ride_vehicle_doc', entityId: id, before: { status: d.status }, after: { status }, reason: note, ip });
    if (status === 'REJECTED') await this.notify.send({ userId: Number(d.rider_id), type: 'ride_doc.rejected', title: 'गाड़ी का एक काग़ज़ दोबारा डालें', body: `${d.kind} — ${note!.trim().slice(0, 160)}`, linkUrl: '/delivery/vehicles', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
  }

  /** GET /files/ride-doc/:token — signature + expiry, bound to the viewer, then re-authorised (owner rider or reviewer). */
  async serve(token: string, viewer: AuthUser | undefined, ip: string): Promise<{ buf: Buffer; mime: string; name: string }> {
    const data = verifyToken<{ rdocId: number; uid: number; exp: number }>(token, this.env.APP_SECRET);
    if (!data || typeof data.rdocId !== 'number' || typeof data.exp !== 'number' || data.exp < Math.floor(Date.now() / 1000)) throw new AppError('FORBIDDEN');
    if (!viewer || viewer.id !== data.uid) throw new AppError('FORBIDDEN');
    const d = await this.db('ride_vehicle_docs').where({ id: data.rdocId }).first('id', 'rider_id', 'file_path', 'file_mime', 'kind');
    if (!d) throw notFound();
    const allowed = Number(d.rider_id) === viewer.id || isGlobalAdmin(viewer) || viewer.permissions.has('rides.verify');
    if (!allowed) throw new AppError('FORBIDDEN');
    const buf = await readFile(join(this.env.STORAGE_PATH, d.file_path));
    await this.audit.log({ actorId: viewer.id, actorRole: viewer.role, action: 'ride_doc.view', entityType: 'ride_vehicle_doc', entityId: d.id, ip });
    return { buf, mime: d.file_mime, name: `ride-${d.id}-${String(d.kind).toLowerCase()}.${d.file_mime === 'application/pdf' ? 'pdf' : 'jpg'}` };
  }

  // ── owner's legal record (C59, C162) ──
  async currentLegalCheck(): Promise<{ id: number } | null> {
    return ((await this.db('ride_legal_checks').where('valid_until', '>=', istDate()).orderBy('id', 'desc').first('id')) as { id: number } | undefined) ?? null;
  }

  async legalChecks(): Promise<RideLegalCheck[]> {
    const rows = (await this.db('ride_legal_checks as c').leftJoin('users as u', 'u.id', 'c.created_by').orderBy('c.id', 'desc').limit(50).select('c.*', 'u.name as by_name')) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id),
      checkedOn: dateOnly(r.checked_on),
      validUntil: dateOnly(r.valid_until),
      summary: String(r.summary),
      byName: (r.by_name as string | null) ?? null,
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  }

  async addLegalCheck(b: { checkedOn: string; validUntil: string; summary: string }, actor: AuthUser, ip: string): Promise<RideLegalCheck[]> {
    if (!isGlobalAdmin(actor)) throw new AppError('FORBIDDEN', {}, { hi: 'कानूनी जाँच का रिकॉर्ड सिर्फ़ मुख्य एडमिन डाल सकते हैं' });
    const today = istDate();
    if (b.checkedOn > today) throw bad('checkedOn', 'जाँच की तारीख़ आगे की नहीं हो सकती', 'The check date cannot be in the future');
    if (b.validUntil < today || b.validUntil < b.checkedOn) throw bad('validUntil', '"कब तक मान्य" आज या आगे की तारीख़ हो', '"Valid until" must be today or later');
    const [id] = await this.db('ride_legal_checks').insert({ checked_on: b.checkedOn, valid_until: b.validUntil, summary: b.summary.trim(), created_by: actor.id });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'ride_legal.add', entityType: 'ride_legal_check', entityId: Number(id), after: { checkedOn: b.checkedOn, validUntil: b.validUntil }, ip });
    return this.legalChecks();
  }

  // ── daily: papers about to run out (rider + reviewers), legal record about to run out (owner) ──
  async expiryAlerts(): Promise<number> {
    const warnDays = Math.min(90, Math.max(1, await this.settings.int('ride_doc_warn_days', 15)));
    const today = istDate();
    const warnBy = istDate(new Date(Date.now() + warnDays * 86_400_000));
    const rows = (await this.db('ride_vehicle_docs as d')
      .join('ride_vehicles as v', 'v.id', 'd.vehicle_id')
      .where('d.status', 'ACCEPTED')
      .whereNot('v.status', 'ARCHIVED')
      .whereNotNull('d.expires_on')
      .where('d.expires_on', '<=', warnBy)
      .where('d.expires_on', '>=', istDate(new Date(Date.now() - 86_400_000)))
      .select('d.id', 'd.rider_id', 'd.kind', 'd.expires_on', 'v.reg_no')) as { id: number; rider_id: number; kind: string; expires_on: unknown; reg_no: string }[];
    let n = 0;
    for (const r of rows) {
      const on = dateOnly(r.expires_on);
      const gone = on < today;
      await this.notify
        .send({
          userId: Number(r.rider_id),
          type: 'ride_doc.expiry',
          title: gone ? 'गाड़ी का काग़ज़ ख़त्म — सवारी बंद' : 'गाड़ी का काग़ज़ जल्द ख़त्म होगा',
          body: `${r.reg_no} · ${r.kind} · ${on} — नया काग़ज़ डालें`,
          linkUrl: '/delivery/vehicles',
          channels: ['IN_APP', 'PUSH'],
          dedupeKey: `ridedoc:${r.id}:${gone ? 'gone' : 'warn'}`,
        })
        .catch(() => undefined);
      n++;
    }
    if (rows.length) await this.notify.sendToPermission('rides.verify', { type: 'ride_doc.expiry', title: 'सवारी गाड़ियों के काग़ज़ ख़त्म हो रहे हैं', body: `${rows.length} काग़ज़ ${warnDays} दिन में`, linkUrl: '/admin/ride-vehicles', channels: ['IN_APP'], dedupeKey: `ridedoc:admin:${today}` }).catch(() => undefined);
    const legal = (await this.db('ride_legal_checks').orderBy('valid_until', 'desc').first('valid_until')) as { valid_until: unknown } | undefined;
    if (legal && (await this.settings.feature('rides')) && dateOnly(legal.valid_until) <= warnBy) {
      await this.notify.sendToPermission('settings.manage', { type: 'ride_legal.expiry', title: 'सवारी: कानूनी जाँच की मियाद', body: `रिकॉर्ड ${dateOnly(legal.valid_until)} तक — नया रिकॉर्ड डालें`, linkUrl: '/admin/ride-vehicles', channels: ['IN_APP'], dedupeKey: `ridelegal:${today}` }).catch(() => undefined);
      n++;
    }
    return n;
  }
}
