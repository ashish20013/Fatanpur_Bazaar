import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { isQuiet, notifyTopic, quietHours, topicsFor, type QuietHours, type NotifyChoice, type NotifyTopic, type Permission, type Role } from '@fb/shared-types';
import { IdentityService } from '../identity/identity.service';
import { holdsRole } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { QueueService } from '../jobs/queue.service';
import { isDuplicateKey } from '../../common/errors';
import { Log } from '../../common/logger';
import { FcmProvider, WebPushProvider, type PushMessage } from './providers';
import { sha256 } from '../../common/utils/hash';
import { SettingsService } from '../settings/settings.service';
import { dbJson } from '../../common/utils/json';

export type Channel = 'IN_APP' | 'PUSH' | 'SMS';
export interface NotifyInput {
  userId: number;
  type: string;
  title: string;
  body: string;
  linkUrl?: string | null;
  data?: Record<string, string>;
  channels?: Channel[];
  /** Same key for the same user → silently skipped (no duplicate notifications). */
  dedupeKey?: string;
  delaySec?: number;
}

/**
 * A25 Notify.send — in-app row first (dedupe), then PUSH via the queue so a slow FCM never
 * slows the request. Can run inside a caller transaction (rows + jobs commit together).
 */
@Injectable()
export class NotificationService implements OnModuleInit {
  /**
   * v2 P2.6 (MASTER §5.2) — push keys come from the Global Admin panel first (stored encrypted), the server
   * .env second. Providers are rebuilt only when the effective keys change (keyed by a hash, never logged).
   */
  private cached: { sig: string; fcm: FcmProvider; webpush: WebPushProvider } | null = null;
  /** Set by the tracking gateway so in-app notifications also reach open sockets. */
  socketEmitter: ((userId: number, payload: { id: number; title: string; body: string; linkUrl: string | null }) => void) | null = null;

  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly queue: QueueService,
    private readonly identity: IdentityService,
    private readonly settings: SettingsService,
  ) {}

  /** The keys in force: panel value when set, else .env. Also tells where each came from (for the status screen). */
  async pushConfig(): Promise<{ fcm: string | undefined; vapidPublic: string | undefined; vapidPrivate: string | undefined; source: { fcm: 'panel' | 'env' | 'none'; webpush: 'panel' | 'env' | 'none' } }> {
    const fcmPanel = await this.settings.secret('fcm_service_account');
    const pubPanel = await this.settings.str('vapid_public_key', '');
    const privPanel = await this.settings.secret('vapid_private_key');
    const fcm = fcmPanel || this.env.FIREBASE_SERVICE_ACCOUNT || undefined;
    const panelVapid = Boolean(pubPanel && privPanel);
    const vapidPublic = panelVapid ? pubPanel : this.env.VAPID_PUBLIC_KEY;
    const vapidPrivate = panelVapid ? privPanel : this.env.VAPID_PRIVATE_KEY;
    return {
      fcm,
      vapidPublic: vapidPublic || undefined,
      vapidPrivate: vapidPrivate || undefined,
      source: { fcm: fcmPanel ? 'panel' : this.env.FIREBASE_SERVICE_ACCOUNT ? 'env' : 'none', webpush: panelVapid ? 'panel' : this.env.VAPID_PUBLIC_KEY && this.env.VAPID_PRIVATE_KEY ? 'env' : 'none' },
    };
  }

  private async providers(): Promise<{ fcm: FcmProvider; webpush: WebPushProvider }> {
    const c = await this.pushConfig();
    const sig = sha256(`${c.fcm ?? ''}|${c.vapidPublic ?? ''}|${c.vapidPrivate ?? ''}`);
    if (!this.cached || this.cached.sig !== sig) {
      this.cached = { sig, fcm: new FcmProvider(c.fcm), webpush: new WebPushProvider(c.vapidPublic, c.vapidPrivate, this.env.VAPID_SUBJECT) };
    }
    return this.cached;
  }

  /** C293 — is it night now? Null = no; else the hours, to tell him when it ends. */
  async quietNow(): Promise<QuietHours | null> {
    const [on, from, till] = await Promise.all(['quiet_hours_enabled', 'quiet_hours_from', 'quiet_hours_till'].map((k) => this.settings.str(k, '')));
    const q = quietHours({ quiet_hours_enabled: on, quiet_hours_from: from, quiet_hours_till: till });
    return isQuiet(q) ? q : null;
  }

  onModuleInit(): void {
    this.queue.register('push.send', (p) => this.deliverPush(p as { notificationId: number }));
  }

  async send(n: NotifyInput, trx?: Knex.Transaction): Promise<number | null> {
    const conn = trx ?? this.db;
    const channels = n.channels ?? ['IN_APP'];
    let id: number;
    try {
      [id] = await conn('notifications').insert({
        user_id: n.userId,
        type: n.type.slice(0, 40),
        title: n.title.slice(0, 160),
        body: n.body.slice(0, 500),
        link_url: n.linkUrl ?? null,
        data_json: n.data ? dbJson(n.data) : null,
        dedupe_key: n.dedupeKey ?? null,
      });
    } catch (e) {
      if (isDuplicateKey(e)) return null;
      throw e;
    }
    if (channels.includes('PUSH') && !(await this.isMuted(n.userId, n.type, conn))) await this.queue.push('push.send', { notificationId: id }, { trx, delaySec: n.delaySec, priority: 3 });
    if (!trx && this.socketEmitter) this.socketEmitter(n.userId, { id, title: n.title, body: n.body, linkUrl: n.linkUrl ?? null });
    return id;
  }

  private async isMuted(userId: number, type: string, conn: Knex): Promise<boolean> {
    const topic = notifyTopic(type);
    return topic !== null && Boolean(await conn('notification_mutes').where({ user_id: userId, topic }).first('topic'));
  }

  async choices(userId: number, role: Role): Promise<NotifyChoice[]> {
    const off = new Set((await this.db('notification_mutes').where({ user_id: userId }).pluck('topic')) as NotifyTopic[]);
    return topicsFor(role).map((topic) => ({ topic, on: !off.has(topic) }));
  }

  async choose(userId: number, topic: NotifyTopic, on: boolean): Promise<void> {
    if (on) await this.db('notification_mutes').where({ user_id: userId, topic }).delete();
    else await this.db('notification_mutes').insert({ user_id: userId, topic }).onConflict().ignore();
  }

  /** The app is on one of his phones and a push can wake it. */
  async reachesPhone(userId: number): Promise<boolean> {
    if (!(await this.providers()).fcm.enabled) return false;
    return Boolean(await this.db('device_tokens').where({ user_id: userId, is_active: 1 }).first('id'));
  }

  /** Fan-out to every ACTIVE staff member holding a permission (the owner always included). */
  async sendToPermission(perm: Permission, n: Omit<NotifyInput, 'userId'>, trx?: Knex.Transaction): Promise<void> {
    const staff = (await (trx ?? this.db)('users').where({ status: 'ACTIVE' }).whereIn('role', ['ADMIN', 'SUPERVISOR', 'DELIVERY_BOY']).select('id', 'role', 'is_global_admin')) as { id: number; role: Role; is_global_admin: number }[];
    for (const u of staff) {
      // A scoped admin is notified about what he has access to, not about everything — otherwise
      // the manager's phone buzzes for prescriptions and refunds he cannot even open.
      const global = u.role === 'ADMIN' && Number(u.is_global_admin) === 1;
      if (!global && !(await this.identity.permissionsFor(u.id, u.role, false)).has(perm)) continue;
      await this.send({ ...n, userId: u.id }, trx);
    }
  }

  /** What only the owner can act on. */
  async sendToOwner(n: Omit<NotifyInput, 'userId'>): Promise<void> {
    const ids = (await this.db('users').where({ role: 'ADMIN', is_global_admin: 1, status: 'ACTIVE' }).pluck('id')) as number[];
    for (const id of ids) await this.send({ ...n, userId: id });
  }

  async sendToRole(role: 'ADMIN', n: Omit<NotifyInput, 'userId'>, trx?: Knex.Transaction): Promise<void> {
    const ids = (await (trx ?? this.db)('users').where({ role, status: 'ACTIVE' }).pluck('id')) as number[];
    for (const id of ids) await this.send({ ...n, userId: id }, trx);
  }

  /**
   * Broadcast model: ring every rider who is on duty right now (ACTIVE DELIVERY_BOY with
   * is_available = 1; ours, or with `rideOnly` the ones who only do rides, C191/C244). Used when a fresh order drops into the pool — whoever is free grabs it.
   */
  async sendToOnDutyRiders(n: Omit<NotifyInput, 'userId'>, trx?: Knex.Transaction, rideOnly = false, skip: ReadonlySet<number> = new Set()): Promise<void> {
    const ids = (await (trx ?? this.db)('users as u')
      .join('staff_profiles as s', 's.user_id', 'u.id')
      .where(holdsRole('u', 'DELIVERY_BOY'))
      .where('u.status', 'ACTIVE')
      .where({ 's.is_available': 1, 's.ride_only': rideOnly ? 1 : 0 })
      .pluck('u.id')) as number[];
    for (const id of ids) if (!skip.has(Number(id))) await this.send({ ...n, userId: id }, trx);
  }

  private async deliverPush(p: { notificationId: number }): Promise<void> {
    const n = await this.db('notifications').where({ id: p.notificationId }).first();
    if (!n) return;
    if (n.type !== 'ride.sos' && (await this.quietNow())) return; // it stays in his bell list
    // The extra data saved with the notification (e.g. a louder channel + sound for pool alerts)
    // rides along to the device so the app can pick the right channel.
    let extra: Record<string, string> = {};
    if (n.data_json) try { extra = JSON.parse(n.data_json as string) as Record<string, string>; } catch { extra = {}; }
    const msg = { title: n.title as string, body: n.body as string, linkUrl: n.link_url as string | null, data: { ...extra, type: n.type as string, id: String(n.id) } };
    const { retry } = await this.fanOut(Number(n.user_id), msg);
    await this.db('notifications').where({ id: n.id }).update({ pushed_at: this.db.fn.now() });
    if (retry) throw new Error('some push targets failed — retry with backoff');
  }

  /** To every phone and browser of one person. */
  private async fanOut(userId: number, msg: PushMessage, opts: { web?: boolean; dry?: boolean } = {}): Promise<{ retry: boolean; phones: number; browsers: number; error: string | null }> {
    let [phones, browsers] = [0, 0];
    let error: string | null = null;
    const { fcm, webpush } = await this.providers();
    if (fcm.enabled) {
      const tokens = (await this.db('device_tokens').where({ user_id: userId, is_active: 1 }).select('id', 'token')) as { id: number; token: string }[];
      for (const t of tokens) {
        try {
          const r = await fcm.send(t.token, msg, opts.dry);
          if (r === 'SENT') phones++;
          if (r === 'INVALID_TOKEN') await this.db('device_tokens').where({ id: t.id }).update({ is_active: 0 });
        } catch (e) {
          error = String((e as Error).message);
          Log.warn('push.fcm_failed', { err: String(e) });
        }
      }
    }
    if (webpush.enabled && opts.web !== false) {
      const subs = (await this.db('push_subscriptions').where({ user_id: userId }).select('id', 'endpoint', 'p256dh', 'auth_key')) as { id: number; endpoint: string; p256dh: string; auth_key: string }[];
      if (opts.dry) browsers = subs.length;
      else
        for (const s of subs) {
          try {
            const r = await webpush.send(JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } }), msg);
            if (r === 'SENT') browsers++;
            if (r === 'INVALID_TOKEN') await this.db('push_subscriptions').where({ id: s.id }).delete();
          } catch (e) {
            error = String((e as Error).message);
            Log.warn('push.webpush_failed', { err: String(e) });
          }
        }
    }
    return { retry: error !== null, phones, browsers, error };
  }

  /** C258 — a ring cannot wait for the queue and is worth nothing afterwards: sent now, once, no line in his list. */
  async pushNow(userId: number, msg: PushMessage, opts: { web?: boolean } = {}): Promise<void> {
    await this.fanOut(userId, msg, opts).catch((e: unknown) => Log.warn('push.now_failed', { err: String(e) }));
  }

  /** "Does my phone ring?" — says at once what is missing; if nothing is, the real thing comes after the delay (time to lock the phone). */
  async test(userId: number, what: 'ORDER' | 'CALL', delaySec: number): Promise<{ setUp: boolean; phones: number; browsers: number; error: string | null; delaySec: number }> {
    const { fcm, webpush } = await this.providers();
    const msg: PushMessage =
      what === 'CALL'
        ? { title: '📞 जाँच की कॉल', body: 'घंटी ठीक बज रही है', data: { kind: 'call', callId: `test-${randomUUID()}`, ringSec: '20' }, ttlSec: 30 }
        : { title: '🔔 जाँच: नया ऑर्डर', body: 'घंटी ठीक बज रही है', linkUrl: '/mera/notifications', data: { kind: 'seller_order', orderNumber: `test-${randomUUID().slice(0, 8)}`, ringSec: '20' }, ttlSec: 30 };
    const { phones, browsers, error } = await this.fanOut(userId, msg, { dry: true });
    if (phones || browsers) setTimeout(() => void this.pushNow(userId, msg), delaySec * 1000).unref();
    return { setUp: fcm.enabled || webpush.enabled, phones, browsers, error, delaySec };
  }

  // ── device registration ──
  async registerDeviceToken(userId: number, token: string, platform: 'ANDROID' | 'IOS' | 'WEB', deviceId?: string): Promise<void> {
    await this.db.raw(
      `INSERT INTO device_tokens (user_id, token, token_hash, platform, device_id, is_active) VALUES (?, ?, ?, ?, ?, 1)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), platform = VALUES(platform), device_id = VALUES(device_id), is_active = 1, fail_count = 0`,
      [userId, token, sha256(token), platform, deviceId ?? null],
    );
  }
  async deactivateDeviceToken(userId: number, token: string): Promise<void> {
    await this.db('device_tokens').where({ user_id: userId, token_hash: sha256(token) }).update({ is_active: 0 });
  }
  async saveWebPush(userId: number, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, ua?: string): Promise<void> {
    await this.db.raw(
      `INSERT INTO push_subscriptions (user_id, endpoint, endpoint_hash, p256dh, auth_key, user_agent) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth_key = VALUES(auth_key), fail_count = 0`,
      [userId, sub.endpoint, sha256(sub.endpoint), sub.keys.p256dh, sub.keys.auth, ua?.slice(0, 255) ?? null],
    );
  }

  async list(userId: number, page: number, perPage: number): Promise<{ items: unknown[]; total: number; unread: number }> {
    const [items, [{ total }], [{ unread }]] = await Promise.all([
      this.db('notifications').where({ user_id: userId }).orderBy('id', 'desc').limit(perPage).offset((page - 1) * perPage).select('id', 'type', 'title', 'body', 'link_url as linkUrl', 'is_read as isRead', 'created_at as createdAt'),
      this.db('notifications').where({ user_id: userId }).count({ total: '*' }),
      this.db('notifications').where({ user_id: userId, is_read: 0 }).count({ unread: '*' }),
    ]);
    return { items, total: Number(total), unread: Number(unread) };
  }
  async markRead(userId: number, id: number | 'all'): Promise<void> {
    const q = this.db('notifications').where({ user_id: userId, is_read: 0 });
    await (id === 'all' ? q : q.andWhere({ id })).update({ is_read: 1 });
  }
}
