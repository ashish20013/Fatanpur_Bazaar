import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ComplaintReason, ComplaintView, ComplaintWindow } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { openPhoto } from '../../common/utils/image';
import { isImage, sniffMime } from '../../common/utils/filetype';
import { signToken, verifyToken } from '../../common/utils/hash';
import { uuid } from '../../common/utils/ids';
import { formatInr, fromPaise, toPaise } from '../../common/utils/money';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';
import { WalletService } from '../wallet/wallet.service';

const TOKEN_TTL_SEC = 600;
const iso = (d: unknown): string => new Date(d as string).toISOString();

/**
 * v2 P8a (A42, C149) — a complaint after delivery. Only the order's customer, only for a DELIVERED order, only
 * within `complaint_window_min` of delivery (server clock), one per order, a photo always (re-encoded, private,
 * viewer-bound link). Customer care refunds to the wallet (never more than claimed, never more than paid and not
 * yet refunded) or rejects with a reason. A shop's share of a refund comes off its ledger (ADJUST, after
 * commission). Many complaints in 30 days → flagged for customer care (not blocked: A42 abuse guard).
 */
@Injectable()
export class ComplaintsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly wallet: WalletService,
  ) {}

  private async ownOrder(user: AuthUser, no: string): Promise<Record<string, unknown>> {
    const o = await this.db('orders').where({ order_number: no, customer_id: user.id }).first('id', 'order_number', 'status', 'delivered_at', 'customer_id', 'order_type');
    if (!o) throw notFound();
    return o;
  }

  async window(user: AuthUser, no: string): Promise<ComplaintWindow> {
    const o = await this.ownOrder(user, no);
    const c = await this.db('order_complaints').where({ order_id: o.id }).first('id');
    const complaint = c ? (await this.views({ id: Number(c.id) }, user))[0]! : null;
    if (o.status !== 'DELIVERED' || !o.delivered_at || o.order_type === 'SERVICE') return { open: false, closesAt: null, complaint };
    const min = await this.settings.int('complaint_window_min', 3);
    const closes = new Date(new Date(o.delivered_at as string).getTime() + min * 60_000);
    return { open: !complaint && closes.getTime() > Date.now(), closesAt: closes.toISOString(), complaint };
  }

  async create(user: AuthUser, no: string, input: { reason: ComplaintReason; note?: string; items: { orderItemId: number; quantity: number }[] }, photo: Buffer): Promise<ComplaintView> {
    const w = await this.window(user, no);
    if (w.complaint) throw conflict('इस ऑर्डर की शिकायत पहले से दर्ज है', undefined, 'A complaint for this order already exists');
    if (!w.open) throw new AppError('BUSINESS_RULE', { reason: 'शिकायत का समय निकल गया — कस्टमर केयर से चैट करें' });
    const mime = sniffMime(photo);
    if (!mime || !isImage(mime)) throw new AppError('UNSUPPORTED_FILE');
    const out = await openPhoto(photo).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    const o = await this.ownOrder(user, no);
    const rows = (await this.db('order_items').where({ order_id: o.id, is_removed: 0 }).whereIn('id', input.items.map((i) => i.orderItemId)).select('id', 'quantity', 'final_quantity', 'line_total', 'final_line_total')) as Record<string, unknown>[];
    let claimed = 0;
    const lines = input.items.map((i) => {
      const r = rows.find((x) => Number(x.id) === i.orderItemId);
      if (!r) throw new AppError('VALIDATION_FAILED', {}, { field: 'items' });
      const have = Number(r.final_quantity ?? r.quantity);
      if (i.quantity < 1 || i.quantity > have) throw new AppError('BUSINESS_RULE', { reason: 'जितना मिला था उससे ज़्यादा की शिकायत नहीं हो सकती' });
      const line = toPaise((r.final_line_total ?? r.line_total) as string);
      const amount = Math.round((line * i.quantity) / have);
      claimed += amount;
      return { order_item_id: i.orderItemId, quantity: i.quantity, amount: fromPaise(amount) };
    });
    await mkdir(join(this.env.STORAGE_PATH, 'private', 'complaints', String(user.id)), { recursive: true, mode: 0o700 });
    const rel = `private/complaints/${user.id}/${uuid()}.jpg`;
    await writeFile(join(this.env.STORAGE_PATH, rel), out, { mode: 0o600 });
    const max = await this.settings.int('complaint_max_per_month', 3);
    const id = await this.db.transaction(async (trx) => {
      const [{ n }] = (await trx('order_complaints').where({ customer_id: user.id }).whereRaw('created_at >= NOW() - INTERVAL 30 DAY').count({ n: '*' })) as { n: number }[];
      const flagged = Number(n) + 1 > max;
      let cid: number;
      try {
        [cid] = await trx('order_complaints').insert({ order_id: o.id, customer_id: user.id, reason: input.reason, note: input.note?.trim().slice(0, 500) || null, photo_path: rel, claimed_amount: fromPaise(claimed), is_flagged: flagged ? 1 : 0 });
      } catch (e) {
        if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw conflict('इस ऑर्डर की शिकायत पहले से दर्ज है', undefined, 'A complaint for this order already exists');
        throw e;
      }
      await trx('order_complaint_items').insert(lines.map((l) => ({ ...l, complaint_id: cid })));
      return Number(cid);
    });
    await this.notify.sendToPermission('support.manage', { type: 'complaint.new', title: `नई शिकायत ${no}`, body: `${formatInr(claimed)} · फ़ोटो के साथ`, linkUrl: '/admin/complaints', channels: ['IN_APP', 'PUSH'], dedupeKey: `complaint:${id}` });
    return (await this.views({ id }, user))[0]!;
  }

  async views(f: { id?: number; status?: string; page?: number }, viewer: AuthUser, staff = false): Promise<ComplaintView[]> {
    const q = this.db('order_complaints as c').join('orders as o', 'o.id', 'c.order_id').join('users as u', 'u.id', 'c.customer_id').orderBy('c.id', 'desc').limit(50).offset(((f.page ?? 1) - 1) * 50)
      .select('c.*', 'o.order_number', 'u.name as customer_name')
      .select(this.db.raw('(SELECT COUNT(*) FROM order_complaints x WHERE x.customer_id = c.customer_id AND x.created_at >= NOW() - INTERVAL 30 DAY) AS month_count'));
    if (f.id) q.where('c.id', f.id);
    if (f.status) q.where('c.status', f.status);
    const rows = (await q) as Record<string, unknown>[];
    const items = rows.length
      ? ((await this.db('order_complaint_items as ci').join('order_items as oi', 'oi.id', 'ci.order_item_id').whereIn('ci.complaint_id', rows.map((r) => Number(r.id))).select('ci.complaint_id', 'ci.order_item_id', 'ci.quantity', 'ci.amount', this.db.raw('COALESCE(oi.product_name_hi, oi.product_name) AS name'))) as Record<string, unknown>[])
      : [];
    return rows.map((r) => ({
      id: Number(r.id),
      orderNumber: String(r.order_number),
      reason: r.reason as ComplaintReason,
      note: (r.note as string | null) ?? null,
      status: r.status as ComplaintView['status'],
      claimedAmount: String(r.claimed_amount),
      refundAmount: (r.refund_amount as string | null) ?? null,
      resolutionNote: (r.resolution_note as string | null) ?? null,
      createdAt: iso(r.created_at),
      resolvedAt: r.resolved_at ? iso(r.resolved_at) : null,
      items: items.filter((i) => Number(i.complaint_id) === Number(r.id)).map((i) => ({ orderItemId: Number(i.order_item_id), name: String(i.name), quantity: Number(i.quantity), amount: String(i.amount) })),
      photoUrl: `/v1/files/complaints/${signToken({ cid: Number(r.id), uid: viewer.id, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC }, this.env.APP_SECRET)}`,
      ...(staff ? { customerName: (r.customer_name as string | null) ?? null, flagged: Number(r.is_flagged) === 1, monthCount: Number(r.month_count) } : {}),
    }));
  }

  async resolve(id: number, action: 'REFUND' | 'REJECT', amountInput: string | undefined, note: string | undefined, actor: AuthUser, ip: string): Promise<ComplaintView> {
    const res = await this.db.transaction(async (trx) => {
      const c = await trx('order_complaints').where({ id }).forUpdate().first();
      if (!c) throw notFound();
      if (c.status !== 'OPEN') throw conflict('यह शिकायत पहले ही निपट चुकी है', undefined, 'This complaint is already resolved');
      const o = await trx('orders').where({ id: c.order_id }).first('order_number', 'customer_id');
      if (action === 'REJECT') {
        if ((note ?? '').trim().length < 3) throw new AppError('VALIDATION_FAILED', {}, { field: 'note' });
        await trx('order_complaints').where({ id }).update({ status: 'REJECTED', resolution_note: note!.trim().slice(0, 255), resolved_by: actor.id, resolved_at: trx.fn.now() });
        await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'complaint.reject', entityType: 'order', entityId: o.order_number, reason: note, ip }, trx);
        await this.notify.send({ userId: Number(c.customer_id), type: 'complaint.rejected', title: 'शिकायत पर फ़ैसला', body: `${o.order_number}: ${note!.trim().slice(0, 200)}`, linkUrl: `/mera/order/${o.order_number}`, channels: ['IN_APP', 'PUSH'] }, trx);
        return { amount: 0 };
      }
      const claimed = toPaise(c.claimed_amount);
      const amount = amountInput ? toPaise(amountInput) : claimed;
      if (amount <= 0 || amount > claimed) throw new AppError('BUSINESS_RULE', { reason: `वापसी ₹1 से ${formatInr(claimed)} तक ही` });
      // never more than the customer actually paid and has not already been given back
      const pay = await trx('payments').where({ order_id: c.order_id }).forUpdate().first('status', 'amount', 'amount_final', 'refund_amount');
      const paid = pay && pay.status === 'PAID' ? toPaise(pay.amount_final ?? pay.amount) : 0;
      const room = paid - toPaise(pay?.refund_amount ?? 0);
      if (amount > room) throw new AppError('BUSINESS_RULE', { reason: `इस ऑर्डर का भुगतान ${formatInr(Math.max(0, room))} तक ही वापस हो सकता है` });
      await this.wallet.credit(trx, Number(c.customer_id), amount, 'ORDER_REFUND', o.order_number, `शिकायत #${id} — पैसा वापस`, actor.id);
      await trx('payments').where({ order_id: c.order_id }).update({ refund_amount: fromPaise(toPaise(pay!.refund_amount ?? 0) + amount) });
      await trx('order_complaints').where({ id }).update({ status: 'REFUNDED', refund_amount: fromPaise(amount), resolution_note: note?.trim().slice(0, 255) || null, resolved_by: actor.id, resolved_at: trx.fn.now() });
      // A shop's share comes off its ledger (after its commission) — one ADJUST per shop per order.
      const shares = (await trx('order_complaint_items as ci').join('order_items as oi', 'oi.id', 'ci.order_item_id').join('sellers as s', 's.id', 'oi.seller_id').where('ci.complaint_id', id).where('s.is_default', 0).whereNotNull('s.user_id')
        .groupBy('s.id', 's.commission_pct').select('s.id', 's.commission_pct').sum({ part: 'ci.amount' })) as { id: number; commission_pct: string; part: string }[];
      for (const sh of shares) {
        const part = Math.round((amount * toPaise(sh.part)) / claimed);
        const shopLoss = part - Math.round((part * Math.round(Number(sh.commission_pct) * 100)) / 10000);
        if (shopLoss > 0) await trx.raw('INSERT IGNORE INTO seller_ledger (seller_id, order_id, kind, gross, commission_pct, commission, net, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [sh.id, c.order_id, 'ADJUST', fromPaise(-part), Number(sh.commission_pct).toFixed(2), fromPaise(-(part - shopLoss)), fromPaise(-shopLoss), `शिकायत #${id} — वापसी`, actor.id]);
      }
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'complaint.refund', entityType: 'order', entityId: o.order_number, after: { complaintId: id, amount: fromPaise(amount) }, reason: note, ip }, trx);
      await this.notify.send({ userId: Number(c.customer_id), type: 'complaint.refunded', title: `${formatInr(amount)} वापस मिले`, body: `${o.order_number} की शिकायत पर ${formatInr(amount)} आपके वॉलेट में।`, linkUrl: `/mera/order/${o.order_number}`, channels: ['IN_APP', 'PUSH'] }, trx);
      return { amount };
    });
    void res;
    return (await this.views({ id }, actor, true))[0]!;
  }

  async serve(token: string, viewer: AuthUser | undefined, ip: string): Promise<{ buf: Buffer; name: string }> {
    const data = verifyToken<{ cid: number; uid: number; exp: number }>(token, this.env.APP_SECRET);
    if (!data || typeof data.cid !== 'number' || typeof data.exp !== 'number' || data.exp < Math.floor(Date.now() / 1000)) throw new AppError('FORBIDDEN');
    if (!viewer || viewer.id !== data.uid) throw new AppError('FORBIDDEN');
    const c = await this.db('order_complaints').where({ id: data.cid }).first('id', 'customer_id', 'photo_path');
    if (!c) throw notFound();
    if (!(Number(c.customer_id) === viewer.id || isGlobalAdmin(viewer) || viewer.permissions.has('support.manage'))) throw new AppError('FORBIDDEN');
    const buf = await readFile(join(this.env.STORAGE_PATH, c.photo_path));
    if (Number(c.customer_id) !== viewer.id) await this.audit.log({ actorId: viewer.id, actorRole: viewer.role, action: 'complaint.photo_view', entityType: 'complaint', entityId: c.id, ip });
    return { buf, name: `shikayat-${c.id}.jpg` };
  }
}
