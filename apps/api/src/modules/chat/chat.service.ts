import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { isActiveStatus, type ChatKind, type ChatListItem, type ChatView, type OrderStatus, type SupportMessage, type SupportThreadRow } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { conflict, notFound, rule } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { SettingsService } from '../settings/settings.service';
import { NotificationService } from '../notifications/notification.service';
import { AuditService } from '../audit/audit.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { CronService } from '../jobs/cron.service';
import { PresenceService } from './presence.service';

const MAX_LEN = 1000;
const PAGE = 40;
type Side = 'USER' | 'PARTNER' | 'STAFF' | 'SYSTEM';

/** Plain text only: no control or direction characters, collapsed blank lines, trimmed, capped. */
export function cleanBody(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_LEN);
}

export type ConvRow = {
  id: number;
  kind: ChatKind;
  user_id: number;
  partner_id: number | null;
  order_id: number | null;
  seller_id: number | null;
  assignment_id: number | null;
  /** v2 P10c — RIDE conversations */
  ride_id?: number | null;
  /** v2 P14d — DEAL conversations */
  deal_id?: number | null;
  /** v2 P14g — MED conversations: customer ↔ the store bringing his medicine */
  med_order_id?: number | null;
  /** v2 P14h — CARE conversations: customer ↔ test centre */
  care_booking_id?: number | null;
  status: 'OPEN' | 'CLOSED';
  assigned_to: number | null;
  unread_user: number;
  unread_other: number;
};

/** Who I am in this conversation. STAFF = customer care (support.manage) in a SUPPORT conversation. */
export type Seat = 'USER' | 'PARTNER' | 'STAFF';

export const isSupportStaff = (u: AuthUser): boolean => (u.role === 'ADMIN' || u.role === 'SUPERVISOR') && (u.isGlobalAdmin || u.permissions.has('support.manage'));

/**
 * v2 P6a-2 — every allowed conversation, one rule book (owner 19 Dec, C129–C135):
 *   customer / seller / rider / worker ↔ customer care (SUPPORT, any time; customer care can reach anyone),
 *   rider ↔ customer (ORDER_RIDER) only while that delivery/ride is on — either side may start;
 *   seller ↔ customer: never (customer care talks to the shop on the customer's behalf — C135);
 *   chat and calls only while the other side is online (Global Admin can allow offline chat);
 *   ✓ sent · ✓✓ delivered · blue ✓✓ read. No phone numbers anywhere.
 */
@Injectable()
export class ChatService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
    private readonly gateway: TrackingGateway,
    private readonly cron: CronService,
    private readonly presence: PresenceService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'chat:retention', schedule: { every: true }, run: async () => `${await this.purgeOld()} purged` });
  }

  async gate(): Promise<void> {
    if (!(await this.settings.feature('support_chat'))) throw notFound();
  }

  // ───────────── rules ─────────────

  seatOf(c: ConvRow, u: AuthUser): Seat | null {
    if (c.user_id === u.id) return 'USER';
    if (c.kind === 'SUPPORT') return isSupportStaff(u) ? 'STAFF' : null;
    if (c.partner_id === u.id) return 'PARTNER';
    return null;
  }

  /** Order conversations live only while the order (and, for the rider, his assignment) is on. */
  async isActive(c: ConvRow, trx: Knex | Knex.Transaction = this.db): Promise<boolean> {
    if (c.kind === 'SUPPORT') return true;
    if (c.kind === 'ORDER_SELLER') return false; // C135 — shop ↔ customer goes through customer care only
    if (c.kind === 'RIDE') {
      // v2 P10c (C164) — only while the ride is on, and only with the rider who has it now
      if (!c.ride_id) return false;
      const r = (await trx('rides').where({ id: c.ride_id }).first('status', 'rider_id')) as { status: string; rider_id: number | null } | undefined;
      return !!r && ['ACCEPTED', 'ARRIVED', 'STARTED'].includes(r.status) && Number(r.rider_id) === c.partner_id;
    }
    if (c.kind === 'DEAL') {
      const d = c.deal_id ? ((await trx('deals').where({ id: c.deal_id }).first('status')) as { status: string } | undefined) : undefined;
      return !!d && ['TALK', 'AGREED', 'PAID', 'STARTED'].includes(d.status);
    }
    if (c.kind === 'MED') {
      const m = c.med_order_id ? ((await trx('med_orders').where({ id: c.med_order_id }).first('status')) as { status: string } | undefined) : undefined;
      return !!m && ['PLACED', 'ACCEPTED', 'OUT'].includes(m.status);
    }
    if (c.kind === 'CARE') {
      const b = c.care_booking_id ? ((await trx('care_bookings').where({ id: c.care_booking_id }).first('status')) as { status: string } | undefined) : undefined;
      return !!b && ['BOOKED', 'ACCEPTED', 'COMING', 'DONE'].includes(b.status);
    }
    if (!c.order_id) return false;
    const o = (await trx('orders').where({ id: c.order_id }).first('status')) as { status: OrderStatus } | undefined;
    if (!o || !isActiveStatus(o.status)) return false;
    if (c.kind === 'ORDER_RIDER') {
      const a = (await trx('delivery_assignments').where({ id: c.assignment_id }).first('status', 'rider_id')) as { status: string; rider_id: number } | undefined;
      return !!a && ['ACCEPTED', 'PICKED_UP'].includes(a.status) && Number(a.rider_id) === c.partner_id;
    }
    return true;
  }

  private async peerOnline(c: ConvRow, seat: Seat): Promise<boolean> {
    if (c.kind === 'SUPPORT') return seat === 'USER' ? this.presence.supportOnline() : this.presence.isOnline(c.user_id);
    return this.presence.isOnline(seat === 'USER' ? Number(c.partner_id) : c.user_id);
  }

  /** Calls: customer ↔ customer care, customer care → anyone, rider ↔ customer (either side — C135). */
  static canStartCall(c: ConvRow, seat: Seat): boolean {
    void seat;
    return c.kind === 'SUPPORT' || c.kind === 'ORDER_RIDER' || c.kind === 'RIDE' || c.kind === 'DEAL' || c.kind === 'MED' || c.kind === 'CARE';
  }

  async state(c: ConvRow, seat: Seat): Promise<{ active: boolean; online: boolean; canSend: boolean; canCall: boolean; blocked: ChatView['blocked'] }> {
    const [active, online, offlineOk, callsOn] = await Promise.all([this.isActive(c), this.peerOnline(c, seat), this.settings.bool('chat_offline_send_enabled', false), this.settings.feature('voice_call')]);
    // a booking for later is talked over in hours, not seconds: the other side need not be online
    const canSend = active && (online || offlineOk || c.kind === 'DEAL' || c.kind === 'MED' || c.kind === 'CARE');
    return { active, online, canSend, canCall: callsOn && active && online && ChatService.canStartCall(c, seat), blocked: !active ? 'ORDER_OVER' : canSend ? null : 'OFFLINE' };
  }

  async load(id: number): Promise<ConvRow> {
    const c = (await this.db('conversations').where({ id }).first()) as ConvRow | undefined;
    if (!c) throw notFound();
    return { ...c, partner_id: c.partner_id === null ? null : Number(c.partner_id) };
  }

  /** Access check used by chat AND calls: a stranger gets 404. */
  async access(id: number, u: AuthUser): Promise<{ c: ConvRow; seat: Seat }> {
    const c = await this.load(id);
    const seat = this.seatOf(c, u);
    if (!seat) throw notFound();
    return { c, seat };
  }

  // ───────────── opening ─────────────

  /** The person's own customer-care conversation (made on first use). */
  async supportFor(userId: number, trx: Knex | Knex.Transaction = this.db): Promise<ConvRow> {
    await trx.raw("INSERT IGNORE INTO conversations (kind, ukey, user_id) VALUES ('SUPPORT', ?, ?)", [`S:${userId}`, userId]);
    return (await trx('conversations').where({ ukey: `S:${userId}` }).first()) as ConvRow;
  }

  /**
   * Rider ↔ customer of an active delivery: the rider (assigned, ACCEPTED/PICKED_UP) or the order's customer opens it —
   * either side may start (owner 19 Dec, C135). Anything else → 404 (no hint whether the order exists).
   */
  async openRiderChat(u: AuthUser, orderNumber: string): Promise<ChatView> {
    await this.gate();
    const o = (await this.db('orders').where({ order_number: orderNumber }).first('id', 'customer_id', 'status')) as { id: number; customer_id: number; status: OrderStatus } | undefined;
    if (!o || !isActiveStatus(o.status)) throw notFound();
    const q = this.db('delivery_assignments').where({ order_id: o.id }).whereIn('status', ['ACCEPTED', 'PICKED_UP']);
    if (u.role === 'DELIVERY_BOY') q.where({ rider_id: u.id });
    else if (Number(o.customer_id) !== u.id) throw notFound();
    const a = (await q.orderBy('id', 'desc').first('id', 'rider_id')) as { id: number; rider_id: number } | undefined;
    if (!a) throw notFound();
    const ukey = `OR:${a.id}`;
    await this.db.raw('INSERT IGNORE INTO conversations (kind, ukey, user_id, partner_id, order_id, assignment_id) VALUES (?, ?, ?, ?, ?, ?)', ['ORDER_RIDER', ukey, o.customer_id, a.rider_id, o.id, a.id]);
    const c = (await this.db('conversations').where({ ukey }).first('id')) as { id: number };
    return this.view(c.id, u, null);
  }

  /**
   * v2 P10c (C164) — rider ↔ customer of an active ride (ACCEPTED / ARRIVED / STARTED): either side opens it. A new
   * rider (after a give-back) gets a new conversation. Anyone else → 404.
   */
  async openRideChat(u: AuthUser, rideNumber: string): Promise<ChatView> {
    await this.gate();
    const r = (await this.db('rides').where({ ride_number: rideNumber }).first('id', 'customer_id', 'rider_id', 'status')) as { id: number; customer_id: number; rider_id: number | null; status: string } | undefined;
    if (!r || !r.rider_id || !['ACCEPTED', 'ARRIVED', 'STARTED'].includes(r.status)) throw notFound();
    if (Number(r.customer_id) !== u.id && Number(r.rider_id) !== u.id) throw notFound();
    const ukey = `RD:${r.id}:${r.rider_id}`;
    await this.db.raw('INSERT IGNORE INTO conversations (kind, ukey, user_id, partner_id, ride_id) VALUES (?, ?, ?, ?, ?)', ['RIDE', ukey, r.customer_id, r.rider_id, r.id]);
    const c = (await this.db('conversations').where({ ukey }).first('id')) as { id: number };
    return this.view(c.id, u, null);
  }

  /** v2 P14d (C192) — the talk of a deal, for its two people only. */
  async openDealChat(u: AuthUser, dealNumber: string): Promise<ChatView> {
    await this.gate();
    const d = (await this.db('deals').where({ deal_number: dealNumber }).first('id', 'customer_id', 'provider_id')) as { id: number; customer_id: number; provider_id: number } | undefined;
    if (!d || (Number(d.customer_id) !== u.id && Number(d.provider_id) !== u.id)) throw notFound();
    const ukey = `DL:${d.id}`;
    await this.db.raw('INSERT IGNORE INTO conversations (kind, ukey, user_id, partner_id, deal_id) VALUES (?, ?, ?, ?, ?)', ['DEAL', ukey, d.customer_id, d.provider_id, d.id]);
    const c = (await this.db('conversations').where({ ukey }).first('id')) as { id: number };
    return this.view(c.id, u, null);
  }

  /** v2 P14g (C206) — customer and store of a paid medicine order, until it is delivered. */
  async openMedChat(u: AuthUser, medNumber: string): Promise<ChatView> {
    await this.gate();
    const m = (await this.db('med_orders as m').join('sellers as s', 's.id', 'm.seller_id').where('m.med_number', medNumber).whereIn('m.status', ['PLACED', 'ACCEPTED', 'OUT']).first('m.id', 'm.customer_id', 's.user_id')) as { id: number; customer_id: number; user_id: number | null } | undefined;
    if (!m?.user_id || (Number(m.customer_id) !== u.id && Number(m.user_id) !== u.id)) throw notFound();
    const ukey = `MD:${m.id}`;
    await this.db.raw('INSERT IGNORE INTO conversations (kind, ukey, user_id, partner_id, med_order_id) VALUES (?, ?, ?, ?, ?)', ['MED', ukey, m.customer_id, m.user_id, m.id]);
    const c = (await this.db('conversations').where({ ukey }).first('id')) as { id: number };
    return this.view(c.id, u, null);
  }

  /** v2 P14h (C214) — customer and centre of a paid test booking, until the report is there. */
  async openCareChat(u: AuthUser, bookingNo: string): Promise<ChatView> {
    await this.gate();
    const b = (await this.db('care_bookings as b').join('sellers as s', 's.id', 'b.seller_id').where('b.booking_no', bookingNo).whereIn('b.status', ['BOOKED', 'ACCEPTED', 'COMING', 'DONE']).first('b.id', 'b.customer_id', 's.user_id')) as { id: number; customer_id: number; user_id: number | null } | undefined;
    if (!b?.user_id || (Number(b.customer_id) !== u.id && Number(b.user_id) !== u.id)) throw notFound();
    const ukey = `CB:${b.id}`;
    await this.db.raw('INSERT IGNORE INTO conversations (kind, ukey, user_id, partner_id, care_booking_id) VALUES (?, ?, ?, ?, ?)', ['CARE', ukey, b.customer_id, b.user_id, b.id]);
    const c = (await this.db('conversations').where({ ukey }).first('id')) as { id: number };
    return this.view(c.id, u, null);
  }

  /** Customer side: the conversations a seller or rider started for this order (to answer them). */
  async forOrderAsCustomer(u: AuthUser, orderNumber: string): Promise<ChatListItem[]> {
    await this.gate();
    const o = (await this.db('orders').where({ order_number: orderNumber, customer_id: u.id }).first('id')) as { id: number } | undefined;
    if (!o) throw notFound();
    const ids = (await this.db('conversations').where({ order_id: o.id, user_id: u.id }).pluck('id')) as number[];
    return (await this.list(u)).filter((x) => ids.includes(x.id));
  }

  // ───────────── reading ─────────────

  private static msg(r: Record<string, unknown>, mySides: Side[], staffView: boolean): SupportMessage {
    const created = r.created_at instanceof Date ? (r.created_at as Date).toISOString() : String(r.created_at);
    const mine = mySides.includes(r.side as Side);
    return {
      id: Number(r.id),
      side: r.side as Side,
      body: String(r.body),
      createdAt: created,
      mine,
      ...(mine ? { delivered: r.delivered_at !== null && r.delivered_at !== undefined, read: r.read_at !== null && r.read_at !== undefined } : {}),
      ...(staffView ? { senderName: (r.sender_name as string | null) ?? null } : {}),
    };
  }

  static sidesOf(seat: Seat): Side[] {
    return seat === 'USER' ? ['USER'] : seat === 'PARTNER' ? ['PARTNER'] : ['STAFF'];
  }

  private static incomingSides(c: ConvRow, seat: Seat): Side[] {
    if (seat === 'USER') return c.kind === 'SUPPORT' ? ['STAFF', 'SYSTEM'] : ['PARTNER', 'SYSTEM'];
    return ['USER'];
  }

  async peerName(c: ConvRow, seat: Seat): Promise<string> {
    if (seat === 'USER') {
      if (c.kind === 'SUPPORT') return 'कस्टमर केयर';
      if (c.kind === 'ORDER_SELLER') {
        const s = (await this.db('sellers').where({ id: c.seller_id }).first('name', 'name_hi')) as { name: string; name_hi: string | null } | undefined;
        return s?.name_hi ?? s?.name ?? 'दुकान';
      }
      if (c.kind === 'MED') {
        const s = (await this.db('sellers as s').join('med_orders as m', 'm.seller_id', 's.id').where('m.id', c.med_order_id ?? 0).first('s.name')) as { name: string } | undefined;
        return s?.name ?? 'मेडिकल स्टोर';
      }
      if (c.kind === 'CARE') {
        const s = (await this.db('sellers as s').join('care_bookings as b', 'b.seller_id', 's.id').where('b.id', c.care_booking_id ?? 0).first('s.name')) as { name: string } | undefined;
        return s?.name ?? 'जाँच केंद्र';
      }
      const r = (await this.db('users').where({ id: c.partner_id }).first('name')) as { name: string | null } | undefined;
      if (c.kind === 'CONSULT') return r?.name ?? 'डॉक्टर';
      // before a booking nobody learns more than the list shows: the first name (C195)
      const deal = c.kind === 'DEAL' ? ((await this.db('deals').where({ id: c.deal_id }).first('kind')) as { kind: string } | undefined) : undefined;
      if (deal?.kind === 'WORK') return r?.name?.trim().split(/\s+/)[0] ?? 'मिस्त्री';
      return r?.name ? `${deal ? r.name.trim().split(/\s+/)[0] : r.name} (राइडर)` : 'राइडर';
    }
    const r = (await this.db('users').where({ id: c.user_id }).first('name')) as { name: string | null } | undefined;
    return r?.name ?? 'ग्राहक';
  }

  async view(id: number, u: AuthUser, before: number | null): Promise<ChatView> {
    const { c, seat } = await this.access(id, u);
    const q = this.db('conversation_messages as m').leftJoin('users as su', 'su.id', 'm.sender_id').where('m.conversation_id', id);
    if (before) q.where('m.id', '<', before);
    const rows = (await q.orderBy('m.id', 'desc').limit(PAGE + 1).select('m.*', 'su.name as sender_name')) as Record<string, unknown>[];
    const hasMore = rows.length > PAGE;
    const messages = rows.slice(0, PAGE).reverse().map((r) => ChatService.msg(r, ChatService.sidesOf(seat), seat === 'STAFF'));
    if (!before) await this.ack(c, seat, null, true);
    const [st, peerName, order] = await Promise.all([
      this.state(c, seat),
      this.peerName(c, seat),
      c.order_id ? (this.db('orders').where({ id: c.order_id }).first('order_number') as Promise<{ order_number: string } | undefined>) : Promise.resolve(undefined),
    ]);
    return { id: c.id, kind: c.kind, orderNumber: order?.order_number ?? null, peerName, peerOnline: st.online, canSend: st.canSend, canCall: st.canCall, blocked: st.blocked, messages, hasMore };
  }

  /** Everything I am part of (not the customer-care hub — that is `staffList`). */
  async list(u: AuthUser): Promise<ChatListItem[]> {
    await this.gate();
    const rows = (await this.db('conversations')
      .where((w) => w.where('user_id', u.id).orWhere('partner_id', u.id))
      .whereNot('kind', 'ORDER_SELLER')
      .orderByRaw('last_message_at IS NULL, last_message_at DESC')
      .limit(50)) as ConvRow[];
    const out: ChatListItem[] = [];
    for (const raw of rows) {
      const c = { ...raw, partner_id: raw.partner_id === null ? null : Number(raw.partner_id) };
      const seat = this.seatOf(c, u) as Seat;
      const st = await this.state(c, seat);
      if (c.kind !== 'SUPPORT' && !st.active && !(raw as unknown as { last_message_at: unknown }).last_message_at) continue;
      const r = raw as unknown as { last_preview: string | null; last_message_at: Date | string | null };
      const order = c.order_id ? ((await this.db('orders').where({ id: c.order_id }).first('order_number')) as { order_number: string } | undefined) : undefined;
      out.push({
        id: c.id,
        kind: c.kind,
        orderNumber: order?.order_number ?? null,
        peerName: await this.peerName(c, seat),
        peerOnline: st.online,
        lastPreview: r.last_preview,
        lastMessageAt: r.last_message_at instanceof Date ? r.last_message_at.toISOString() : r.last_message_at,
        unread: seat === 'USER' ? Number(c.unread_user) : Number(c.unread_other),
        active: st.active,
      });
    }
    return out;
  }

  async unreadFor(u: AuthUser): Promise<{ unread: number }> {
    if (!(await this.settings.feature('support_chat'))) return { unread: 0 };
    const a = await this.db('conversations').where({ user_id: u.id }).sum({ n: 'unread_user' });
    const b = await this.db('conversations').where({ partner_id: u.id }).sum({ n: 'unread_other' });
    return { unread: Number(a[0]?.n ?? 0) + Number(b[0]?.n ?? 0) };
  }

  // ───────────── ticks ─────────────

  /** I received (and, when `read`, saw) the other side's messages up to `upTo` → ✓✓ / blue ✓✓ for them. */
  async ack(c: ConvRow, seat: Seat, upTo: number | null, read: boolean): Promise<void> {
    const sides = ChatService.incomingSides(c, seat);
    const base = (): Knex.QueryBuilder => {
      const q = this.db('conversation_messages').where({ conversation_id: c.id }).whereIn('side', sides);
      if (upTo) q.where('id', '<=', upTo);
      return q;
    };
    const d = await base().whereNull('delivered_at').update({ delivered_at: this.db.fn.now() });
    const r = read ? await base().whereNull('read_at').update({ read_at: this.db.fn.now(), delivered_at: this.db.raw('COALESCE(delivered_at, NOW())') }) : 0;
    if (read) await this.db('conversations').where({ id: c.id }).update(seat === 'USER' ? { unread_user: 0 } : { unread_other: 0 });
    if (!d && !r) return;
    const top = (await base().max({ m: 'id' }))[0]?.m as number | null;
    const payload = { conversationId: c.id, upTo: upTo ?? top, state: r ? 'read' : 'delivered' };
    // tell the writer(s)
    if (seat === 'USER') {
      if (c.kind === 'SUPPORT') this.gateway.emitChat(null, 'chat.receipt', payload);
      else this.gateway.emitChat(Number(c.partner_id), 'chat.receipt', payload);
    } else this.gateway.emitChat(c.user_id, 'chat.receipt', payload);
  }

  async ackById(id: number, u: AuthUser, upTo: number, read: boolean): Promise<void> {
    const { c, seat } = await this.access(id, u);
    await this.ack(c, seat, upTo, read);
  }

  // ───────────── writing ─────────────

  /** Same path for everybody; the seat decides the side, the rules decide whether it may go. */
  async send(id: number, u: AuthUser, raw: string): Promise<SupportMessage> {
    await this.gate();
    const body = cleanBody(raw);
    if (!body) throw rule('संदेश खाली है', undefined, 'The message is empty');
    const { c, seat } = await this.access(id, u);
    const st = await this.state(c, seat);
    if (!st.active) throw rule('यह ऑर्डर पूरा हो गया — अब बात कस्टमर केयर से करें', undefined, 'This order is over — talk to customer care now');
    if (!st.canSend) throw conflict('सामने वाला अभी ऑनलाइन नहीं है', undefined, 'The other side is not online right now');
    const side: Side = seat;
    const { row, first } = await this.db.transaction(async (trx) => {
      const cur = (await trx('conversations').where({ id: c.id }).forUpdate().first('unread_user', 'unread_other')) as { unread_user: number; unread_other: number };
      const [mid] = await trx('conversation_messages').insert({ conversation_id: c.id, sender_id: u.id, side, body });
      await trx('conversations')
        .where({ id: c.id })
        .update({
          status: 'OPEN',
          closed_at: null,
          closed_by: null,
          last_message_at: trx.fn.now(),
          last_preview: body.slice(0, 160),
          last_side: side,
          ...(seat === 'USER' ? { unread_other: trx.raw('unread_other + 1'), unread_user: 0 } : { unread_user: trx.raw('unread_user + 1'), unread_other: 0 }),
          ...(seat === 'STAFF' ? { assigned_to: trx.raw('COALESCE(assigned_to, ?)', [u.id]) } : {}),
        });
      const r = await trx('conversation_messages as m').leftJoin('users as su', 'su.id', 'm.sender_id').where('m.id', mid).first('m.*', 'su.name as sender_name');
      return { row: r as Record<string, unknown>, first: Number(seat === 'USER' ? cur.unread_other : cur.unread_user) === 0 };
    });
    const msgFor = (sides: Side[], staffView: boolean): SupportMessage => ChatService.msg(row, sides, staffView);
    const evt = (m: SupportMessage): Record<string, unknown> => ({ conversationId: c.id, kind: c.kind, userId: c.user_id, message: m });
    // to the other side, and to my own other devices
    if (seat === 'USER') {
      if (c.kind === 'SUPPORT') this.gateway.emitChat(null, 'chat.message', evt(msgFor(['STAFF'], true)));
      else this.gateway.emitChat(Number(c.partner_id), 'chat.message', evt(msgFor(['PARTNER'], false)));
      this.gateway.emitChat(c.user_id, 'chat.message', evt(msgFor(['USER'], false)));
    } else {
      this.gateway.emitChat(c.user_id, 'chat.message', evt(msgFor(['USER'], false)));
      if (seat === 'STAFF') this.gateway.emitChat(null, 'chat.message', evt(msgFor(['STAFF'], true)));
      else this.gateway.emitChat(u.id, 'chat.message', evt(msgFor(['PARTNER'], false)));
    }
    if (first) await this.alert(c, seat, body, Number(row.id));
    return msgFor(ChatService.sidesOf(seat), seat === 'STAFF');
  }

  /** One alert per waiting conversation, not one per line. */
  private async alert(c: ConvRow, seat: Seat, body: string, msgId: number): Promise<void> {
    const dedupeKey = `chat:${c.id}:${msgId}`;
    if (seat === 'USER' && c.kind === 'SUPPORT') {
      const who = (await this.db('users').where({ id: c.user_id }).first('name')) as { name: string | null } | undefined;
      await this.notify.sendToPermission('support.manage', { type: 'support.new', title: 'नया चैट संदेश', body: `${who?.name ?? 'ग्राहक'}: ${body.slice(0, 80)}`, linkUrl: `/admin/support?t=${c.id}`, channels: ['IN_APP', 'PUSH'], dedupeKey });
      return;
    }
    const to = seat === 'USER' ? Number(c.partner_id) : c.user_id;
    const title = seat === 'STAFF' ? 'कस्टमर केयर का जवाब' : 'नया संदेश';
    const deal = c.kind === 'DEAL' ? ((await this.db('deals').where({ id: c.deal_id }).first('deal_number', 'kind')) as { deal_number: string; kind: string }) : null;
    const med = c.kind === 'MED' ? ((await this.db('med_orders').where({ id: c.med_order_id }).first('med_number')) as { med_number: string }) : null;
    const care = c.kind === 'CARE' ? ((await this.db('care_bookings').where({ id: c.care_booking_id }).first('booking_no')) as { booking_no: string }) : null;
    const linkUrl = care ? `/${seat === 'USER' ? 'seller' : 'mera'}/jaanch/${care.booking_no}` : med ? `/${seat === 'USER' ? 'seller' : 'mera'}/dawa/${med.med_number}` : deal ? `/${seat === 'USER' ? (deal.kind === 'WORK' ? 'worker' : 'delivery') : 'mera'}/deals/${deal.deal_number}` : seat === 'USER' ? (c.kind === 'RIDE' ? '/delivery/rides' : c.kind === 'ORDER_RIDER' ? '/delivery' : '/seller') : c.kind === 'SUPPORT' ? '/mera/help' : '/mera/chats';
    await this.notify.send({ userId: to, type: seat === 'STAFF' ? 'support.reply' : 'chat.new', title, body: body.slice(0, 120), linkUrl, channels: ['IN_APP', 'PUSH'], dedupeKey });
  }

  // ───────────── customer care hub ─────────────

  async staffList(q: { status?: 'OPEN' | 'CLOSED'; mine?: boolean; search?: string; page: number; perPage: number }, actor: AuthUser): Promise<{ items: SupportThreadRow[]; total: number }> {
    const base = this.db('conversations as t').join('users as u', 'u.id', 't.user_id').where('t.kind', 'SUPPORT').whereNotNull('t.last_message_at');
    if (q.status) base.where('t.status', q.status);
    if (q.mine) base.where('t.assigned_to', actor.id);
    if (q.search) base.where('u.name', 'like', `%${q.search.replace(/[%_\\]/g, '')}%`);
    const total = Number(((await base.clone().count({ n: '*' })) as { n: number }[])[0].n);
    const rows = (await this.hubSelect(base)
      .orderBy([{ column: 't.unread_other', order: 'desc' }, { column: 't.last_message_at', order: 'desc' }])
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage)) as Record<string, unknown>[];
    const items = await Promise.all(rows.map(async (r) => ({ ...this.row(r), online: await this.presence.isOnline(Number(r.user_id)) })));
    return { items, total };
  }

  private hubSelect(q: Knex.QueryBuilder): Knex.QueryBuilder {
    return q
      .leftJoin('users as s', 's.id', 't.assigned_to')
      .leftJoin('addresses as a', function () {
        this.on('a.user_id', '=', 't.user_id').andOnVal('a.is_default', '=', 1);
      })
      .leftJoin('villages as v', 'v.id', 'a.village_id')
      .select('t.*', 'u.name as user_name', 'u.role as user_role', 's.name as assigned_name', 'v.name_hi as village_hi', 'v.name as village');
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
      unreadStaff: Number(r.unread_other),
    };
  }

  async staffRow(id: number): Promise<SupportThreadRow> {
    const r = (await this.hubSelect(this.db('conversations as t').join('users as u', 'u.id', 't.user_id').where({ 't.id': id, 't.kind': 'SUPPORT' })).first()) as Record<string, unknown> | undefined;
    if (!r) throw notFound();
    return { ...this.row(r), online: await this.presence.isOnline(Number(r.user_id)) };
  }

  async staffThread(id: number, actor: AuthUser, before: number | null): Promise<SupportThreadRow & ChatView> {
    const v = await this.view(id, actor, before);
    if (v.kind !== 'SUPPORT') throw notFound();
    return { ...(await this.staffRow(id)), ...v };
  }

  /** Customer care writes to anyone by user id (their customer-care conversation is opened for them). */
  async staffStart(actor: AuthUser, userId: number, raw: string): Promise<SupportMessage> {
    const u = await this.db('users').where({ id: userId }).first('id');
    if (!u) throw notFound();
    if (userId === actor.id) throw conflict('अपने आप को संदेश नहीं भेज सकते', undefined, 'You cannot message yourself');
    const c = await this.supportFor(userId);
    return this.send(c.id, actor, raw);
  }

  async update(id: number, b: { status?: 'OPEN' | 'CLOSED'; assignedTo?: number | null }, actor: AuthUser, ip: string): Promise<SupportThreadRow> {
    const c = await this.load(id);
    if (c.kind !== 'SUPPORT') throw notFound();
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
      await this.db('conversations').where({ id }).update(patch);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'support.update', entityType: 'conversation', entityId: id, before: { status: c.status, assignedTo: c.assigned_to }, after: b, ip });
    }
    return this.staffRow(id);
  }

  async purgeOld(): Promise<number> {
    const days = Math.max(30, await this.settings.int('support_retention_days', 365));
    return this.db('conversation_messages').where('created_at', '<', this.db.raw('NOW() - INTERVAL ? DAY', [days])).limit(500).delete();
  }
}
