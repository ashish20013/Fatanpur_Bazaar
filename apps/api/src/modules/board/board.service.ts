import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  BOARD_FEATURE, BOARD_KINDS, BOARD_PATH, addDays, boardGoesOn, boardWords, canBeReported, jobStage, needsPoster, officialLink,
  type BoardKind, type BoardPart, type BoardPost, type BoardPoster, type BoardPosterRow, type BoardRights, type BoardStatus, type BoardTopic, type JobStage,
} from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { AppError, conflict, forbidden, notFound } from '../../common/errors';
import { localPhone } from '../../common/utils/phone';
import { dateOnly, istDate } from '../../common/utils/time';
import { slugify } from '../../common/utils/translit';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
import { notOwn } from '../../common/held-role';
import { AuditService } from '../audit/audit.service';
import { ImagesService } from '../catalog/images.service';
import { CronService } from '../jobs/cron.service';
import { NotificationService } from '../notifications/notification.service';
import { BOARD_PAPERS } from '../partners/kyc-documents.service';
import { SettingsService } from '../settings/settings.service';
import type { BoardInput } from './board.schemas';

type Row = Record<string, unknown>;
export interface BoardFilter {
  part?: string;
  topic?: string;
  villageId?: number;
  stage?: JobStage;
  q?: string;
}

/** A phone number written any way people write one, in either set of digits. */
const PHONE = /(?:\+?9[\s.-]*1[\s.-]*)?[6-9](?:[\s.,-]*\d){9}/;
const LINK = /https?:|www\.|\b[a-z0-9-]{2,}\.(?:com|in|net|org|co|xyz|info|site|online|shop|me|link|ly|app)\b|t\.me|wa\.me/i;
const latin = (s: string): string => s.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
const FIX_MINUTES = 15;
const firstName = (n: unknown): string | null => String(n ?? '').trim().split(/\s+/)[0]?.slice(0, 40) || null;
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const day = (v: unknown): string | null => (v ? dateOnly(v) : null);
const iso = (v: unknown): string => new Date(v as string).toISOString();

/**
 * C273 (owner 30 Dec) — the notice board. Who may write what:
 *   fertiliser news and land: anybody signed in, seen at once; three people saying "wrong" hide it until the admin has looked;
 *   schemes and jobs: an admin (board.manage) or somebody he has approved (a CSC centre, a teacher), seen at once;
 *   lawyers: the lawyer himself, seen only after the admin has checked his Bar Council number — after every change again.
 * A post really goes on its last day (row, photo, votes), so the table stays small. No phone number and no outside link in any text.
 */
@Injectable()
export class BoardService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly images: ImagesService,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'board:expire', schedule: { everyMinutes: 60 }, run: async () => `${await this.expire()} removed` });
  }

  // ───────────── who may ─────────────

  async gate(kind: BoardKind): Promise<void> {
    if (!(await this.settings.feature(BOARD_FEATURE[kind]))) throw notFound();
  }
  manages(u: AuthUser | undefined): boolean {
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPERVISOR') && (isGlobalAdmin(u) || u.permissions.has('board.manage')));
  }

  async rights(u: AuthUser): Promise<BoardRights> {
    const on = await Promise.all(BOARD_KINDS.map((k) => this.settings.feature(BOARD_FEATURE[k])));
    const open = BOARD_KINDS.filter((_, i) => on[i]);
    const p = (await this.db('board_posters').where({ user_id: u.id }).first()) as Row | undefined;
    const may = this.manages(u) || p?.status === 'APPROVED';
    return { open, canPost: open.filter((k) => !needsPoster(k) || may), poster: p ? this.poster(p) : null };
  }

  // ───────────── reading ─────────────

  private base(): Knex.QueryBuilder {
    return this.db('board_posts as b').join('users as u', 'u.id', 'b.created_by').leftJoin('villages as v', 'v.id', 'b.village_id').leftJoin('board_posters as p', 'p.user_id', 'b.created_by').select('b.*', 'v.name_hi as village_hi', 'v.name as village_en', 'u.name as by_name', 'u.role as by_role', 'p.name as poster_name', 'p.status as poster_status');
  }
  /** What the public sees: checked or not in need of it, not past its day, and its writer's account not blocked. */
  private live(q: Knex.QueryBuilder): Knex.QueryBuilder {
    return q.where({ 'b.status': 'LIVE', 'u.status': 'ACTIVE' }).where((w) => w.whereNull('b.expires_on').orWhere('b.expires_on', '>', istDate()));
  }

  async list(kind: BoardKind, f: BoardFilter, page: number, perPage: number, u?: AuthUser): Promise<{ items: BoardPost[]; total: number }> {
    await this.gate(kind);
    const today = istDate();
    const q = this.live(this.base()).where('b.kind', kind);
    if (f.part) q.where('b.part', f.part);
    if (f.topic) q.where('b.topic', f.topic);
    if (f.villageId) q.where('b.village_id', f.villageId);
    if (f.stage === 'OPEN') q.where('b.last_date', '>=', today).where((w) => w.whereNull('b.result_date').orWhere('b.result_date', '>', today));
    if (f.stage === 'EXAM') q.where('b.last_date', '<', today).where((w) => w.whereNull('b.result_date').orWhere('b.result_date', '>', today));
    if (f.stage === 'RESULT') q.where('b.result_date', '<=', today);
    if (f.q) {
      const like = `%${f.q.replace(/[%_\\]/g, '')}%`;
      const cols = kind === 'LAWYER' ? ['b.title', 'b.court', 'b.district', 'b.tehsil', 'b.practice'] : ['b.title', 'b.org', 'b.village_text', 'v.name', 'v.name_hi'];
      q.where((w) => cols.forEach((c) => void w.orWhere(c, 'like', like)));
    }
    const total = Number(((await q.clone().clearSelect().count({ n: '*' })) as { n: number }[])[0]!.n);
    if (kind === 'LAWYER') q.orderBy('b.title').orderBy('b.id');
    else if (kind === 'JOB') q.orderByRaw('(b.last_date < ?) ASC, b.id DESC', [today]);
    else q.orderBy('b.id', 'desc');
    const rows = (await q.limit(perPage).offset((page - 1) * perPage)) as Row[];
    return { total, items: await this.views(rows, u) };
  }

  async one(id: number, u?: AuthUser): Promise<BoardPost> {
    const r = (await this.base().where('b.id', id).first()) as Row | undefined;
    if (!r) throw notFound();
    await this.gate(r.kind as BoardKind);
    const his = u && (Number(r.created_by) === u.id || this.manages(u));
    if (!his && !(await this.live(this.base()).where('b.id', id).first('b.id'))) throw notFound();
    return (await this.views([r], u, Boolean(his)))[0]!;
  }

  async mine(u: AuthUser): Promise<BoardPost[]> {
    return this.views((await this.base().where('b.created_by', u.id).orderBy('b.id', 'desc').limit(100)) as Row[], u, true);
  }

  private async views(rows: Row[], u?: AuthUser, own = false): Promise<BoardPost[]> {
    const ids = rows.filter((r) => r.kind === 'KHAD').map((r) => Number(r.id));
    const votes = ids.length ? ((await this.db('board_votes').whereIn('post_id', ids).select('post_id', 'user_id', 'still_there', 'voted_at')) as Row[]) : [];
    const today = istDate();
    return rows.map((r) => {
      const mineVotes = votes.filter((x) => Number(x.post_id) === Number(r.id));
      const my = u && mineVotes.find((x) => Number(x.user_id) === u.id);
      const last = mineVotes.map((x) => new Date(x.voted_at as string).getTime()).sort((a, b) => b - a)[0];
      const kind = r.kind as BoardKind;
      const [lastDate, resultDate] = [day(r.last_date), day(r.result_date)];
      return {
        id: Number(r.id), kind, slug: String(r.slug), part: r.part as BoardPart | null, topic: r.topic as BoardTopic | null, title: String(r.title), body: str(r.body),
        villageId: r.village_id === null ? null : Number(r.village_id), villageText: str(r.village_text) ?? str(r.village_en), villageHi: str(r.village_hi),
        photo: r.photo_url ? { url: String(r.photo_url), sm: String(r.photo_url_sm) } : null,
        createdAt: iso(r.created_at), updatedAt: iso(r.updated_at), expiresAt: day(r.expires_on),
        mine: Boolean(u && Number(r.created_by) === u.id),
        by: kind === 'LAWYER' ? null : r.poster_status === 'APPROVED' && needsPoster(kind) ? String(r.poster_name) : r.by_role === 'ADMIN' || r.by_role === 'SUPERVISOR' ? 'फ़तनपुर बाज़ार' : firstName(r.by_name),
        org: str(r.org), eligibility: str(r.eligibility), papers: str(r.papers), linkUrl: str(r.link_url), lastDate, examDate: day(r.exam_date), admitDate: day(r.admit_date), admitUrl: str(r.admit_url), resultDate, resultUrl: str(r.result_url),
        stage: kind === 'JOB' ? jobStage({ lastDate, resultDate }, today) : null,
        land: kind === 'LAND' ? { lat: Number(r.lat), lng: Number(r.lng), accuracyM: Number(r.accuracy_m), area: Number(r.area), unit: r.area_unit as 'BIGHA', price: r.price === null ? null : Number(r.price) } : null,
        lawyer: kind === 'LAWYER' ? { enrolNo: String(r.enrol_no), council: String(r.bar_council), court: String(r.court), district: String(r.district), tehsil: String(r.tehsil), qualification: String(r.qualification), practice: String(r.practice) } : null,
        votes: kind === 'KHAD' ? { yes: mineVotes.filter((x) => Number(x.still_there) === 1).length, no: mineVotes.filter((x) => Number(x.still_there) === 0).length, lastAt: last ? new Date(last).toISOString() : null, mine: my ? Number(my.still_there) === 1 : null } : null,
        ...(own ? { own: { status: r.status as BoardStatus, reason: str(r.reason), reports: Number(r.reports) } } : {}),
      };
    });
  }

  // ───────────── writing ─────────────

  private async clean(input: BoardInput): Promise<void> {
    for (const [field, v] of Object.entries(input)) {
      if (typeof v !== 'string' || field.endsWith('Date') || field === 'enrolNo') continue;
      if (field.endsWith('Url')) {
        if (v && !officialLink(v, await this.settings.str('board_link_hosts', 'gov.in,nic.in'))) {
          throw new AppError('BUSINESS_RULE', { reason: 'यह लिंक नहीं चलेगा। सरकारी वेबसाइट का https:// वाला लिंक डालें, जैसे https://ssc.gov.in', reasonEn: 'This link is not accepted. Use the https:// link of an official website, like https://ssc.gov.in' }, { field });
        }
      } else if (PHONE.test(latin(v))) {
        throw new AppError('BUSINESS_RULE', { reason: 'फ़ोन नंबर न लिखें, यहाँ किसी का नंबर नहीं दिखता', reasonEn: 'No phone numbers: nobody’s number is shown here' }, { field });
      } else if (LINK.test(v)) {
        throw new AppError('BUSINESS_RULE', { reason: 'यहाँ वेबसाइट का लिंक न लिखें', reasonEn: 'No website links here' }, { field });
      }
    }
  }

  private async columns(kind: BoardKind, b: BoardInput, createdOn: string): Promise<Row> {
    if (kind === 'JOB' && b.part === 'GOVT' && !b.linkUrl) throw new AppError('BUSINESS_RULE', { reason: 'सरकारी भर्ती में सरकारी वेबसाइट का लिंक ज़रूरी है', reasonEn: 'A government vacancy needs the official link' }, { field: 'linkUrl' });
    if (kind === 'JOB') {
      const order = [['examDate', b.examDate], ['admitDate', b.admitDate], ['resultDate', b.resultDate]] as const;
      for (const [field, d] of order) if (d && d < b.lastDate!) throw new AppError('BUSINESS_RULE', { reason: 'यह तारीख़ आवेदन की आख़िरी तारीख़ से पहले की है', reasonEn: 'This day is before the last date to apply' }, { field });
    }
    let villageId: number | null = null;
    if (b.villageId) {
      if (!(await this.db('villages').where({ id: b.villageId, is_active: 1 }).first('id'))) throw new AppError('BUSINESS_RULE', { reason: 'गाँव नहीं मिला', reasonEn: 'Village not found' }, { field: 'villageId' });
      villageId = b.villageId;
    }
    if ((kind === 'KHAD' || kind === 'LAND') && !villageId && !b.villageText) throw new AppError('BUSINESS_RULE', { reason: 'गाँव चुनें या जगह का नाम लिखें', reasonEn: 'Choose the village or write the name of the place' }, { field: 'villageText' });
    const [lastDate, examDate, resultDate] = [b.lastDate ?? null, b.examDate ?? null, b.resultDate ?? null];
    return {
      part: b.part ?? null, topic: b.topic ?? null, title: b.title, slug: (slugify(b.title) || BOARD_PATH[kind]).slice(0, 100).replace(/-+$/, ''), body: b.body || null, village_id: villageId, village_text: b.villageText || null,
      org: b.org || null, eligibility: b.eligibility || null, papers: b.papers || null, link_url: b.linkUrl || null, last_date: lastDate, exam_date: examDate, admit_date: b.admitDate ?? null, admit_url: b.admitUrl || null, result_date: resultDate, result_url: b.resultUrl || null,
      area: b.area ?? null, area_unit: b.unit ?? null, price: b.price ?? null,
      enrol_no: b.enrolNo ?? null, bar_council: b.council ?? null, court: b.court ?? null, district: b.district ?? null, tehsil: b.tehsil ?? null, qualification: b.qualification ?? null, practice: b.practice ?? null,
      expires_on: await this.goesOn({ kind, part: b.part ?? null, lastDate, examDate, resultDate }, createdOn),
    };
  }

  private async goesOn(p: Parameters<typeof boardGoesOn>[0], createdOn: string): Promise<string | null> {
    const [khad, result, land] = await Promise.all([this.settings.int('board_khad_days', 30), this.settings.int('board_result_days', 30), this.settings.int('board_land_days', 0)]);
    return boardGoesOn(p, createdOn, { khad, result, land });
  }

  private async sameLawyer(enrolNo: string, notId: number): Promise<void> {
    const flat = enrolNo.replace(/[^A-Z0-9]/g, '');
    const other = await this.db('board_posts').where({ kind: 'LAWYER' }).whereNot({ id: notId }).whereNot({ status: 'REJECTED' }).whereRaw("REPLACE(REPLACE(REPLACE(REPLACE(enrol_no, '/', ''), '-', ''), '.', ''), ' ', '') = ?", [flat]).first('id');
    if (other) throw conflict('यह बार काउंसिल नंबर पहले से सूची में है। गड़बड़ लगे तो कस्टमर केयर को बताएँ।', undefined, 'This Bar Council number is already listed. If that is wrong, tell customer care.');
  }

  /** The point of the land is the reading his phone sent us minutes ago, looked up here: the request itself carries no place. */
  private async standingPlace(userId: number, fixId: number): Promise<Row> {
    const f = (await this.db('location_fixes').where({ id: fixId, user_id: userId }).first('id', 'lat', 'lng', 'accuracy_m', this.db.raw('TIMESTAMPDIFF(MINUTE, created_at, NOW()) AS age'))) as { id: number; lat: string; lng: string; accuracy_m: number; age: number } | undefined;
    if (!f || Number(f.age) > FIX_MINUTES) throw new AppError('BUSINESS_RULE', { reason: 'ज़मीन पर खड़े होकर लोकेशन दोबारा लें', reasonEn: 'Stand on the land and take the location again' }, { field: 'deviceFixId' });
    const max = await this.settings.int('board_land_accuracy_m', 100);
    if (Number(f.accuracy_m) > max) throw new AppError('BUSINESS_RULE', { reason: `लोकेशन ${f.accuracy_m} मीटर तक ही सही है, ${max} मीटर चाहिए। खुले में खड़े होकर दोबारा लें`, reasonEn: `The location is only right to ${f.accuracy_m} m; ${max} m is needed. Stand in the open and take it again` }, { field: 'deviceFixId' });
    return { lat: f.lat, lng: f.lng, accuracy_m: f.accuracy_m, device_fix_id: f.id };
  }

  async create(kind: BoardKind, input: BoardInput, u: AuthUser, ip: string): Promise<BoardPost> {
    await this.gate(kind);
    const admin = this.manages(u);
    if (needsPoster(kind) && !(await this.rights(u)).canPost.includes(kind)) throw forbidden();
    await this.clean(input);
    const cols = await this.columns(kind, input, istDate());
    const place = kind === 'LAND' ? await this.standingPlace(u.id, input.deviceFixId!) : {};
    if (kind === 'LAWYER') await this.sameLawyer(input.enrolNo!, 0);
    const status: BoardStatus = kind === 'LAWYER' ? 'PENDING' : 'LIVE';
    const perDay = await this.settings.int('board_posts_per_day', 3);
    const id = await this.db.transaction(async (trx) => {
      await trx('users').where({ id: u.id }).forUpdate().first('id'); // two taps are one post
      if (kind === 'LAWYER' && (await trx('board_posts').where({ created_by: u.id, kind }).first('id'))) throw conflict('आपका नाम पहले से भेजा हुआ है, उसी को बदलें', undefined, 'You are already listed; edit that entry');
      if ((kind === 'KHAD' || kind === 'LAND') && !admin) {
        // counted in the audit log, so removing a post does not give a new turn
        const [{ n }] = (await trx('audit_logs').where({ actor_id: u.id }).whereIn('action', ['board.create_khad', 'board.create_land']).where('created_at', '>=', trx.raw('CURDATE()')).count({ n: '*' })) as { n: number }[];
        if (Number(n) >= perDay) throw conflict(`एक दिन में ${perDay} पोस्ट ही डाल सकते हैं, कल डालें`, undefined, `Only ${perDay} posts a day; try tomorrow`);
      }
      const [newId] = await trx('board_posts').insert({ kind, ...cols, ...place, status, created_by: u.id });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: `board.create_${kind.toLowerCase()}`, entityType: 'board_post', entityId: Number(newId), after: { kind, title: input.title }, ip }, trx);
      return Number(newId);
    });
    if (status === 'PENDING') await this.tellAdmins(kind, id, input.title, 'नया वकील जाँचना है');
    return this.one(id, u);
  }

  private async own(id: number, u: AuthUser): Promise<Row> {
    const r = (await this.db('board_posts').where({ id }).first()) as Row | undefined;
    if (!r || (Number(r.created_by) !== u.id && !this.manages(u))) throw notFound();
    await this.gate(r.kind as BoardKind);
    return r;
  }

  async edit(id: number, input: BoardInput, u: AuthUser, ip: string): Promise<BoardPost> {
    const r = await this.own(id, u);
    const kind = r.kind as BoardKind;
    if (needsPoster(kind) && !(await this.rights(u)).canPost.includes(kind)) throw forbidden(); // his right was taken back
    await this.clean(input);
    if (kind === 'LAWYER') await this.sameLawyer(input.enrolNo!, id);
    const cols = await this.columns(kind, input, istDate(new Date(r.created_at as string)));
    const again = kind === 'LAWYER' && !this.manages(u); // the admin approved the old words, not these
    await this.db('board_posts').where({ id }).update({ ...cols, ...(again ? { status: 'PENDING', reason: null } : {}) });
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'board.edit', entityType: 'board_post', entityId: id, before: { title: r.title, last_date: day(r.last_date), result_date: day(r.result_date), price: r.price }, after: { title: input.title, lastDate: input.lastDate, resultDate: input.resultDate, price: input.price }, ip });
    if (again && r.status !== 'PENDING') await this.tellAdmins(kind, id, input.title, 'वकील ने जानकारी बदली है');
    return this.one(id, u);
  }

  async remove(id: number, u: AuthUser, ip: string): Promise<void> {
    const r = await this.own(id, u);
    await this.drop([r]);
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'board.remove', entityType: 'board_post', entityId: id, before: { kind: r.kind, title: r.title, by: Number(r.created_by) }, ip });
  }

  /** Row, votes and reports in one go, then the files. */
  private async drop(rows: Row[]): Promise<void> {
    if (!rows.length) return;
    await this.db('board_posts').whereIn('id', rows.map((r) => Number(r.id))).delete();
    for (const r of rows) if (r.photo_url) await this.images.removeByUrl(String(r.photo_url));
  }

  async setPhoto(id: number, buf: Buffer, u: AuthUser): Promise<BoardPost> {
    const r = await this.own(id, u);
    if (needsPoster(r.kind as BoardKind)) throw notFound();
    const img = await this.images.storeProductImage(buf, `${BOARD_PATH[r.kind as BoardKind]}-${id}`, 'board');
    await this.changePhoto(r, { photo_url: img.url, photo_url_sm: img.urlSm }, u);
    return this.one(id, u);
  }
  async removePhoto(id: number, u: AuthUser): Promise<BoardPost> {
    const r = await this.own(id, u);
    await this.changePhoto(r, { photo_url: null, photo_url_sm: null }, u);
    return this.one(id, u);
  }
  private async changePhoto(r: Row, to: Row, u: AuthUser): Promise<void> {
    const again = r.kind === 'LAWYER' && to.photo_url !== null && !this.manages(u);
    await this.db('board_posts').where({ id: r.id }).update({ ...to, ...(again ? { status: 'PENDING', reason: null } : {}) });
    if (r.photo_url) await this.images.removeByUrl(String(r.photo_url));
    if (again && r.status !== 'PENDING') await this.tellAdmins('LAWYER', Number(r.id), String(r.title), 'वकील ने फ़ोटो बदली है');
  }

  // ───────────── what others say ─────────────

  private async livePost(id: number): Promise<Row> {
    const r = (await this.live(this.base()).where('b.id', id).first()) as Row | undefined;
    if (!r) throw notFound();
    await this.gate(r.kind as BoardKind);
    return r;
  }

  async vote(id: number, stillThere: boolean, u: AuthUser): Promise<BoardPost> {
    const r = await this.livePost(id);
    if (r.kind !== 'KHAD') throw notFound();
    await this.db('board_votes').insert({ post_id: id, user_id: u.id, still_there: stillThere ? 1 : 0, voted_at: this.db.fn.now() }).onConflict(['post_id', 'user_id']).merge(['still_there', 'voted_at']);
    return this.one(id, u);
  }

  /** One word per person. Enough of them hide the post until the admin has looked; his "it is fine" starts the count afresh. */
  async report(id: number, u: AuthUser): Promise<{ ok: true; hidden: boolean }> {
    const r = await this.livePost(id);
    if (!canBeReported(r.kind as BoardKind)) throw notFound();
    if (Number(r.created_by) === u.id) throw conflict('यह आपकी अपनी पोस्ट है, इसे बदल या हटा सकते हैं', undefined, 'This is your own post; edit or remove it');
    const limit = await this.settings.int('board_report_limit', 3);
    const hidden = await this.db.transaction(async (trx) => {
      const cur = (await trx('board_posts').where({ id }).forUpdate().first('reports', 'status')) as { reports: number; status: string } | undefined;
      if (!cur) throw notFound();
      const fresh = await trx.raw('INSERT IGNORE INTO board_reports (post_id, user_id) VALUES (?, ?)', [id, u.id]);
      if (!Number((fresh as [{ affectedRows: number }])[0].affectedRows)) return false;
      const n = Number(cur.reports) + 1;
      const hide = n >= limit && cur.status === 'LIVE';
      await trx('board_posts').where({ id }).update({ reports: n, ...(hide ? { status: 'PENDING', reason: 'REPORTED' } : {}) });
      return hide;
    });
    if (hidden) await this.tellAdmins(r.kind as BoardKind, id, String(r.title), `${limit} लोगों ने कहा ग़लत है`);
    return { ok: true, hidden };
  }

  private async tellAdmins(kind: BoardKind, id: number, title: string, what: string): Promise<void> {
    await this.notify
      .sendToPermission('board.manage', { type: 'board.waiting', title: `${boardWords.hi.name[kind]}: ${what}`, body: title.slice(0, 120), linkUrl: '/admin/board', channels: ['IN_APP', 'PUSH'], dedupeKey: `board:${id}:${Date.now()}` })
      .catch(() => undefined);
  }

  // ───────────── admin ─────────────

  async adminList(f: { status: BoardStatus; kind?: BoardKind }, page: number, perPage: number, u: AuthUser): Promise<{ items: (BoardPost & { userId: number; phone: string })[]; total: number }> {
    const q = this.base().where('b.status', f.status);
    if (f.kind) q.where('b.kind', f.kind);
    const total = Number(((await q.clone().clearSelect().count({ n: '*' })) as { n: number }[])[0]!.n);
    const rows = (await q.select('u.phone').orderBy('b.id', f.status === 'PENDING' ? 'asc' : 'desc').limit(perPage).offset((page - 1) * perPage)) as Row[];
    const items = await this.views(rows, u, true);
    return { total, items: items.map((x, i) => ({ ...x, userId: Number(rows[i]!.created_by), phone: localPhone(String(rows[i]!.phone)) })) };
  }

  async decide(id: number, ok: boolean, reason: string | undefined, actor: AuthUser, ip: string): Promise<void> {
    const r = (await this.db('board_posts').where({ id }).first()) as Row | undefined;
    if (!r) throw notFound();
    if (!ok && !reason) throw new AppError('BUSINESS_RULE', { reason: 'वजह लिखें', reasonEn: 'Write the reason' }, { field: 'reason' });
    if (ok && r.kind === 'LAWYER') await this.papers(Number(r.created_by), 'board_lawyer_docs_required', 'BAR_ID');
    const last = ok
      ? await this.goesOn({ kind: r.kind as BoardKind, part: str(r.part), lastDate: day(r.last_date), examDate: day(r.exam_date), resultDate: day(r.result_date) }, istDate(new Date(r.created_at as string)))
      : addDays(istDate(), 30); // he may still read why, and put it right
    await this.db('board_posts').where({ id }).update({ status: ok ? 'LIVE' : 'REJECTED', reason: ok ? null : reason, reports: 0, reviewed_by: actor.id, reviewed_at: this.db.fn.now(), expires_on: last });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: ok ? 'board.approve' : 'board.reject', entityType: 'board_post', entityId: id, before: { status: r.status, reports: r.reports }, reason, ip });
    await this.notify
      .send({ userId: Number(r.created_by), type: 'board.decided', title: ok ? 'आपकी पोस्ट दिखने लगी' : 'आपकी पोस्ट मंज़ूर नहीं हुई', body: ok ? String(r.title) : `${String(r.title)}: ${reason}`, linkUrl: '/mera/posts', channels: ['IN_APP', 'PUSH'], dedupeKey: `board:${id}:${ok}:${Date.now()}` })
      .catch(() => undefined);
  }

  private async papers(userId: number, setting: string, dflt: string): Promise<void> {
    const need = (await this.settings.str(setting, dflt)).split(',').map((x) => x.trim().toUpperCase()).filter((x) => (BOARD_PAPERS as readonly string[]).includes(x));
    const have = need.length ? ((await this.db('kyc_documents').where({ user_id: userId, status: 'ACCEPTED' }).whereIn('kind', need).pluck('kind')) as string[]) : [];
    const missing = need.filter((k) => !have.includes(k));
    if (missing.length) throw new AppError('BUSINESS_RULE', { reason: `पहले ये काग़ज़ जाँचकर मंज़ूर करें: ${missing.join(', ')}`, reasonEn: `Check and accept these papers first: ${missing.join(', ')}` });
  }

  // ───────────── CSC centres and other approved people ─────────────

  private poster(p: Row): BoardPoster {
    return { id: Number(p.id), kind: p.kind as BoardPoster['kind'], name: String(p.name), centreNo: str(p.centre_no), villageText: String(p.village_text), about: str(p.about), status: p.status as BoardPoster['status'], reason: str(p.reason), createdAt: iso(p.created_at) };
  }

  async register(b: { kind: 'CSC' | 'OTHER'; name: string; centreNo?: string | null; villageText: string; about?: string | null }, u: AuthUser, ip: string): Promise<BoardPoster> {
    if (!(await this.settings.feature('schemes')) && !(await this.settings.feature('jobs'))) throw notFound();
    await this.clean({ title: b.name, body: b.about, villageText: b.villageText });
    const row = { kind: b.kind, name: b.name, centre_no: b.kind === 'CSC' ? b.centreNo : null, village_text: b.villageText, about: b.about || null };
    await this.db.transaction(async (trx) => {
      await trx('users').where({ id: u.id }).forUpdate().first('id');
      const old = (await trx('board_posters').where({ user_id: u.id }).first('id', 'status')) as { id: number; status: string } | undefined;
      if (old?.status === 'APPROVED') throw conflict('आप पहले से मंज़ूर हैं', undefined, 'You are already approved');
      if (old?.status === 'STOPPED') throw conflict('आपका पोस्ट करना रोका गया है, कस्टमर केयर से बात करें', undefined, 'You have been stopped from posting; talk to customer care');
      if (old) await trx('board_posters').where({ id: old.id }).update({ ...row, status: 'PENDING', reason: null });
      else await trx('board_posters').insert({ user_id: u.id, ...row });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'board.poster_apply', entityType: 'user', entityId: u.id, after: { kind: b.kind, name: b.name }, ip }, trx);
    });
    await this.notify
      .sendToPermission('board.manage', { type: 'board.waiting', title: b.kind === 'CSC' ? 'नया CSC केंद्र' : 'योजना/नौकरी डालने का नया आवेदन', body: `${b.name}, ${b.villageText}`, linkUrl: '/admin/board', channels: ['IN_APP', 'PUSH'], dedupeKey: `poster:${u.id}:${Date.now()}` })
      .catch(() => undefined);
    return this.poster((await this.db('board_posters').where({ user_id: u.id }).first()) as Row);
  }

  async posters(status: string, page: number, perPage: number): Promise<{ items: BoardPosterRow[]; total: number }> {
    const q = this.db('board_posters as p').join('users as u', 'u.id', 'p.user_id').where('p.status', status);
    const total = Number(((await q.clone().count({ n: '*' })) as { n: number }[])[0]!.n);
    const rows = (await q.select('p.*', 'u.phone').select(this.db('board_posts').whereRaw('created_by = p.user_id').count('*').as('posts')).orderBy('p.id', status === 'PENDING' ? 'asc' : 'desc').limit(perPage).offset((page - 1) * perPage)) as Row[];
    return { total, items: rows.map((r) => ({ ...this.poster(r), userId: Number(r.user_id), phone: localPhone(String(r.phone)), posts: Number(r.posts) })) };
  }

  async decidePoster(id: number, action: 'approve' | 'reject' | 'stop', reason: string | undefined, actor: AuthUser, ip: string): Promise<void> {
    const p = (await this.db('board_posters').where({ id }).first()) as Row | undefined;
    if (!p) throw notFound();
    notOwn(actor, Number(p.user_id));
    const from = { approve: ['PENDING', 'REJECTED', 'STOPPED'], reject: ['PENDING'], stop: ['APPROVED'] }[action];
    if (!from.includes(String(p.status))) throw conflict('इस पर यह काम अभी नहीं हो सकता', undefined, 'This is not possible now');
    if (action !== 'approve' && !reason) throw new AppError('BUSINESS_RULE', { reason: 'वजह लिखें', reasonEn: 'Write the reason' }, { field: 'reason' });
    if (action === 'approve') await this.papers(Number(p.user_id), p.kind === 'CSC' ? 'board_csc_docs_required' : 'board_other_docs_required', p.kind === 'CSC' ? 'CSC_ID,AADHAAR' : 'AADHAAR');
    const status = { approve: 'APPROVED', reject: 'REJECTED', stop: 'STOPPED' }[action];
    await this.db('board_posters').where({ id }).update({ status, reason: action === 'approve' ? null : reason, reviewed_by: actor.id, reviewed_at: this.db.fn.now() });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: `board.poster_${action}`, entityType: 'user', entityId: Number(p.user_id), before: { status: p.status }, after: { status }, reason, ip });
    const title = { approve: 'अब आप योजना और नौकरी डाल सकते हैं', reject: 'आपका आवेदन मंज़ूर नहीं हुआ', stop: 'आपका पोस्ट करना रोका गया है' }[action];
    await this.notify.send({ userId: Number(p.user_id), type: 'board.decided', title, body: action === 'approve' ? String(p.name) : String(reason), linkUrl: '/mera/csc', channels: ['IN_APP', 'PUSH'], dedupeKey: `poster:${id}:${action}:${Date.now()}` }).catch(() => undefined);
  }

  // ───────────── the day it goes ─────────────

  async expire(): Promise<number> {
    let n = 0;
    for (;;) {
      const rows = (await this.db('board_posts').where('expires_on', '<=', istDate()).limit(200).select('id', 'photo_url')) as Row[];
      await this.drop(rows);
      n += rows.length;
      if (rows.length < 200) return n;
    }
  }
}
