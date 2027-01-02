import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { istDate } from '../../common/utils/time';
import { Log } from '../../common/logger';
import { CronService } from '../jobs/cron.service';

export type EscalationKind = 'ORDER_RIDER' | 'SELLER_PACK' | 'WORKER_ACCEPT' | 'RIDE' | 'BULK_CONTACT' | 'WORK_REPLY' | 'MED_STORE' | 'CARE_ACCEPT' | 'CARE_GO' | 'CARE_REPORT' | 'CHAT_REPLY' | 'MED_RIDER';
export const ESCALATION_KINDS: EscalationKind[] = ['ORDER_RIDER', 'SELLER_PACK', 'WORKER_ACCEPT', 'RIDE', 'BULK_CONTACT', 'WORK_REPLY', 'MED_STORE', 'CARE_ACCEPT', 'CARE_GO', 'CARE_REPORT', 'CHAT_REPLY', 'MED_RIDER'];

type OpenRow = { id: number; kind: EscalationKind; ref_id: number; opened_at: Date | string };

/**
 * v2 P9c (C155, owner 22 Dec) — the escalation record. Whoever escalates (order waiting for a rider, shop not
 * packing, worker not accepting, ride) calls `open`; whoever ends the wait calls `resolve`. A minute sweep closes
 * whatever slipped past a direct call (an order cancelled from some other screen), reading the real state, so
 * the chart never keeps a stale "open" row. Recording never blocks the business action: failures are logged only.
 */
@Injectable()
export class EscalationsService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'escalations:sweep', schedule: { every: true }, run: () => this.sweep() });
  }

  /** Idempotent: a second open for the same thing while one is open is ignored (unique open slot). */
  async open(kind: EscalationKind, ref: { type: string; id: number; label: string }, cause: string, waitingSince: Date | string | null): Promise<void> {
    try {
      const since = waitingSince ? new Date(waitingSince) : new Date();
      const wait = Math.max(0, Math.round((Date.now() - since.getTime()) / 1000));
      await this.db.raw(
        'INSERT IGNORE INTO escalations (kind, ref_type, ref_id, ref_label, cause, waiting_since, wait_sec, open_slot) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
        [kind, ref.type, ref.id, ref.label.slice(0, 60), cause.slice(0, 40), since, wait],
      );
    } catch (e) {
      Log.warn('escalation.open_failed', { kind, ref: ref.label, err: String(e) });
    }
  }

  async resolve(kind: EscalationKind, refId: number, resolution: string, by: number | null = null, at?: Date | string | null): Promise<void> {
    try {
      const when = at ? new Date(at) : new Date();
      await this.db('escalations')
        .where({ kind, ref_id: refId, open_slot: 1 })
        .update({
          open_slot: null,
          resolved_at: when,
          resolution: resolution.slice(0, 40),
          resolved_by: by,
          resolve_sec: this.db.raw('GREATEST(0, TIMESTAMPDIFF(SECOND, opened_at, ?))', [when]),
        });
    } catch (e) {
      Log.warn('escalation.resolve_failed', { kind, refId, err: String(e) });
    }
  }

  /** Close open rows whose thing is no longer waiting — from the real state, with the real time. */
  async sweep(): Promise<string> {
    const open = (await this.db('escalations').where({ open_slot: 1 }).limit(200).select('id', 'kind', 'ref_id', 'opened_at')) as OpenRow[];
    let closed = 0;
    for (const e of open) {
      const done = await this.finished(e);
      if (done) {
        await this.resolve(e.kind, e.ref_id, done.how, null, done.at ?? new Date());
        closed++;
      }
    }
    return `closed ${closed}`;
  }

  private async finished(e: OpenRow): Promise<{ how: string; at: Date | string | null } | null> {
    if (e.kind === 'ORDER_RIDER') {
      const o = await this.db('orders').where({ id: e.ref_id }).first('status', 'cancelled_at', 'assigned_at', 'delivered_at');
      if (!o) return { how: 'GONE', at: null };
      if (['CANCELLED', 'REJECTED', 'PAYMENT_FAILED'].includes(String(o.status))) return { how: 'CANCELLED', at: o.cancelled_at };
      const a = await this.db('delivery_assignments').where({ order_id: e.ref_id }).whereNotIn('status', ['CANCELLED', 'REJECTED']).orderBy('id', 'desc').first('accepted_at', 'offered_at');
      if (a) return { how: 'ASSIGNED', at: a.accepted_at ?? a.offered_at };
      if (['DELIVERED', 'COMPLETED'].includes(String(o.status))) return { how: 'DELIVERED', at: o.delivered_at };
      return null;
    }
    if (e.kind === 'SELLER_PACK') {
      const t = await this.db('order_seller_tasks').where({ id: e.ref_id }).first('status', 'accepted_at', 'ready_at', 'cancelled_at');
      if (!t) return { how: 'GONE', at: null };
      if (t.status === 'CANCELLED') return { how: 'CANCELLED', at: t.cancelled_at };
      if (t.status !== 'NEW') return { how: 'STARTED', at: t.accepted_at ?? t.ready_at };
      return null;
    }
    if (e.kind === 'WORKER_ACCEPT') {
      const o = await this.db('orders').where({ id: e.ref_id }).first('status', 'cancelled_at');
      if (!o) return { how: 'GONE', at: null };
      if (['CANCELLED', 'REJECTED', 'PAYMENT_FAILED'].includes(String(o.status))) return { how: 'CANCELLED', at: o.cancelled_at };
      const a = await this.db('delivery_assignments').where({ order_id: e.ref_id }).whereIn('status', ['OFFERED', 'ACCEPTED', 'PICKED_UP', 'DELIVERED']).orderBy('id', 'desc').first('accepted_at', 'offered_at');
      if (a) return { how: 'ACCEPTED', at: a.accepted_at ?? a.offered_at };
      return null;
    }
    if (e.kind === 'BULK_CONTACT') {
      const b = await this.db('bulk_requests').where({ id: e.ref_id }).first('status', 'contacted_at', 'cancelled_at');
      if (!b) return { how: 'GONE', at: null };
      if (b.status === 'NEW') return null;
      return b.contacted_at ? { how: 'CONTACTED', at: b.contacted_at } : { how: 'CANCELLED', at: b.cancelled_at };
    }
    if (e.kind === 'WORK_REPLY') {
      const d = await this.db('deals').where({ id: e.ref_id }).first('status', 'waiting_since', 'cancelled_at', 'updated_at');
      if (!d) return { how: 'GONE', at: null };
      if (d.status === 'TALK' && d.waiting_since) return null;
      return d.status === 'CANCELLED' ? { how: 'CANCELLED', at: d.cancelled_at } : { how: 'ANSWERED', at: d.updated_at };
    }
    if (e.kind === 'MED_STORE') {
      const m = await this.db('med_orders').where({ id: e.ref_id }).first('status', 'cancelled_at', 'accepted_at', 'updated_at');
      if (!m) return { how: 'GONE', at: null };
      if (m.status === 'OPEN' || m.status === 'PLACED') return null;
      return m.status === 'CANCELLED' ? { how: 'CANCELLED', at: m.cancelled_at } : { how: 'ACCEPTED', at: m.accepted_at ?? m.updated_at };
    }
    if (e.kind === 'MED_RIDER') {
      const t = await this.db('med_trips').where({ id: e.ref_id }).first('status', 'taken_at', 'done_at');
      if (!t) return { how: 'GONE', at: null };
      if (t.status === 'SEARCHING') return null;
      return t.status === 'CANCELLED' ? { how: 'CANCELLED', at: t.done_at } : { how: 'ACCEPTED', at: t.taken_at };
    }
    if (e.kind === 'CARE_ACCEPT' || e.kind === 'CARE_GO' || e.kind === 'CARE_REPORT') {
      const b = await this.db('care_bookings').where({ id: e.ref_id }).first('status', 'cancelled_at', 'accepted_at', 'coming_at', 'done_at', 'reported_at');
      if (!b) return { how: 'GONE', at: null };
      if (b.status === 'CANCELLED') return { how: 'CANCELLED', at: b.cancelled_at };
      const at = e.kind === 'CARE_ACCEPT' ? b.accepted_at : e.kind === 'CARE_GO' ? (b.coming_at ?? b.done_at) : b.reported_at;
      return at ? { how: 'DONE', at } : null;
    }
    if (e.kind === 'CHAT_REPLY') {
      const c = await this.db('conversations').where({ id: e.ref_id }).first('waiting_since');
      return c?.waiting_since ? null : { how: 'ANSWERED', at: null };
    }
    if (e.kind === 'RIDE') {
      const r = await this.db('rides').where({ id: e.ref_id }).first('status', 'accepted_at', 'cancelled_at', 'updated_at');
      if (!r) return { how: 'GONE', at: null };
      if (r.status === 'SEARCHING') return null;
      if (['CANCELLED', 'EXPIRED'].includes(String(r.status))) return { how: 'CANCELLED', at: r.cancelled_at ?? r.updated_at };
      return { how: 'ACCEPTED', at: r.accepted_at ?? r.updated_at };
    }
    return null;
  }

  // ── admin: list + chart data ──
  async list(open: boolean, kind: EscalationKind | undefined, page: number, perPage: number): Promise<{ items: unknown[]; total: number }> {
    const q = this.db('escalations');
    if (open) q.where({ open_slot: 1 });
    if (kind) q.where({ kind });
    const total = Number((await q.clone().count({ n: '*' }).first())?.n ?? 0);
    const rows = (await q
      .orderBy('opened_at', 'desc')
      .limit(perPage)
      .offset((page - 1) * perPage)
      .select('id', 'kind', 'ref_type', 'ref_id', 'ref_label', 'cause', 'waiting_since', 'opened_at', 'wait_sec', 'resolved_at', 'resolution', 'resolve_sec')) as Record<string, unknown>[];
    return {
      total,
      items: rows.map((r) => ({
        id: Number(r.id),
        kind: r.kind,
        refType: r.ref_type,
        refId: Number(r.ref_id),
        refLabel: r.ref_label,
        cause: r.cause,
        waitingSince: r.waiting_since,
        openedAt: r.opened_at,
        waitSec: Number(r.wait_sec),
        resolvedAt: r.resolved_at ?? null,
        resolution: r.resolution ?? null,
        resolveSec: r.resolve_sec === null ? null : Number(r.resolve_sec),
      })),
    };
  }

  /** Per day (IST) per kind for the last `days` days + per-kind totals and causes. */
  async stats(days: number): Promise<unknown> {
    const from = istDate(new Date(Date.now() - (days - 1) * 86_400_000));
    const byDay = (await this.db('escalations')
      .where('opened_at', '>=', `${from} 00:00:00`)
      .groupByRaw('DATE(opened_at), kind')
      .select(this.db.raw('DATE(opened_at) AS d'), 'kind', this.db.raw('COUNT(*) AS n'))) as { d: string | Date; kind: EscalationKind; n: number }[];
    const totals = (await this.db('escalations')
      .where('opened_at', '>=', `${from} 00:00:00`)
      .groupBy('kind')
      .select(
        'kind',
        this.db.raw('COUNT(*) AS n'),
        this.db.raw('SUM(open_slot = 1) AS open_n'),
        this.db.raw('ROUND(AVG(wait_sec)) AS avg_wait'),
        this.db.raw('ROUND(AVG(resolve_sec)) AS avg_resolve'),
      )) as { kind: EscalationKind; n: number; open_n: number | null; avg_wait: number | null; avg_resolve: number | null }[];
    const causes = (await this.db('escalations')
      .where('opened_at', '>=', `${from} 00:00:00`)
      .groupBy('kind', 'cause')
      .orderBy('n', 'desc')
      .select('kind', 'cause', this.db.raw('COUNT(*) AS n'))) as { kind: string; cause: string; n: number }[];
    const series: { date: string; counts: Record<EscalationKind, number> }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = istDate(new Date(Date.now() - i * 86_400_000));
      const counts = Object.fromEntries(ESCALATION_KINDS.map((k) => [k, 0])) as Record<EscalationKind, number>;
      for (const r of byDay) if ((typeof r.d === 'string' ? r.d.slice(0, 10) : istDate(r.d)) === date) counts[r.kind] = Number(r.n);
      series.push({ date, counts });
    }
    return {
      days,
      series,
      kinds: ESCALATION_KINDS.map((k) => {
        const t = totals.find((x) => x.kind === k);
        return { kind: k, count: Number(t?.n ?? 0), open: Number(t?.open_n ?? 0), avgWaitSec: t?.avg_wait === null || t?.avg_wait === undefined ? null : Number(t.avg_wait), avgResolveSec: t?.avg_resolve === null || t?.avg_resolve === undefined ? null : Number(t.avg_resolve) };
      }),
      causes: causes.map((c) => ({ kind: c.kind, cause: c.cause, count: Number(c.n) })),
    };
  }
}
