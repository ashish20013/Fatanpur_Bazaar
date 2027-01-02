import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { goodsPhoto, youtubeId, type CardExtras, type PhotoSubject, type ReviewSubject, type ReviewSummaryView, type ServicePhoto, type ServiceReview, type ServiceVideo } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { AppError, conflict, isDuplicateKey, notFound } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { sanitizeComment } from '../../domain/ratings';
import { AuditService } from '../audit/audit.service';
import { CatalogService } from '../catalog/catalog.service';
import { ImagesService } from '../catalog/images.service';
import { showOfferMedia } from '../catalog/offer-media';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';

type Row = Record<string, unknown>;
const DAYS = 30;
const PANEL: Record<PhotoSubject, string> = { WORK_AD: '/worker', CARE_SERVICE: '/seller/jaanch', SELLER: '/seller', DOCTOR: '/doctor-panel', LISTING: '/school/add', VEHICLE: '/delivery/vehicles', OFFER: '/seller?tab=items', MED_ITEM: '/seller/dawa' };
const REVIEW_PANEL: Record<ReviewSubject, string> = { WORKER: '/worker', RIDER: '/delivery/rides', DOCTOR: '/doctor-panel', SELLER: '/seller', LISTING: '/school/add' };

/** What a finished booking lets its customer review. */
interface Booking {
  subject: ReviewSubject;
  id: number;
  what: string | null;
  doneAt: Date | null;
  /** its owner, told about the review */
  owner: number | null;
  /** nobody can prove he goes to that school: the admin reads it first */
  hold: boolean;
}

const firstName = (n: unknown): string | null => String(n ?? '').trim().split(/\s+/)[0]?.slice(0, 40) || null;

/**
 * v2 P15c (C234, C235, owner 27 Dec) — one place for the photo and the reviews of everything that is not a product: a worker's
 * job, a rider and his vehicle, a doctor, a test centre or hospital and its services, a medical store, a school.
 */
@Injectable()
export class FeedbackService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly images: ImagesService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly catalog: CatalogService,
  ) {}

  // ───────────── for the lists ─────────────

  async photos(subject: PhotoSubject, ids: number[]): Promise<Map<number, NonNullable<CardExtras['photo']>>> {
    const rows = ids.length ? ((await this.db('service_photos').where({ subject, status: 'APPROVED' }).whereIn('subject_id', ids).orderBy('id').select('subject_id', 'url', 'url_sm')) as Row[]) : [];
    return new Map(rows.map((r) => [Number(r.subject_id), { url: String(r.url), sm: String(r.url_sm) }]));
  }
  async videos(subject: PhotoSubject, ids: number[]): Promise<Map<number, string>> {
    if (!ids.length || !(await this.settings.bool('service_video_enabled', true))) return new Map();
    const rows = (await this.db('service_videos').where({ subject, status: 'APPROVED' }).whereIn('subject_id', ids).orderBy('id').select('subject_id', 'youtube_id')) as Row[];
    return new Map(rows.map((r) => [Number(r.subject_id), String(r.youtube_id)]));
  }
  async ratings(subject: ReviewSubject, ids: number[]): Promise<Map<number, NonNullable<CardExtras['rating']>>> {
    const rows = ids.length ? ((await this.db('service_reviews').where({ subject, is_approved: 1 }).whereIn('subject_id', [...new Set(ids)]).groupBy('subject_id').select('subject_id').avg({ a: 'rating' }).count({ n: '*' })) as unknown as { subject_id: number; a: string; n: number }[]) : [];
    return new Map(rows.map((r) => [Number(r.subject_id), { avg: Number(r.a).toFixed(1), count: Number(r.n) }]));
  }
  /** Adds photo and rating to cards. `photoOf` / `ratingOf` say whose they are. */
  async dress<T extends object>(cards: T[], photo: [PhotoSubject, (c: T) => number] | null, rating: [ReviewSubject, (c: T) => number] | null): Promise<(T & CardExtras)[]> {
    const ids = photo ? cards.map(photo[1]) : [];
    const [p, v, r] = await Promise.all([photo ? this.photos(photo[0], ids) : null, photo ? this.videos(photo[0], ids) : null, rating ? this.ratings(rating[0], cards.map(rating[1])) : null]);
    return cards.map((c) => ({ ...c, photo: (photo && p?.get(photo[1](c))) ?? null, video: (photo && v?.get(photo[1](c))) ?? null, rating: (rating && r?.get(rating[1](c))) ?? null }));
  }

  // ───────────── reviews ─────────────

  private async on(): Promise<boolean> {
    return this.settings.bool('reviews_enabled', true);
  }

  /** The finished booking behind `ref`, only if it is his. `SL-<id>` = a school or coaching from the public list. */
  private async booking(u: AuthUser, ref: string): Promise<Booking | null> {
    const own = async (table: string, noCol: string, userCol: string, done: string[]): Promise<Row | null> => ((await this.db(table).where({ [noCol]: ref, [userCol]: u.id }).whereIn('status', done).first()) as Row | undefined) ?? null;
    const at = (v: unknown): Date | null => (v ? new Date(v as string) : null);
    const user = (r: Row | null, subject: ReviewSubject, col: string, what: unknown, doneAt: unknown): Booking | null => (r ? { subject, id: Number(r[col]), what: (what as string | null) ?? null, doneAt: at(doneAt), owner: Number(r[col]), hold: false } : null);
    const shop = async (r: Row | null, what: string | null, doneAt: unknown): Promise<Booking | null> => {
      if (!r) return null;
      const s = (await this.db('sellers').where({ id: r.seller_id }).first('user_id')) as Row | undefined;
      return { subject: 'SELLER', id: Number(r.seller_id), what, doneAt: at(doneAt), owner: s?.user_id ? Number(s.user_id) : null, hold: false };
    };
    switch (ref.slice(0, 3)) {
      case 'DL-': {
        const r = await own('deals', 'deal_number', 'customer_id', ['DONE']);
        return user(r, r?.kind === 'WORK' ? 'WORKER' : 'RIDER', 'provider_id', r?.work_title, r?.done_at);
      }
      case 'RD-': {
        const r = await own('rides', 'ride_number', 'customer_id', ['COMPLETED']);
        return user(r, 'RIDER', 'rider_id', null, r?.completed_at);
      }
      case 'DC-': {
        const r = await own('consultations', 'consult_number', 'patient_id', ['COMPLETED']);
        return user(r, 'DOCTOR', 'doctor_id', null, r?.completed_at); // never what the illness was
      }
      case 'CB-': {
        const r = await own('care_bookings', 'booking_no', 'customer_id', ['DONE', 'REPORTED']);
        return shop(r, null, r?.done_at);
      }
      case 'MD-': {
        const r = await own('med_orders', 'med_number', 'customer_id', ['DELIVERED']);
        return shop(r, null, r?.delivered_at);
      }
      case 'SL-': {
        const l = (await this.db('listings').where({ id: Number(ref.slice(3)), status: 'APPROVED' }).first('id', 'submitted_by')) as Row | undefined;
        return l && Number(l.submitted_by) !== u.id ? { subject: 'LISTING', id: Number(l.id), what: null, doneAt: null, owner: l.submitted_by ? Number(l.submitted_by) : null, hold: true } : null;
      }
      default:
        return null;
    }
  }
  /** One review of a school for each account; everything else has a number of its own. */
  private static key(u: AuthUser, ref: string): string {
    return ref.startsWith('SL-') ? `${ref}-${u.id}` : ref;
  }

  /** For the booking's page: may he say something, and what he said before. */
  async state(u: AuthUser, ref: string): Promise<{ can: boolean; mine: { rating: number; comment: string | null; waiting: boolean } | null }> {
    if (!(await this.on())) return { can: false, mine: null };
    const old = (await this.db('service_reviews').where({ ref: FeedbackService.key(u, ref), user_id: u.id }).first('rating', 'comment', 'is_approved', 'is_flagged')) as Row | undefined;
    if (old) return { can: false, mine: { rating: Number(old.rating), comment: (old.comment as string | null) ?? null, waiting: Number(old.is_approved) !== 1 && Number(old.is_flagged) === 1 } };
    const b = await this.booking(u, ref);
    return { can: Boolean(b && !FeedbackService.late(b)), mine: null };
  }
  private static late(b: Booking): boolean {
    return b.doneAt !== null && Date.now() - b.doneAt.getTime() > DAYS * 86_400_000;
  }

  async create(u: AuthUser, ref: string, rating: number, raw?: string): Promise<{ waiting: boolean }> {
    if (!(await this.on())) throw new AppError('BUSINESS_RULE', { reason: 'रिव्यू अभी बंद हैं', reasonEn: 'Reviews are switched off' });
    const b = await this.booking(u, ref);
    if (!b) throw notFound();
    if (b.owner === u.id) throw new AppError('BUSINESS_RULE', { reason: 'अपना रिव्यू खुद नहीं दे सकते', reasonEn: 'You cannot review yourself' });
    if (FeedbackService.late(b)) throw new AppError('BUSINESS_RULE', { reason: `काम पूरा होने के ${DAYS} दिन के अंदर ही रिव्यू दे सकते हैं`, reasonEn: `A review can be given within ${DAYS} days` });
    const { comment, flagged } = sanitizeComment(raw);
    // a link or a phone number waits for the admin (§2: nobody's number is public)
    const hold = b.hold || flagged || /(?:\d[\s-]*){10}/.test((comment ?? '').replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966)));
    try {
      await this.db('service_reviews').insert({ user_id: u.id, subject: b.subject, subject_id: b.id, ref: FeedbackService.key(u, ref), what: b.what, rating, comment, is_approved: hold ? 0 : 1, is_flagged: hold ? 1 : 0 });
    } catch (e) {
      if (isDuplicateKey(e)) throw conflict('आप इसका रिव्यू पहले दे चुके हैं', undefined, 'You have already reviewed this');
      throw e;
    }
    if (hold) await this.notify.sendToPermission('content.manage', { type: 'review.waiting', title: 'रिव्यू जाँचना है', body: (comment ?? '★'.repeat(rating)).slice(0, 100), linkUrl: '/admin/feedback', channels: ['IN_APP'], dedupeKey: `sreview:${FeedbackService.key(u, ref)}` }).catch(() => undefined);
    else if (b.owner) await this.tellOwner(b.subject, b.owner, rating, comment);
    return { waiting: hold };
  }
  private async tellOwner(subject: ReviewSubject, owner: number, rating: number, comment: string | null): Promise<void> {
    await this.notify.send({ userId: owner, type: 'review.new', title: `नया रिव्यू: ${'★'.repeat(rating)}`, body: (comment ?? 'ग्राहक ने आपको अंक दिए').slice(0, 120), linkUrl: REVIEW_PANEL[subject], channels: ['IN_APP'] }).catch(() => undefined);
  }

  /** Newest first; the reviewer's FIRST name only (a village is small). */
  async list(subject: ReviewSubject, id: number, page: number, perPage: number): Promise<ReviewSummaryView & { items: ServiceReview[] }> {
    const base = this.db('service_reviews as r').where({ 'r.subject': subject, 'r.subject_id': id, 'r.is_approved': 1 });
    const [bars, rows] = await Promise.all([
      base.clone().groupBy('r.rating').select('r.rating').count({ n: '*' }) as unknown as Promise<{ rating: number; n: number }[]>,
      base.clone().join('users as u', 'u.id', 'r.user_id').orderBy('r.id', 'desc').limit(perPage).offset((page - 1) * perPage).select('r.id', 'r.rating', 'r.comment', 'r.what', 'r.created_at', 'u.name') as unknown as Promise<Row[]>,
    ]);
    const stars = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
    let count = 0;
    let sum = 0;
    for (const b of bars) {
      stars[String(b.rating) as keyof typeof stars] = Number(b.n);
      count += Number(b.n);
      sum += Number(b.n) * Number(b.rating);
    }
    return {
      avg: count ? (sum / count).toFixed(1) : '0.0',
      count,
      stars,
      items: rows.map((r) => ({ id: Number(r.id), rating: Number(r.rating), comment: (r.comment as string | null) ?? null, what: (r.what as string | null) ?? null, name: firstName(r.name), createdAt: new Date(r.created_at as string).toISOString() })),
    };
  }

  // ───────────── photos ─────────────

  /** Is it his? An admin may put a photo on anything. */
  private async mayUpload(u: AuthUser, subject: PhotoSubject, id: number): Promise<{ admin: boolean }> {
    const admin = u.role === 'ADMIN' && (u.isGlobalAdmin || u.permissions.has('content.manage'));
    const q: Record<PhotoSubject, () => Knex.QueryBuilder> = {
      WORK_AD: () => this.db('work_ads').where({ id }).whereNull('archived_at').select('worker_id as owner'),
      CARE_SERVICE: () => this.db('care_services as x').join('sellers as s', 's.id', 'x.seller_id').where({ 'x.id': id, 'x.is_removed': 0 }).select('s.user_id as owner'),
      SELLER: () => this.db('sellers').where({ id }).whereNot('status', 'ARCHIVED').select('user_id as owner'),
      DOCTOR: () => this.db('doctor_profiles').where({ user_id: id }).select('user_id as owner'),
      LISTING: () => this.db('listings').where({ id }).whereNot('status', 'ARCHIVED').select('submitted_by as owner'),
      VEHICLE: () => this.db('ride_vehicles').where({ id }).whereNot('status', 'ARCHIVED').select('rider_id as owner'),
      OFFER: () => this.db('seller_offers as x').join('sellers as s', 's.id', 'x.seller_id').where('x.id', id).whereNot('x.status', 'REMOVED').whereNot('s.status', 'ARCHIVED').select('s.user_id as owner'),
      MED_ITEM: () => this.db('med_items as x').join('sellers as s', 's.id', 'x.seller_id').where('x.id', id).whereNot('x.status', 'REMOVED').whereNot('s.status', 'ARCHIVED').select('s.user_id as owner'),
    };
    const row = (await q[subject]().first()) as { owner: number | null } | undefined;
    if (!row || (!admin && Number(row.owner) !== u.id)) throw notFound();
    return { admin: admin && Number(row.owner) !== u.id };
  }

  async upload(u: AuthUser, subject: PhotoSubject, id: number, buf: Buffer, ip: string): Promise<ServicePhoto> {
    const { admin } = await this.mayUpload(u, subject, id);
    const img = await this.images.storeProductImage(buf, `${subject.toLowerCase().replace('_', '-')}-${id}`, 'services', goodsPhoto(subject));
    const [old] = await this.db.transaction(async (trx) => {
      // a waiting photo he sent before is replaced; the approved one stays up until the new one is accepted
      const gone = (await trx('service_photos').where({ subject, subject_id: id }).whereIn('status', admin ? ['PENDING', 'REJECTED', 'APPROVED'] : ['PENDING', 'REJECTED']).forUpdate().select('id', 'url')) as { id: number; url: string }[];
      if (gone.length) await trx('service_photos').whereIn('id', gone.map((g) => g.id)).delete();
      await trx('service_photos').insert({ subject, subject_id: id, url: img.url, url_sm: img.urlSm, status: admin ? 'APPROVED' : 'PENDING', uploaded_by: u.id, ...(admin ? { reviewed_by: u.id, reviewed_at: trx.fn.now() } : {}) });
      return [gone];
    });
    await this.changed(subject, id);
    for (const g of old ?? []) await this.images.removeByUrl(g.url);
    if (admin) await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'service_photo.set', entityType: subject.toLowerCase(), entityId: id, ip });
    else await this.notify.sendToPermission('content.manage', { type: 'photo.waiting', title: 'सेवा की फ़ोटो जाँचनी है', body: await this.nameOf(subject, id), linkUrl: '/admin/feedback', channels: ['IN_APP'], dedupeKey: `sphoto:${subject}:${id}:${img.url.slice(-20)}` }).catch(() => undefined);
    return { subject, subjectId: id, url: img.url, sm: img.urlSm, status: admin ? 'APPROVED' : 'PENDING', reason: null };
  }

  /** Every photo he has sent, the newest for each thing (waiting or refused ones too). */
  async mine(u: AuthUser): Promise<ServicePhoto[]> {
    const rows = (await this.db('service_photos').where({ uploaded_by: u.id }).orderBy('id').limit(1000)) as Row[];
    const last = new Map<string, ServicePhoto>();
    for (const r of rows) last.set(`${String(r.subject)}:${String(r.subject_id)}`, { subject: r.subject as PhotoSubject, subjectId: Number(r.subject_id), url: String(r.url), sm: String(r.url_sm), status: r.status as ServicePhoto['status'], reason: (r.reason as string | null) ?? null });
    return [...last.values()];
  }

  async remove(u: AuthUser, subject: PhotoSubject, id: number, ip: string): Promise<void> {
    await this.mayUpload(u, subject, id);
    const rows = (await this.db('service_photos').where({ subject, subject_id: id }).select('id', 'url')) as { id: number; url: string }[];
    await this.db('service_photos').whereIn('id', rows.map((r) => r.id)).delete();
    await this.changed(subject, id);
    for (const r of rows) await this.images.removeByUrl(r.url);
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'service_photo.remove', entityType: subject.toLowerCase(), entityId: id, ip });
  }

  /** A shop's photo and video also stand on the product's own page. */
  private async changed(subject: PhotoSubject, id: number): Promise<void> {
    if (subject !== 'OFFER') return;
    await showOfferMedia(this.db, id);
    this.catalog.invalidate();
  }

  // ───────────── videos (C312) ─────────────

  /** A YouTube link for one thing he has listed; null takes it away. A new one waits while the accepted one stays up. */
  async setVideo(u: AuthUser, subject: PhotoSubject, id: number, link: string | null, ip: string): Promise<ServiceVideo | null> {
    const { admin } = await this.mayUpload(u, subject, id);
    const yt = link ? youtubeId(link) : null;
    if (link && !yt) throw new AppError('BUSINESS_RULE', { reason: 'YouTube वीडियो का पूरा लिंक डालें (youtube.com या youtu.be)', reasonEn: 'Paste the full link of a YouTube video (youtube.com or youtu.be)' }, { field: 'link' });
    const status = admin ? 'APPROVED' : 'PENDING';
    const same = yt && ((await this.db('service_videos').where({ subject, subject_id: id, youtube_id: yt }).whereNot('status', 'REJECTED').orderBy('id', 'desc').first('status')) as { status: ServiceVideo['status'] } | undefined);
    if (same && (!admin || same.status === 'APPROVED')) return { subject, subjectId: id, youtubeId: yt, status: same.status, reason: null };
    await this.db.transaction(async (trx) => {
      await trx('service_videos').where({ subject, subject_id: id }).modify((q) => void (yt && !admin ? q.whereIn('status', ['PENDING', 'REJECTED']) : q)).delete();
      if (yt) await trx('service_videos').insert({ subject, subject_id: id, youtube_id: yt, status, uploaded_by: u.id, ...(admin ? { reviewed_by: u.id, reviewed_at: trx.fn.now() } : {}) });
      else if (subject === 'OFFER') await trx('seller_offers').where({ id }).update({ video_url: null });
    });
    await this.changed(subject, id);
    if (admin || !yt) await this.audit.log({ actorId: u.id, actorRole: u.role, action: yt ? 'service_video.set' : 'service_video.remove', entityType: subject.toLowerCase(), entityId: id, after: { youtubeId: yt }, ip });
    else await this.notify.sendToPermission('content.manage', { type: 'video.waiting', title: 'वीडियो जाँचना है', body: await this.nameOf(subject, id), linkUrl: '/admin/feedback?tab=VIDEOS', channels: ['IN_APP'], dedupeKey: `svideo:${subject}:${id}:${yt}` }).catch(() => undefined);
    return yt ? { subject, subjectId: id, youtubeId: yt, status, reason: null } : null;
  }

  async myVideos(u: AuthUser): Promise<ServiceVideo[]> {
    const rows = (await this.db('service_videos').where({ uploaded_by: u.id }).orderBy('id').limit(1000)) as Row[];
    const last = new Map<string, ServiceVideo>();
    for (const r of rows) last.set(`${String(r.subject)}:${String(r.subject_id)}`, { subject: r.subject as PhotoSubject, subjectId: Number(r.subject_id), youtubeId: String(r.youtube_id), status: r.status as ServiceVideo['status'], reason: (r.reason as string | null) ?? null });
    return [...last.values()];
  }

  async decideVideo(id: number, ok: boolean, reason: string | null, actor: AuthUser, ip: string): Promise<void> {
    const v = (await this.db('service_videos').where({ id }).first()) as Row | undefined;
    if (!v) throw notFound();
    if (!ok && !reason) throw new AppError('VALIDATION_FAILED', {}, { field: 'reason' });
    const subject = v.subject as PhotoSubject;
    await this.db.transaction(async (trx) => {
      if (ok) await trx('service_videos').where({ subject, subject_id: v.subject_id, status: 'APPROVED' }).whereNot({ id }).delete();
      await trx('service_videos').where({ id }).update({ status: ok ? 'APPROVED' : 'REJECTED', reason: ok ? null : reason, reviewed_by: actor.id, reviewed_at: trx.fn.now() });
      if (!ok && subject === 'OFFER' && v.status === 'APPROVED') await trx('seller_offers').where({ id: v.subject_id }).update({ video_url: null });
    });
    await this.changed(subject, Number(v.subject_id));
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: ok ? 'service_video.approve' : 'service_video.reject', entityType: subject.toLowerCase(), entityId: Number(v.subject_id), reason: reason ?? undefined, ip });
    await this.notify.send({ userId: Number(v.uploaded_by), type: 'video.review', title: ok ? 'आपका वीडियो दिखने लगा' : 'वीडियो बदलना होगा', body: `${await this.nameOf(subject, Number(v.subject_id))}${ok ? '' : `: ${reason}`}`, linkUrl: PANEL[subject], channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
  }

  private async nameOf(subject: PhotoSubject, id: number): Promise<string> {
    if (subject === 'OFFER') {
      const o = (await this.db('seller_offers as o').join('products as p', 'p.id', 'o.product_id').join('sellers as s', 's.id', 'o.seller_id').where('o.id', id).first('p.name', 'p.name_hi', 's.name as shop')) as { name: string; name_hi: string | null; shop: string } | undefined;
      return o ? `${o.name_hi ?? o.name} · ${o.shop}` : '';
    }
    const [table, key, col] = { WORK_AD: ['work_ads', 'id', 'title'], CARE_SERVICE: ['care_services', 'id', 'name'], SELLER: ['sellers', 'id', 'name'], DOCTOR: ['doctor_profiles', 'user_id', 'display_name'], LISTING: ['listings', 'id', 'name'], VEHICLE: ['ride_vehicles', 'id', 'model'], MED_ITEM: ['med_items', 'id', 'name'] }[subject] as [string, string, string];
    return String(((await this.db(table).where({ [key]: id }).first(col)) as Row | undefined)?.[col] ?? '');
  }

  // ───────────── admin ─────────────

  async queue(what: 'PHOTOS' | 'VIDEOS' | 'REVIEWS', waiting: boolean, page: number): Promise<{ items: unknown[]; total: number }> {
    if (what !== 'REVIEWS') {
      const q = this.db(`${what === 'PHOTOS' ? 'service_photos' : 'service_videos'} as p`).leftJoin('users as u', 'u.id', 'p.uploaded_by').where('p.status', waiting ? 'PENDING' : 'APPROVED');
      // what came with an offer that itself waits is decided together with the offer
      if (waiting) q.whereNot((w) => w.where('p.subject', 'OFFER').whereIn('p.subject_id', this.db('seller_offers').where({ status: 'PENDING' }).select('id')));
      const [{ n }] = (await q.clone().count({ n: '*' })) as { n: number }[];
      const rows = (await q.orderBy('p.id', waiting ? 'asc' : 'desc').limit(24).offset((page - 1) * 24).select('p.*', 'u.name as by_name')) as Row[];
      return { total: Number(n), items: await Promise.all(rows.map(async (r) => ({ id: Number(r.id), subject: r.subject, name: await this.nameOf(r.subject as PhotoSubject, Number(r.subject_id)), ...(what === 'PHOTOS' ? { url: r.url, sm: r.url_sm } : { youtubeId: r.youtube_id }), by: r.by_name ?? null, at: r.created_at }))) };
    }
    // products and services in one list: the admin decides on words, not on tables
    const own = this.db('service_reviews as r').join('users as u', 'u.id', 'r.user_id').where(waiting ? { 'r.is_flagged': 1 } : {}).select('r.id', this.db.raw("'SERVICE' AS source"), 'r.subject', 'r.subject_id', 'r.what', 'r.rating', 'r.comment', 'r.is_approved', 'r.is_flagged', 'r.created_at', 'u.name');
    const prod = this.db('reviews as r').join('users as u', 'u.id', 'r.user_id').leftJoin('products as p', 'p.id', 'r.product_id').where(waiting ? { 'r.is_flagged': 1 } : {}).select('r.id', this.db.raw("'PRODUCT' AS source"), 'r.target_type as subject', 'r.target_id as subject_id', this.db.raw('COALESCE(p.name_hi, p.name) AS what'), 'r.rating', 'r.comment', 'r.is_approved', 'r.is_flagged', 'r.created_at', 'u.name');
    const [a, b] = (await Promise.all([own.clone().clearSelect().count({ n: '*' }), prod.clone().clearSelect().count({ n: '*' })])) as unknown as { n: number }[][];
    const take = page * 24;
    const rows = ((await Promise.all([own.orderBy('r.id', 'desc').limit(take), prod.orderBy('r.id', 'desc').limit(take)])) as unknown as Row[][]).flat().sort((x, y) => new Date(y.created_at as string).getTime() - new Date(x.created_at as string).getTime()).slice(take - 24, take);
    const names = await Promise.all(rows.map((r) => (r.source === 'SERVICE' ? this.whoIs(r.subject as ReviewSubject, Number(r.subject_id)) : null)));
    return { total: Number(a![0]!.n) + Number(b![0]!.n), items: rows.map((r, i) => ({ id: Number(r.id), source: r.source, subject: r.subject, about: names[i] ?? null, what: r.what ?? null, rating: Number(r.rating), comment: r.comment ?? null, shown: Number(r.is_approved) === 1, waiting: Number(r.is_flagged) === 1, by: r.name ?? null, at: r.created_at })) };
  }
  private async whoIs(subject: ReviewSubject, id: number): Promise<string | null> {
    const [table, key, col] = { WORKER: ['users', 'id', 'name'], RIDER: ['users', 'id', 'name'], DOCTOR: ['doctor_profiles', 'user_id', 'display_name'], SELLER: ['sellers', 'id', 'name'], LISTING: ['listings', 'id', 'name'] }[subject] as [string, string, string];
    return (((await this.db(table).where({ [key]: id }).first(col)) as Row | undefined)?.[col] as string | null | undefined) ?? null;
  }

  async decidePhoto(id: number, ok: boolean, reason: string | null, actor: AuthUser, ip: string): Promise<void> {
    const p = (await this.db('service_photos').where({ id }).first()) as Row | undefined;
    if (!p) throw notFound();
    const subject = p.subject as PhotoSubject;
    if (ok) {
      const old = (await this.db('service_photos').where({ subject, subject_id: p.subject_id, status: 'APPROVED' }).whereNot({ id }).select('id', 'url')) as { id: number; url: string }[];
      await this.db.transaction(async (trx) => {
        if (old.length) await trx('service_photos').whereIn('id', old.map((o) => o.id)).delete();
        await trx('service_photos').where({ id }).update({ status: 'APPROVED', reason: null, reviewed_by: actor.id, reviewed_at: trx.fn.now() });
      });
      await this.changed(subject, Number(p.subject_id));
      for (const o of old) await this.images.removeByUrl(o.url);
    } else {
      if (!reason) throw new AppError('VALIDATION_FAILED', {}, { field: 'reason' });
      await this.db('service_photos').where({ id }).update({ status: 'REJECTED', reason, reviewed_by: actor.id, reviewed_at: this.db.fn.now() });
      await this.changed(subject, Number(p.subject_id)); // one that was already shown comes down
    }
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: ok ? 'service_photo.approve' : 'service_photo.reject', entityType: subject.toLowerCase(), entityId: Number(p.subject_id), reason: reason ?? undefined, ip });
    await this.notify
      .send({ userId: Number(p.uploaded_by), type: 'photo.review', title: ok ? 'आपकी फ़ोटो दिखने लगी' : 'फ़ोटो बदलनी होगी', body: `${await this.nameOf(subject, Number(p.subject_id))}${ok ? '' : `: ${reason}`}`, linkUrl: PANEL[subject], channels: ['IN_APP', 'PUSH'] })
      .catch(() => undefined);
  }

  async decideReview(id: number, show: boolean, actor: AuthUser, ip: string): Promise<void> {
    const r = (await this.db('service_reviews').where({ id }).first()) as Row | undefined;
    if (!r) throw notFound();
    await this.db('service_reviews').where({ id }).update({ is_approved: show ? 1 : 0, is_flagged: 0 });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: show ? 'service_review.show' : 'service_review.hide', entityType: 'service_review', entityId: id, ip });
  }
}
