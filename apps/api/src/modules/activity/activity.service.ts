import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { Log } from '../../common/logger';
import { maskEmail } from '@fb/shared-types';
import { dbJson } from '../../common/utils/json';
import { maskPhone, normalizePhone } from '../../common/utils/phone';

export interface ActivityEntry {
  actorId: number | null;
  actorRole: string | null;
  method: string;
  route: string;
  path: string;
  status: number;
  durationMs: number;
  platform: string | null;
  ip: string | null;
  userAgent: string | null;
  body: unknown;
}

export interface ActivityFilter {
  from?: string; // YYYY-MM-DD (IST)
  to?: string; // YYYY-MM-DD (IST), inclusive
  actorId?: number;
  phone?: string;
  role?: string;
  method?: string;
  route?: string; // substring of the route pattern
  status?: '2xx' | '4xx' | '5xx';
}

/** Bodies bigger than this are replaced by their key list — the log is a trail, not a backup. */
const MAX_BODY_BYTES = 2048;
const MAX_STRING = 200;

// Dropped entirely. Exact key names, case-insensitive — `couponCode`, `referralCode`, `employee_code`
// are useful in a trail and are kept; a bare `code`/`otp`/`token` never is.
const SECRET_KEY =
  /^(otp|code|pin|cvv|password|secret|token|access_?token|refresh_?token|id_?token|fcm_?token|device_?token|delivery_?otp|completion_?otp|account_?(no|number)|bank_?account(_?(no|number))?|aadhaa?r(_?(no|number))?|pan(_?(no|number))?|signature|utr_?screenshot)$/i;
const PHONE_KEY = /phone|mobile/i;
const EMAIL_KEY = /email|^to$/i;

/** Strip secrets, mask phones, shorten long strings (base64 photos, long notes). */
export function scrubBody(v: unknown, depth = 0): unknown {
  if (v === null || v === undefined) return v ?? null;
  if (typeof v === 'string') return v.length > MAX_STRING ? `${v.slice(0, MAX_STRING)}…(${v.length})` : v;
  if (typeof v !== 'object') return v;
  if (depth > 4) return '…';
  if (Array.isArray(v)) {
    const head = v.slice(0, 20).map((x) => scrubBody(x, depth + 1));
    return v.length > 20 ? [...head, `…+${v.length - 20}`] : head;
  }
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (SECRET_KEY.test(k)) continue;
    if (PHONE_KEY.test(k) && (typeof val === 'string' || typeof val === 'number')) {
      out[k] = maskPhone(normalizePhone(String(val)) ?? String(val));
      continue;
    }
    out[k] = EMAIL_KEY.test(k) && typeof val === 'string' && val.includes('@') ? maskEmail(val) : scrubBody(val, depth + 1);
  }
  return out;
}

/** JSON for the body column: scrubbed, capped, null when there is nothing worth keeping. */
export function bodyJson(body: unknown): string | null {
  if (body === null || body === undefined) return null;
  if (typeof body === 'object' && !Array.isArray(body) && Object.keys(body as object).length === 0) return null;
  const clean = scrubBody(body);
  const s = dbJson(clean);
  if (Buffer.byteLength(s) <= MAX_BODY_BYTES) return s;
  const keys = clean && typeof clean === 'object' && !Array.isArray(clean) ? Object.keys(clean) : [];
  return dbJson({ _truncated: true, keys });
}

/**
 * Activity trail (P2.3). Written for every write request by anyone; read only by the GLOBAL admin.
 *
 * Writes are fire-and-forget *after* the response has gone: a slow or failed log insert must never
 * slow down or fail a customer's order. In-flight writes are tracked so a shutdown (and the tests)
 * can wait for them.
 */
@Injectable()
export class ActivityService implements OnModuleDestroy {
  private readonly inflight = new Set<Promise<void>>();

  constructor(@Inject(KNEX) private readonly db: Knex) {}

  record(e: ActivityEntry): void {
    const row = {
      actor_id: e.actorId,
      actor_role: e.actorRole?.slice(0, 20) ?? null,
      method: e.method.slice(0, 7),
      route: e.route.slice(0, 160),
      path: e.path.slice(0, 255),
      status: Math.max(0, Math.min(999, e.status)),
      duration_ms: Math.max(0, Math.round(e.durationMs)),
      platform: e.platform?.slice(0, 20) ?? null,
      ip_address: e.ip?.slice(0, 45) ?? null,
      user_agent: e.userAgent?.slice(0, 255) ?? null,
      body_json: bodyJson(e.body),
    };
    const p: Promise<void> = this.db('activity_logs')
      .insert(row)
      .then(() => undefined)
      .catch((err: unknown) => Log.error('activity.write_failed', { route: row.route, err: String(err) }))
      .finally(() => this.inflight.delete(p));
    this.inflight.add(p);
  }

  /** Wait for pending writes (shutdown, tests). */
  async drain(): Promise<void> {
    while (this.inflight.size) await Promise.all([...this.inflight]);
  }

  async onModuleDestroy(): Promise<void> {
    await this.drain();
  }

  async search(f: ActivityFilter, page: number, perPage: number): Promise<{ items: unknown[]; total: number }> {
    const base = this.db('activity_logs as l');
    if (f.from) base.where('l.created_at', '>=', `${f.from} 00:00:00`);
    if (f.to) base.where('l.created_at', '<', this.db.raw('DATE_ADD(?, INTERVAL 1 DAY)', [f.to]));
    if (f.actorId) base.where('l.actor_id', f.actorId);
    if (f.phone) {
      const ids = await this.actorIdsByPhone(f.phone);
      if (!ids.length) return { items: [], total: 0 };
      base.whereIn('l.actor_id', ids);
    }
    if (f.role) base.where('l.actor_role', f.role);
    if (f.method) base.where('l.method', f.method);
    if (f.route) base.where('l.route', 'like', `%${f.route.replace(/[%_\\]/g, '\\$&')}%`);
    if (f.status === '2xx') base.whereBetween('l.status', [200, 399]);
    if (f.status === '4xx') base.whereBetween('l.status', [400, 499]);
    if (f.status === '5xx') base.where('l.status', '>=', 500);
    const [{ total }] = (await base.clone().count({ total: '*' })) as { total: number }[];
    const rows = (await base
      .clone()
      .leftJoin('users as u', 'u.id', 'l.actor_id')
      .orderBy('l.id', 'desc')
      .limit(perPage)
      .offset((page - 1) * perPage)
      .select(
        'l.id',
        'l.actor_id as actorId',
        'l.actor_role as actorRole',
        'u.name as actor',
        'u.phone as actorPhone',
        'l.method',
        'l.route',
        'l.path',
        'l.status',
        'l.duration_ms as durationMs',
        'l.platform',
        'l.ip_address as ip',
        'l.user_agent as userAgent',
        'l.body_json as body',
        'l.created_at as createdAt',
      )) as Array<Record<string, unknown>>;
    const items = rows.map((r) => ({ ...r, actorPhone: r.actorPhone ? maskPhone(String(r.actorPhone)) : null, body: parseJson(r.body) }));
    return { items, total: Number(total) };
  }

  /** Users whose phone ends with the digits typed (4+ digits — a full number or its last digits). */
  async actorIdsByPhone(input: string): Promise<number[]> {
    const digits = input.replace(/\D/g, '').slice(-10);
    if (digits.length < 4) return [];
    const rows = (await this.db('users').where('phone', 'like', `%${digits}`).limit(50).select('id')) as Array<{ id: number }>;
    return rows.map((r) => r.id);
  }

  /** Cleanup cron: delete rows older than the retention window, in bounded batches. */
  async purge(retentionDays: number): Promise<number> {
    const days = Math.max(30, Math.min(730, Math.trunc(retentionDays) || 180));
    const r = (await this.db.raw('DELETE FROM activity_logs WHERE created_at < NOW() - INTERVAL ? DAY LIMIT 20000', [days])) as [{ affectedRows: number }];
    return r[0].affectedRows;
  }
}

function parseJson(v: unknown): unknown {
  if (typeof v !== 'string') return v ?? null;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}
