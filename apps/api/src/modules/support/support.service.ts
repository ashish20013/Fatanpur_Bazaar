import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { SupportMessage, SupportThreadRow, SupportThreadView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { conflict, notFound, rule } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { SettingsService } from '../settings/settings.service';
import { NotificationService } from '../notifications/notification.service';
import { AuditService } from '../audit/audit.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { CronService } from '../jobs/cron.service';

const MAX_LEN = 1000;
const PAGE = 40;

/** Plain text only: no control characters (except line breaks), collapsed blank lines, trimmed, capped. */
export function cleanBody(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_LEN);
}

type ThreadRow = { id: number; user_id: number; status: 'OPEN' | 'CLOSED'; unread_staff: number; unread_user: number; assigned_to: number | null };

/**
 * v2 P6a — customer care chat (MASTER §9.1, docs/design/P6.md, C127).
 * One thread per person. Customers, sellers, riders, workers and doctors talk ONLY to customer care; customer care
 * (permission `support.manage`) can write to anyone. Live over the socket (`user:<id>` / `ops:support`, rooms the
 * server joins), polling is the fallback. Nobody's phone number is in any of this.
 */
@Injectable()
export class SupportService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
    private readonly gateway: TrackingGateway,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'support:retention', schedule: { every: true }, run: async () => `${await this.purgeOld()} purged` });
  }

  private async gate(): Promise<void> {
    if (!(await this.settings.feature('support_chat'))) throw notFound();
  }

  private static msg(r: Record<string, unknown>, staffView: boolean): SupportMessage {
    const created = r.created_at instanceof Date ? (r.created_at as Date).toISOString() : String(r.created_at);
    return {
      id: Number(r.id),
      side: r.side as SupportMessage['side'],
      body: String(r.body),
      createdAt: created,
      ...(staffView ? { senderName: (r.sender_name as string | null) ?? null } : {}),
    };
  }

  private async messages(threadId: number, before: number | null, staffView: boolean): Promise<{ messages: SupportMessage[]; hasMore: boolean }> {
    const q = this.db('support_messages as m').leftJoin('users as u', 'u.id', 'm.sender_id').where('m.thread_id', threadId);
    if (before) q.where('m.id', '<', before);
    const rows = (await q.orderBy('m.id', 'desc').limit(PAGE + 1).select('m.id', 'm.side', 'm.body', 'm.created_at', 'u.name as sender_name')) as Record<string, unknown>[];
    const hasMore = rows.length > PAGE;
    return { messages: rows.slice(0, PAGE).reverse().map((r) => SupportService.msg(r, staffView)), hasMore };
  }

  private async threadFor(trx: Knex | Knex.Transaction, userId: number, create: boolean): Promise<ThreadRow | null> {
    let t = (await trx('support_threads').where({ user_id: userId }).first()) as ThreadRow | undefined;
    if (!t && create) {
      await trx.raw('INSERT IGNORE INTO support_threads (user_id) VALUES (?)', [userId]);
      t = (await trx('support_threads').where({ user_id: userId }).first()) as ThreadRow;
    }
    return t ?? null;
  }

  // ───────────── the person (any role) ─────────────

  async myThread(user: AuthUser, before: number | null): Promise<SupportThreadView> {
    await this.gate();
    const t = await this.threadFor(this.db, user.id, false);
    if (!t) return { id: 0, status: 'OPEN', unread: 0, messages: [], hasMore: false };
    if (!before && t.unread_user > 0) await this.db('support_threads').where({ id: t.id }).update({ unread_user: 0 });
    const m = await this.messages(t.id, before, false);
    return { id: t.id, status: t.status, unread: 0, ...m };
  }

  async unreadFor(userId: number): Promise<{ unread: number }> {
    if (!(await this.settings.feature('support_chat'))) return { unread: 0 };
    const t = await this.db('support_threads').where({ user_id: userId }).first('unread_user');
    return { unread: Number(t?.unread_user ?? 0) };
  }

  async userSend(user: AuthUser, raw: string): Promise<SupportMessage> {
    await this.gate();
    const body = cleanBody(raw);
    if (!body) throw rule('संदेश खाली है', undefined, 'The message is empty');
    const { msg, threadId, first } = await this.db.transaction(async (trx) => {
      const t = (await this.threadFor(trx, user.id, true)) as ThreadRow;
      await trx('support_threads').where({ id: t.id }).forUpdate().first('id');
      const [id] = await trx('support_messages').insert({ thread_id: t.id, sender_id: user.id, side: 'USER', body });
      await trx('support_threads').where({ id: t.id }).update({
        status: 'OPEN',
        closed_at: null,
        closed_by: null,
        last_message_at: trx.fn.now(),
        last_preview: body.slice(0, 160),
        last_side: 'USER',
        unread_staff: trx.raw('unread_staff + 1'),
      });
      const row = await trx('support_messages').where({ id }).first();
      return { msg: SupportService.msg(row, false), threadId: t.id, first: Number(t.unread_staff) === 0 };
    });
    this.gateway.emitSupport(null, { threadId, userId: user.id, message: msg });
    // one alert per waiting conversation, not one per line
    if (first) {
      const who = (await this.db('users').where({ id: user.id }).first('name')) as { name: string | null } | undefined;
      await this.notify.sendToPermission('support.manage', { type: 'support.new', title: 'नया चैट संदेश', body: `${who?.name ?? 'ग्राहक'}: ${body.slice(0, 80)}`, linkUrl: `/admin/support?t=${threadId}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `support:${threadId}:${msg.id}` });
    }
    return msg;
  }

  // ───────────── customer care ─────────────

  async list(q: { status?: 'OPEN' | 'CLOSED'; mine?: boolean; search?: string; page: number; perPage: number }, actor: AuthUser): Promise<{ items: SupportThreadRow[]; total: number }> {
    const base = this.db('support_threads as t').join('users as u', 'u.id', 't.user_id').whereNotNull('t.last_message_at');
    if (q.status) base.where('t.status', q.status);
    if (q.mine) base.where('t.assigned_to', actor.id);
    if (q.search) base.where('u.name', 'like', `%${q.search.replace(/[%_\\]/g, '')}%`);
    const total = Number(((await base.clone().count({ n: '*' })) as { n: number }[])[0].n);
    const rows = (await base
      .leftJoin('users as s', 's.id', 't.assigned_to')
      .leftJoin('addresses as a', function () {
        this.on('a.user_id', '=', 't.user_id').andOnVal('a.is_default', '=', 1);
      })
      .leftJoin('villages as v', 'v.id', 'a.village_id')
      .orderBy([{ column: 't.unread_staff', order: 'desc' }, { column: 't.last_message_at', order: 'desc' }])
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage)
      .select('t.*', 'u.name as user_name', 'u.role as user_role', 's.name as assigned_name', 'v.name_hi as village_hi', 'v.name as village')) as Record<string, unknown>[];
    return { items: rows.map((r) => this.row(r)), total };
  }

  private row(r: Record<string, unknown>): SupportThreadRow {
    const ts = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));
    return {
      id: Number(r.id),
      userId: Number(r.user_id),
      userName: (r.user_name as string | null) ?? null,
      userRole: String(r.user_role),
      village: (r.village_hi as string | null) ?? (r.village as string | null) ?? null,
      status: r.status as SupportThreadRow['status'],
      assignedTo: r.assigned_to === null ? null : Number(r.assigned_to),
      assignedName: (r.assigned_name as string | null) ?? null,
      lastMessageAt: ts(r.last_message_at),
      lastPreview: (r.last_preview as string | null) ?? null,
      lastSide: (r.last_side as SupportThreadRow['lastSide']) ?? null,
      unreadStaff: Number(r.unread_staff),
    };
  }

  async staffThread(threadId: number, before: number | null): Promise<SupportThreadRow & { messages: SupportMessage[]; hasMore: boolean }> {
    const t = (await this.db('support_threads').where({ id: threadId }).first()) as ThreadRow | undefined;
    if (!t) throw notFound();
    if (!before && t.unread_staff > 0) await this.db('support_threads').where({ id: t.id }).update({ unread_staff: 0 });
    const m = await this.messages(threadId, before, true);
    return { ...(await this.rowById(threadId)), ...m };
  }

  private async rowById(threadId: number): Promise<SupportThreadRow> {
    const one = (await this.db('support_threads as t')
      .join('users as u', 'u.id', 't.user_id')
      .leftJoin('users as s', 's.id', 't.assigned_to')
      .leftJoin('addresses as a', function () {
        this.on('a.user_id', '=', 't.user_id').andOnVal('a.is_default', '=', 1);
      })
      .leftJoin('villages as v', 'v.id', 'a.village_id')
      .where('t.id', threadId)
      .first('t.*', 'u.name as user_name', 'u.role as user_role', 's.name as assigned_name', 'v.name_hi as village_hi', 'v.name as village')) as Record<string, unknown> | undefined;
    if (!one) throw notFound();
    return this.row(one);
  }

  /** Customer care writes to a thread — or to anyone by user id (a thread is opened for them). */
  async staffSend(actor: AuthUser, target: { threadId?: number; userId?: number }, raw: string): Promise<SupportMessage> {
    const body = cleanBody(raw);
    if (!body) throw rule('संदेश खाली है', undefined, 'The message is empty');
    const r = await this.db.transaction(async (trx) => {
      let t: ThreadRow | null = null;
      if (target.threadId) t = ((await trx('support_threads').where({ id: target.threadId }).forUpdate().first()) as ThreadRow | undefined) ?? null;
      else if (target.userId) {
        const u = await trx('users').where({ id: target.userId }).first('id');
        if (!u) throw notFound();
        t = await this.threadFor(trx, target.userId, true);
      }
      if (!t) throw notFound();
      if (t.user_id === actor.id) throw conflict('अपने आप को संदेश नहीं भेज सकते', undefined, 'You cannot message yourself');
      const [id] = await trx('support_messages').insert({ thread_id: t.id, sender_id: actor.id, side: 'STAFF', body });
      await trx('support_threads').where({ id: t.id }).update({
        status: 'OPEN',
        closed_at: null,
        closed_by: null,
        last_message_at: trx.fn.now(),
        last_preview: body.slice(0, 160),
        last_side: 'STAFF',
        unread_staff: 0,
        unread_user: trx.raw('unread_user + 1'),
        assigned_to: trx.raw('COALESCE(assigned_to, ?)', [actor.id]),
      });
      const row = await trx('support_messages as m').leftJoin('users as u', 'u.id', 'm.sender_id').where('m.id', id).first('m.*', 'u.name as sender_name');
      return { t, row, first: Number(t.unread_user) === 0 };
    });
    const forUser = SupportService.msg(r.row, false);
    this.gateway.emitSupport(r.t.user_id, { threadId: r.t.id, userId: r.t.user_id, message: forUser });
    this.gateway.emitSupport(null, { threadId: r.t.id, userId: r.t.user_id, message: SupportService.msg(r.row, true) });
    if (r.first) {
      await this.notify.send({ userId: r.t.user_id, type: 'support.reply', title: 'कस्टमर केयर का जवाब', body: body.slice(0, 120), linkUrl: '/mera/help', channels: ['IN_APP', 'PUSH'], dedupeKey: `support:${r.t.id}:${forUser.id}` });
    }
    return SupportService.msg(r.row, true);
  }

  async update(threadId: number, b: { status?: 'OPEN' | 'CLOSED'; assignedTo?: number | null }, actor: AuthUser, ip: string): Promise<SupportThreadRow> {
    const t = (await this.db('support_threads').where({ id: threadId }).first()) as ThreadRow | undefined;
    if (!t) throw notFound();
    const patch: Record<string, unknown> = {};
    if (b.status) Object.assign(patch, b.status === 'CLOSED' ? { status: 'CLOSED', closed_at: this.db.fn.now(), closed_by: actor.id } : { status: 'OPEN', closed_at: null, closed_by: null });
    if (b.assignedTo !== undefined) {
      if (b.assignedTo !== null) {
        const s = await this.db('users').where({ id: b.assignedTo }).whereIn('role', ['ADMIN', 'SUPERVISOR']).where({ status: 'ACTIVE' }).first('id');
        if (!s) throw rule('यह स्टाफ नहीं है', undefined, 'Not an active staff member');
      }
      patch.assigned_to = b.assignedTo;
    }
    if (Object.keys(patch).length) {
      await this.db('support_threads').where({ id: threadId }).update(patch);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'support.update', entityType: 'support_thread', entityId: threadId, before: { status: t.status, assignedTo: t.assigned_to }, after: b, ip });
    }
    return this.rowById(threadId);
  }

  async purgeOld(): Promise<number> {
    const days = Math.max(30, await this.settings.int('support_retention_days', 365));
    return this.db('support_messages').where('created_at', '<', this.db.raw('NOW() - INTERVAL ? DAY', [days])).limit(500).delete();
  }
}
