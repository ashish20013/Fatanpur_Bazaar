import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { CardExtras, KycDocKind, PartnerCard, WorkAdCard, WorkAdMine, WorkGroup, WorkMine, WorkType, WorkUnit } from '@fb/shared-types';
import { holdsRole } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { AppError, conflict, notFound } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { writesPhone } from '../../common/utils/phone';
import { AuditService } from '../audit/audit.service';
import { FeedbackService } from '../feedback/feedback.service';
import { TalkService } from '../chat/talk.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';

type Row = Record<string, unknown>;
const MAX_ADS = 15;
const PAPERS: readonly KycDocKind[] = ['AADHAAR', 'PAN'];
const rule = (hi: string, en: string, field?: string): AppError => new AppError('BUSINESS_RULE', { reason: hi, reasonEn: en }, field ? { field } : undefined);

export type AdInput = { typeId: number; title: string; about?: string; priceMode: 'FIXED' | 'TALK'; price?: number; unit: WorkUnit };
export type TypeInput = { group: WorkGroup; name: string; nameHi: string; hint?: string; hintHi?: string; active: boolean; sortOrder: number };

/**
 * v2 P14e (C195–C197, owner 26 Dec) — kinds of work and the jobs people list under them. A job is shown only while its worker
 * is active, says he is taking work, and every paper the panel asks for is accepted. Newest update first.
 */
@Injectable()
export class WorkService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly feedback: FeedbackService,
    private readonly talk: TalkService,
  ) {}

  async gate(): Promise<void> {
    if (!(await this.settings.feature('work_booking'))) throw notFound();
  }

  private async required(): Promise<KycDocKind[]> {
    const raw = await this.settings.str('work_docs_required', 'AADHAAR');
    return raw.split(',').map((x) => x.trim().toUpperCase()).filter((x): x is KycDocKind => (PAPERS as readonly string[]).includes(x));
  }

  /** Jobs a customer may see: the one rule for the list, the counts and a new booking. (Not async: a query that is awaited runs.) */
  private visible(required: KycDocKind[]): Knex.QueryBuilder {
    const q = this.db('work_ads as a')
      .join('work_types as t', 't.id', 'a.type_id')
      .join('users as u', 'u.id', 'a.worker_id')
      .join('worker_profiles as w', 'w.user_id', 'u.id')
      .where({ 'a.is_on': 1, 't.is_active': 1, 'u.status': 'ACTIVE', 'w.is_available': 1 })
      .where(holdsRole('u', 'WORKER'))
      .whereNull('a.hidden_reason')
      .whereNull('a.archived_at');
    for (const k of required) q.whereExists(this.db('kyc_documents as k').whereRaw('k.user_id = u.id').where({ 'k.kind': k, 'k.status': 'ACCEPTED' }));
    return q;
  }

  // ── customer ──
  async types(): Promise<WorkType[]> {
    await this.gate();
    return this.typeRows(true);
  }

  /** Everybody who has a job on a list right now, once each: "रमेश · बिजली का काम". */
  async people(): Promise<PartnerCard[]> {
    await this.gate();
    const rows = (await this.visible(await this.required()).orderBy([{ column: 'a.refreshed_at', order: 'desc' }, { column: 'a.id', order: 'desc' }]).limit(200).select('a.worker_id', 'u.name', 't.slug', 't.name as type', 't.name_hi as type_hi')) as Row[];
    const seen = new Map<number, PartnerCard>();
    for (const r of rows) {
      const first = String(r.name ?? 'कारीगर').trim().split(/\s+/)[0]!;
      if (!seen.has(Number(r.worker_id))) seen.set(Number(r.worker_id), { kind: 'WORKER', name: `${first} · ${String(r.type)}`, nameHi: `${first} · ${String(r.type_hi)}`, href: `/sevayen/${String(r.slug)}` });
    }
    return [...seen.values()].slice(0, 40);
  }

  private async typeRows(activeOnly: boolean): Promise<WorkType[]> {
    const q = this.db('work_types').orderBy([{ column: 'sort_order' }, { column: 'id' }]);
    if (activeOnly) q.where({ is_active: 1 });
    const [rows, n] = await Promise.all([q as unknown as Promise<Row[]>, this.visible(await this.required()).groupBy('a.type_id').select('a.type_id').countDistinct({ n: 'a.worker_id' }) as unknown as Promise<Row[]>]);
    const count = new Map(n.map((x) => [Number(x.type_id), Number(x.n)]));
    return rows.map((r) => ({
      id: Number(r.id),
      slug: String(r.slug),
      group: r.grp as WorkGroup,
      nameHi: String(r.name_hi),
      nameEn: String(r.name),
      hintHi: (r.hint_hi as string | null) ?? null,
      hintEn: (r.hint as string | null) ?? null,
      people: count.get(Number(r.id)) ?? 0,
    }));
  }

  async listed(slug: string, page: number): Promise<{ type: WorkType; items: WorkAdCard[]; total: number }> {
    await this.gate();
    const type = (await this.typeRows(true)).find((t) => t.slug === slug);
    if (!type) throw notFound();
    const base = this.visible(await this.required()).where('a.type_id', type.id);
    const [{ n }] = (await base.clone().count({ n: '*' })) as { n: number }[];
    const rows = (await base.clone().orderBy([{ column: 'a.refreshed_at', order: 'desc' }, { column: 'a.id', order: 'desc' }]).limit(24).offset((page - 1) * 24).select('a.*', 'u.name')) as Row[];
    const ids = [...new Set(rows.map((r) => Number(r.worker_id)))];
    const [villages, done] = await Promise.all([this.villages(ids), this.done(ids)]);
    return {
      type,
      total: Number(n),
      items: await this.talk.buttons('WORK', await this.feedback.dress(rows.map((r) => ({ ...this.ad(r), workerId: Number(r.worker_id), workerName: String(r.name ?? 'कारीगर').trim().split(/\s+/)[0]!, village: villages.get(Number(r.worker_id)) ?? null, jobsDone: done.get(Number(r.worker_id)) ?? 0 })), ['WORK_AD', (c) => c.id], ['WORKER', (c) => c.workerId]), (c) => ({ partner: c.workerId, category: String(type.id) })),
    };
  }

  /** The job a customer is about to book, only if he could see it in the list. */
  async bookable(adId: number): Promise<{ id: number; workerId: number; title: string; priceMode: 'FIXED' | 'TALK'; price: string | null; unit: WorkUnit }> {
    await this.gate();
    const r = (await this.visible(await this.required()).where('a.id', adId).first('a.*')) as Row | undefined;
    if (!r) throw notFound();
    return { id: Number(r.id), workerId: Number(r.worker_id), title: String(r.title), priceMode: r.price_mode as 'FIXED' | 'TALK', price: r.price === null ? null : String(r.price), unit: r.unit as WorkUnit };
  }

  private ad(r: Row): Omit<WorkAdCard, 'workerId' | 'workerName' | 'village' | 'jobsDone' | keyof CardExtras> {
    return { id: Number(r.id), title: String(r.title), about: (r.about as string | null) ?? null, priceMode: r.price_mode as 'FIXED' | 'TALK', price: r.price === null ? null : String(r.price), unit: r.unit as WorkUnit, updatedAt: new Date(r.refreshed_at as string).toISOString() };
  }
  private async villages(ids: number[]): Promise<Map<number, string>> {
    const rows = ids.length ? ((await this.db('partner_applications').whereIn('user_id', ids).where({ requested_role: 'WORKER', status: 'APPROVED' }).orderBy('id').select('user_id', 'village_text')) as Row[]) : [];
    return new Map(rows.map((r) => [Number(r.user_id), String(r.village_text)]));
  }
  private async done(ids: number[]): Promise<Map<number, number>> {
    const m = new Map<number, number>();
    if (!ids.length) return m;
    const [a, b] = (await Promise.all([
      this.db('deals').whereIn('provider_id', ids).where({ kind: 'WORK', status: 'DONE' }).groupBy('provider_id').select('provider_id as id').count({ n: '*' }),
      this.db('delivery_assignments').whereIn('rider_id', ids).where({ job_type: 'SERVICE_VISIT', status: 'DELIVERED' }).groupBy('rider_id').select('rider_id as id').count({ n: '*' }),
    ])) as unknown as { id: number; n: number }[][];
    for (const x of [...a!, ...b!]) m.set(Number(x.id), (m.get(Number(x.id)) ?? 0) + Number(x.n));
    return m;
  }

  // ── the worker's own list ──
  async mine(u: AuthUser): Promise<WorkMine> {
    await this.gate();
    const [types, ads, w, required, ok] = await Promise.all([
      this.typeRows(true),
      this.db('work_ads').where({ worker_id: u.id }).whereNull('archived_at').orderBy('refreshed_at', 'desc') as unknown as Promise<Row[]>,
      this.db('worker_profiles').where({ user_id: u.id }).first('is_available') as Promise<Row | undefined>,
      this.required(),
      this.db('kyc_documents').where({ user_id: u.id, status: 'ACCEPTED' }).pluck('kind') as Promise<KycDocKind[]>,
    ]);
    return {
      types,
      ads: ads.map((r): WorkAdMine => ({ ...this.ad(r), typeId: Number(r.type_id), on: Number(r.is_on) === 1, hiddenReason: (r.hidden_reason as string | null) ?? null })),
      available: Number(w?.is_available ?? 0) === 1,
      required,
      missing: required.filter((k) => !ok.includes(k)),
    };
  }

  async save(u: AuthUser, id: number | null, b: AdInput, ip: string): Promise<WorkMine> {
    await this.gate();
    if (writesPhone(`${b.title} ${b.about ?? ''}`)) throw rule('मोबाइल नंबर न लिखें — ग्राहक यहीं चैट और बुकिंग करते हैं', 'Do not write a phone number — customers chat and book here', 'about');
    if (!(await this.db('work_types').where({ id: b.typeId, is_active: 1 }).first('id'))) throw rule('काम का प्रकार चुनें', 'Pick a kind of work', 'typeId');
    const max = await this.settings.int('work_max_price', 50000);
    if (b.priceMode === 'FIXED' && (!b.price || b.price > max)) throw rule(`दाम ₹10 से ₹${max} के बीच लिखें`, `Write a price between ₹10 and ₹${max}`, 'price');
    const row = { type_id: b.typeId, title: b.title.trim(), about: b.about?.trim() || null, price_mode: b.priceMode, price: b.priceMode === 'FIXED' ? b.price!.toFixed(2) : null, unit: b.unit, refreshed_at: this.db.fn.now() };
    const newId = await this.db.transaction(async (trx) => {
      await trx('users').where({ id: u.id }).forUpdate().first('id');
      if (id) {
        if (!(await trx('work_ads').where({ id, worker_id: u.id }).whereNull('archived_at').update(row))) throw notFound();
        return id;
      }
      const [{ n }] = (await trx('work_ads').where({ worker_id: u.id }).whereNull('archived_at').count({ n: '*' })) as { n: number }[];
      if (Number(n) >= MAX_ADS) throw conflict(`ज़्यादा से ज़्यादा ${MAX_ADS} काम — पहले कोई हटाएँ`, undefined, `At most ${MAX_ADS} jobs — remove one first`);
      const [x] = await trx('work_ads').insert({ worker_id: u.id, ...row });
      // his first job: he is clearly taking work
      if (Number(n) === 0) await trx('worker_profiles').insert({ user_id: u.id, is_available: 1 }).onConflict('user_id').merge({ is_available: 1 });
      return Number(x);
    });
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: id ? 'work_ad.edit' : 'work_ad.add', entityType: 'work_ad', entityId: newId, after: { title: row.title, price: row.price, unit: row.unit }, ip });
    return this.mine(u);
  }

  /** on / off, "still taking this work" (moves it up), or remove. */
  async change(u: AuthUser, id: number, what: 'ON' | 'OFF' | 'REFRESH' | 'REMOVE'): Promise<WorkMine> {
    await this.gate();
    const row = what === 'REMOVE' ? { archived_at: this.db.fn.now() } : what === 'OFF' ? { is_on: 0 } : { is_on: 1, refreshed_at: this.db.fn.now() };
    if (!(await this.db('work_ads').where({ id, worker_id: u.id }).whereNull('archived_at').update(row))) throw notFound();
    return this.mine(u);
  }

  // ── admin ──
  async adminTypes(): Promise<unknown[]> {
    const [rows, all] = await Promise.all([this.typeRows(false), this.db('work_types').select('id', 'is_active', 'sort_order') as unknown as Promise<Row[]>]);
    return rows.map((r) => {
      const x = all.find((y) => Number(y.id) === r.id)!;
      return { ...r, active: Number(x.is_active) === 1, sortOrder: Number(x.sort_order) };
    });
  }

  async saveType(id: number | null, b: TypeInput, actor: AuthUser, ip: string): Promise<{ id: number }> {
    const row = { grp: b.group, name: b.name.trim(), name_hi: b.nameHi.trim(), hint: b.hint?.trim() || null, hint_hi: b.hintHi?.trim() || null, is_active: b.active ? 1 : 0, sort_order: b.sortOrder };
    let out = id;
    if (id) {
      if (!(await this.db('work_types').where({ id }).first('id'))) throw notFound();
      await this.db('work_types').where({ id }).update(row); // its address never changes: links and search results stay good
    } else {
      const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
      if (slug.length < 2) throw rule('अंग्रेज़ी नाम लिखें (पेज के पते में लगता है)', 'Write the English name (it becomes the page address)', 'name');
      if (await this.db('work_types').where({ slug }).first('id')) throw conflict('इस नाम का काम पहले से है', undefined, 'This kind of work already exists');
      [out] = await this.db('work_types').insert({ slug, ...row });
    }
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'work_type.save', entityType: 'work_type', entityId: Number(out), after: row, ip });
    return { id: Number(out) };
  }

  /** Workers with their jobs; the ones whose papers wait for a check are first. */
  async adminWorkers(page: number): Promise<{ items: unknown[]; total: number }> {
    const base = this.db('users as u').leftJoin('worker_profiles as w', 'w.user_id', 'u.id').where(holdsRole('u', 'WORKER'));
    const [{ n }] = (await base.clone().count({ n: '*' })) as { n: number }[];
    const people = (await base
      .clone()
      .orderByRaw("EXISTS(SELECT 1 FROM kyc_documents k WHERE k.user_id = u.id AND k.status = 'PENDING') DESC, u.id DESC")
      .limit(50)
      .offset((page - 1) * 50)
      .select('u.id', 'u.name', 'u.status', 'w.is_available')) as Row[];
    const ids = people.map((p) => Number(p.id));
    const [ads, papers, villages, done, required] = await Promise.all([
      (ids.length ? this.db('work_ads as a').join('work_types as t', 't.id', 'a.type_id').whereIn('a.worker_id', ids).whereNull('a.archived_at').orderBy('a.refreshed_at', 'desc').select('a.*', 't.name as type_name') : []) as unknown as Promise<Row[]>,
      (ids.length ? this.db('kyc_documents').whereIn('user_id', ids).select('user_id', 'kind', 'status') : []) as unknown as Promise<Row[]>,
      this.villages(ids),
      this.done(ids),
      this.required(),
    ]);
    return {
      total: Number(n),
      items: people.map((p) => {
        const own = papers.filter((x) => Number(x.user_id) === Number(p.id));
        return {
          id: Number(p.id), name: p.name ?? null, active: p.status === 'ACTIVE', available: Number(p.is_available ?? 0) === 1, village: villages.get(Number(p.id)) ?? null, jobsDone: done.get(Number(p.id)) ?? 0,
          papersWaiting: own.filter((x) => x.status === 'PENDING').length,
          missing: required.filter((k) => !own.some((x) => x.kind === k && x.status === 'ACCEPTED')),
          ads: ads.filter((a) => Number(a.worker_id) === Number(p.id)).map((a) => ({ ...this.ad(a), type: a.type_name, on: Number(a.is_on) === 1, hiddenReason: a.hidden_reason ?? null })),
        };
      }),
    };
  }

  /** Taken off the shop with a reason the worker sees (null = shown again). His price is never changed here. */
  async hide(id: number, reason: string | null, actor: AuthUser, ip: string): Promise<void> {
    const a = (await this.db('work_ads').where({ id }).whereNull('archived_at').first('worker_id', 'title')) as Row | undefined;
    if (!a) throw notFound();
    await this.db('work_ads').where({ id }).update({ hidden_reason: reason });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: reason ? 'work_ad.hide' : 'work_ad.show', entityType: 'work_ad', entityId: id, reason: reason ?? undefined, ip });
    await this.notify
      .send({ userId: Number(a.worker_id), type: 'work_ad.review', title: reason ? 'आपका एक काम हटाया गया' : 'आपका काम फिर दिख रहा है', body: `${String(a.title)}${reason ? ` — ${reason}` : ''}`, linkUrl: '/worker', channels: ['IN_APP', 'PUSH'] })
      .catch(() => undefined);
  }
}
