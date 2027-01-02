import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { ListingKind, ListingView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { AppError, notFound } from '../../common/errors';
import { slugify } from '../../common/utils/translit';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { FeedbackService } from '../feedback/feedback.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';

export type ListingInput = {
  kind: ListingKind;
  name: string;
  villageId?: number | null;
  villageText: string;
  address: string;
  classes: string;
  medium?: string | null;
  feesText?: string | null;
  timings?: string | null;
  about?: string | null;
};
type Row = Record<string, unknown>;
const PHONE = /(?:\+?91[\s-]*)?[6-9](?:[\s-]*\d){9}/;

/**
 * v2 P9b-2 (C154) — school / coaching listings. Anyone signed in submits (max 3 waiting), the admin approves or
 * refuses with a reason; only APPROVED rows are public, and only while the `schools` feature is on. A listing never
 * carries a phone number (C120): text that looks like one is refused, so the contact stays an in-app enquiry.
 */
@Injectable()
export class ListingsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly feedback: FeedbackService,
  ) {}

  private async on(): Promise<void> {
    if (!(await this.settings.feature('schools'))) throw notFound();
  }

  private view(r: Row, full: boolean): ListingView {
    return {
      id: Number(r.id),
      kind: r.kind as ListingKind,
      slug: String(r.slug),
      name: String(r.name),
      villageId: r.village_id === null ? null : Number(r.village_id),
      villageText: String(r.village_text),
      villageHi: (r.village_hi as string | null) ?? null,
      address: String(r.address),
      classes: String(r.classes),
      medium: (r.medium as string | null) ?? null,
      feesText: (r.fees_text as string | null) ?? null,
      timings: (r.timings as string | null) ?? null,
      about: (r.about as string | null) ?? null,
      ...(full ? { status: r.status as ListingView['status'], reason: (r.reason as string | null) ?? null, createdAt: String(r.created_at) } : {}),
    };
  }

  private base(): Knex.QueryBuilder {
    return this.db('listings as l').leftJoin('villages as v', 'v.id', 'l.village_id').select('l.*', 'v.name_hi as village_hi');
  }

  private clean(input: Partial<ListingInput>): void {
    for (const v of [input.name, input.address, input.classes, input.medium, input.feesText, input.timings, input.about, input.villageText]) {
      if (v && PHONE.test(v)) throw new AppError('BUSINESS_RULE', { reason: 'फ़ोन नंबर न लिखें — पूछताछ ऐप से कस्टमर केयर के ज़रिए होती है', reasonEn: 'No phone numbers — enquiries come through customer care in the app' });
    }
  }

  private async village(id?: number | null): Promise<number | null> {
    if (!id) return null;
    const v = await this.db('villages').where({ id, is_active: 1 }).first('id');
    if (!v) throw new AppError('BUSINESS_RULE', { reason: 'गाँव नहीं मिला', reasonEn: 'Village not found' }, { field: 'villageId' });
    return Number(v.id);
  }

  async list(kind: ListingKind | undefined, villageId: number | undefined, page: number, perPage: number): Promise<{ items: ListingView[]; total: number }> {
    await this.on();
    const q = this.db('listings as l').where('l.status', 'APPROVED');
    if (kind) q.where('l.kind', kind);
    if (villageId) q.where('l.village_id', villageId);
    const total = Number((await q.clone().count({ n: '*' }).first())?.n ?? 0);
    const rows = (await this.base()
      .where('l.status', 'APPROVED')
      .modify((b) => {
        if (kind) b.where('l.kind', kind);
        if (villageId) b.where('l.village_id', villageId);
      })
      .orderBy('l.name')
      .limit(perPage)
      .offset((page - 1) * perPage)) as Row[];
    return { total, items: await this.dressed(rows) };
  }

  async one(slug: string): Promise<ListingView> {
    await this.on();
    const r = (await this.base().where({ 'l.slug': slug, 'l.status': 'APPROVED' }).first()) as Row | undefined;
    if (!r) throw notFound();
    return (await this.dressed([r]))[0]!;
  }

  private dressed(rows: Row[]): Promise<ListingView[]> {
    return this.feedback.dress(rows.map((r) => this.view(r, false)), ['LISTING', (c) => c.id], ['LISTING', (c) => c.id]);
  }

  async mine(u: AuthUser): Promise<ListingView[]> {
    await this.on();
    const rows = (await this.base().where('l.submitted_by', u.id).orderBy('l.created_at', 'desc').limit(20)) as Row[];
    return rows.map((r) => this.view(r, true));
  }

  async submit(u: AuthUser, input: ListingInput, ip: string): Promise<{ id: number }> {
    await this.on();
    this.clean(input);
    const waiting = Number((await this.db('listings').where({ submitted_by: u.id, status: 'PENDING' }).count({ n: '*' }).first())?.n ?? 0);
    if (waiting >= 3) throw new AppError('BUSINESS_RULE', { reason: 'आपके 3 आवेदन पहले से जाँच में हैं', reasonEn: 'You already have 3 listings under review' });
    const villageId = await this.village(input.villageId);
    const slug = await this.freeSlug(`${input.name} ${input.villageText}`);
    const [id] = await this.db('listings').insert({
      kind: input.kind,
      slug,
      name: input.name,
      village_id: villageId,
      village_text: input.villageText,
      address: input.address,
      classes: input.classes,
      medium: input.medium || null,
      fees_text: input.feesText || null,
      timings: input.timings || null,
      about: input.about || null,
      submitted_by: u.id,
    });
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'listing.submit', entityType: 'listing', entityId: Number(id), after: { kind: input.kind, name: input.name }, ip });
    await this.notify
      .sendToPermission('content.manage', { type: 'listing.new', title: 'नया स्कूल/कोचिंग', body: `${input.name} — ${input.villageText}`, linkUrl: '/admin/listings', channels: ['IN_APP'], dedupeKey: `listing:${id}` })
      .catch(() => undefined);
    return { id: Number(id) };
  }

  // ── admin ──
  async adminList(status: string, page: number, perPage: number): Promise<{ items: ListingView[]; total: number }> {
    const total = Number((await this.db('listings').where({ status }).count({ n: '*' }).first())?.n ?? 0);
    const rows = (await this.base()
      .where('l.status', status)
      .orderBy('l.created_at', status === 'PENDING' ? 'asc' : 'desc')
      .limit(perPage)
      .offset((page - 1) * perPage)) as Row[];
    return { total, items: rows.map((r) => this.view(r, true)) };
  }

  async edit(id: number, input: Partial<ListingInput>, actor: AuthUser, ip: string): Promise<ListingView> {
    const before = await this.db('listings').where({ id }).first();
    if (!before) throw notFound();
    this.clean(input);
    const patch: Record<string, unknown> = {};
    if (input.kind !== undefined) patch.kind = input.kind;
    if (input.name !== undefined) patch.name = input.name;
    if (input.villageId !== undefined) patch.village_id = await this.village(input.villageId);
    if (input.villageText !== undefined) patch.village_text = input.villageText;
    if (input.address !== undefined) patch.address = input.address;
    if (input.classes !== undefined) patch.classes = input.classes;
    if (input.medium !== undefined) patch.medium = input.medium || null;
    if (input.feesText !== undefined) patch.fees_text = input.feesText || null;
    if (input.timings !== undefined) patch.timings = input.timings || null;
    if (input.about !== undefined) patch.about = input.about || null;
    if (Object.keys(patch).length) {
      await this.db('listings').where({ id }).update(patch);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'listing.edit', entityType: 'listing', entityId: id, before: { name: before.name, classes: before.classes, fees_text: before.fees_text }, after: patch, ip });
    }
    return this.view((await this.base().where('l.id', id).first()) as Row, true);
  }

  async decide(id: number, action: 'approve' | 'reject' | 'archive', reason: string | undefined, actor: AuthUser, ip: string): Promise<{ ok: true }> {
    const before = await this.db('listings').where({ id }).first();
    if (!before) throw notFound();
    const allowed: Record<string, string[]> = { approve: ['PENDING', 'REJECTED', 'ARCHIVED'], reject: ['PENDING'], archive: ['PENDING', 'APPROVED', 'REJECTED'] };
    if (!allowed[action]!.includes(String(before.status))) throw new AppError('BUSINESS_RULE', { reason: 'इस पर यह काम अभी नहीं हो सकता', reasonEn: 'This action is not possible now' });
    if (action !== 'approve' && !reason?.trim()) throw new AppError('BUSINESS_RULE', { reason: 'वजह लिखें', reasonEn: 'Write the reason' }, { field: 'reason' });
    const status = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'ARCHIVED';
    await this.db('listings').where({ id }).update({ status, reason: action === 'approve' ? null : reason!.trim().slice(0, 300), reviewed_by: actor.id, reviewed_at: this.db.fn.now() });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: `listing.${action}`, entityType: 'listing', entityId: id, before: { status: before.status }, after: { status }, reason: reason ?? null, ip });
    await this.notify
      .send({
        userId: Number(before.submitted_by),
        type: `listing.${action}`,
        title: action === 'approve' ? 'आपका स्कूल/कोचिंग दिखने लगा' : action === 'reject' ? 'स्कूल/कोचिंग नहीं जुड़ा' : 'स्कूल/कोचिंग हटाया गया',
        body: action === 'approve' ? String(before.name) : `${String(before.name)}: ${reason!.trim()}`,
        linkUrl: action === 'approve' ? `/school/${String(before.slug)}` : '/school/add',
        channels: ['IN_APP', 'PUSH'],
        dedupeKey: `listing:${id}:${action}:${Date.now()}`,
      })
      .catch(() => undefined);
    return { ok: true };
  }

  private async freeSlug(name: string): Promise<string> {
    const root = (slugify(name) || 'school').slice(0, 140);
    for (let i = 0; i < 50; i++) {
      const slug = i === 0 ? root : `${root}-${i + 1}`;
      if (!(await this.db('listings').where({ slug }).first('id'))) return slug;
    }
    return `${root}-${Date.now()}`;
  }
}
