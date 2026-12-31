import { createHash } from 'node:crypto';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { isActiveStatus, mayStart, type TalkCan, type TalkWhat, type ChatKind, type ChatListItem, type ChatView, type OrderStatus, type SupportMessage, type SupportThreadRow } from '@fb/shared-types';
import { heldRoles } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { conflict, notFound, rule } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { SettingsService } from '../settings/settings.service';
import { NotificationService, type NotifyInput } from '../notifications/notification.service';
import { AuditService } from '../audit/audit.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { CronService } from '../jobs/cron.service';
import { EscalationsService } from '../escalations/escalations.service';
import { PresenceService } from './presence.service';
import { TalkService } from './talk.service';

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
  /** null = a visitor without an account writing to customer care (C232) */
  user_id: number | null;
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
  /** C245 — MED_RIDER conversations: customer ↔ the rider with the medicine */
  med_trip_id?: number | null;
  /** v2 P14h — CARE conversations: customer ↔ test centre */
  care_booking_id?: number | null;
  consultation_id?: number | null;
  /** C273 — LAND conversations: buyer ↔ the person who listed the land */
  land_id?: number | null;
  guest_name?: string | null;
  waiting_since?: Date | string | null;
  call_asked_at?: Date | string | null;
  escalated_at?: Date | string | null;
  /** C301 — customer care reads along from the start */
  watched?: number;
  status: 'OPEN' | 'CLOSED';
  assigned_to: number | null;
  unread_user: number;
  unread_other: number;
};

/** A conversation as it would be, before anybody has opened it. */
type Place = { kind: ChatKind; ukey: string; user_id: number; partner_id: number } & Partial<Pick<ConvRow, 'order_id' | 'seller_id' | 'assignment_id' | 'ride_id' | 'deal_id' | 'med_order_id' | 'med_trip_id' | 'care_booking_id' | 'consultation_id' | 'land_id'>>;

/** Who I am in this conversation. STAFF = customer care (support.manage) in a SUPPORT conversation. */
export type Seat = 'USER' | 'PARTNER' | 'STAFF';

export const isSupportStaff = (u: AuthUser): boolean => (u.role === 'ADMIN' || u.role === 'SUPERVISOR') && (u.isGlobalAdmin || u.permissions.has('support.manage'));

/**
 * v2 P6a-2 — every allowed conversation, one rule book (owner 19 Dec, C129–C135):
 *   customer / seller / rider / worker ↔ customer care (SUPPORT, any time; customer care can reach anyone),
 *   rider ↔ customer (ORDER_RIDER) only while that delivery/ride is on — either side may start;
 *   C229 (owner 27 Dec): the customer talks to whoever serves him — rider, worker, doctor, store, centre — while that is on;
 *   C230: nobody answers → a reminder after 5 minutes, after 10 customer care sees the whole conversation and may answer in it;
 *   C232: a visitor without an account may write to customer care under a name;
 *   C273 (owner 30 Dec): buyer ↔ the person selling his land, while it is listed; two private people, so no clock runs and nobody rings;
 *   seller ↔ customer: through customer care (C135), unless the owner opens it for a category or a shop (C301);
 *   C301 (owner 31 Dec): who begins a chat, who may call and who reads along is the owner's choice per service, category and person;
 *   C240 (owner 29 Dec): nobody rings customer care — he asks to be called, and customer care calls him;
 *   chat only while the other side is online (Global Admin can allow offline chat); a call also when his phone can be rung by a push;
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
    private readonly escalations: EscalationsService,
    private readonly talk: TalkService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'chat:retention', schedule: { every: true }, run: async () => `${await this.purgeOld()} purged` });
    this.cron.register({ name: 'chat:waiting', schedule: { fast: true }, run: async () => `${await this.lookAtWaiting()} waiting` });
  }

  async gate(): Promise<void> {
    if (!(await this.settings.feature('support_chat'))) throw notFound();
  }

  // ───────────── rules ─────────────

  seatOf(c: ConvRow, u: AuthUser): Seat | null {
    if (c.user_id !== null && Number(c.user_id) === u.id) return 'USER';
    if (c.kind === 'SUPPORT') return isSupportStaff(u) ? 'STAFF' : null;
    if (c.partner_id === u.id) return 'PARTNER';
    // C230 — a talk between two people is customer care's business only once nobody answered in it
    return (c.escalated_at || Number(c.watched)) && isSupportStaff(u) ? 'STAFF' : null;
  }

  /** Order conversations live only while the order (and, for the rider, his assignment) is on. */
  async isActive(c: ConvRow, trx: Knex | Knex.Transaction = this.db): Promise<boolean> {
    if (c.kind === 'SUPPORT') return true;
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
      return !!m && ['PLACED', 'ACCEPTED', 'READY', 'OUT'].includes(m.status);
    }
    if (c.kind === 'MED_RIDER') {
      const t = c.med_trip_id ? ((await trx('med_trips').where({ id: c.med_trip_id }).first('status', 'rider_id')) as { status: string; rider_id: number | null } | undefined) : undefined;
      return !!t && ['TAKEN', 'PICKED'].includes(t.status) && Number(t.rider_id) === c.partner_id;
    }
    if (c.kind === 'CARE') {
      const b = c.care_booking_id ? ((await trx('care_bookings').where({ id: c.care_booking_id }).first('status')) as { status: string } | undefined) : undefined;
      return !!b && ['BOOKED', 'ACCEPTED', 'COMING', 'DONE'].includes(b.status);
    }
    if (c.kind === 'CONSULT') {
      const x = c.consultation_id ? ((await trx('consultations').where({ id: c.consultation_id }).first('status')) as { status: string } | undefined) : undefined;
      return x?.status === 'CONFIRMED';
    }
    if (c.kind === 'LAND') {
      const l = (await trx('board_posts as b').join('users as u', 'u.id', 'b.created_by').where({ 'b.id': c.land_id ?? 0, 'b.kind': 'LAND', 'b.status': 'LIVE', 'u.status': 'ACTIVE' }).first('b.id')) as { id: number } | undefined;
      return Boolean(l) && (await this.settings.feature('land'));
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

  isHere(userId: number): Promise<boolean> {
    return this.presence.isOnline(userId);
  }

  /** His app is closed, but a push makes his phone ring (C242). */
  private async ringable(c: ConvRow, seat: Seat): Promise<boolean> {
    if (c.kind === 'SUPPORT' && seat === 'USER') return false;
    return this.notify.reachesPhone(Number(seat === 'USER' ? c.partner_id : c.user_id));
  }

  private async peerOnline(c: ConvRow, seat: Seat): Promise<boolean> {
    // a visitor has no account to look up: his page's own polling says he is there
    const user = c.user_id ?? -c.id;
    if (c.kind === 'SUPPORT') return seat === 'USER' ? this.presence.supportOnline() : this.presence.isOnline(user);
    return this.presence.isOnline(seat === 'USER' ? Number(c.partner_id) : user);
  }

  /** Calls: customer care → anyone (nobody → customer care, C240), the customer ↔ whoever serves him (C135, C229). */
  static canStartCall(c: ConvRow, seat: Seat): boolean {
    if (c.user_id === null || (seat === 'STAFF' && c.kind !== 'SUPPORT')) return false; // a visitor has no phone to ring; staff call from the person's own row
    if (c.kind === 'SUPPORT') return seat === 'STAFF';
    return c.kind !== 'CONSULT';
  }

  async state(c: ConvRow, seat: Seat): Promise<{ active: boolean; online: boolean; canSend: boolean; canCall: boolean; blocked: ChatView['blocked'] }> {
    const [active, online, offlineOk, callsOn, t] = await Promise.all([this.isActive(c), this.peerOnline(c, seat), this.settings.bool('chat_offline_send_enabled', false), this.settings.feature('voice_call'), this.talk.forTalk(c)]);
    const side = seat === 'USER' ? 'CUSTOMER' : 'PARTNER';
    const by = seat === 'STAFF' || !t ? 'BOTH' : t.talk.chat;
    // whoever was written to may answer, also when only the other side may begin
    const mayWrite = by !== 'OFF' && (mayStart(by, side) || Boolean(await this.db('conversation_messages').where({ conversation_id: c.id }).whereIn('side', ChatService.incomingSides(seat)).first('id')));
    // a booking for later is talked over in hours, not seconds: the other side need not be online
    const canSend = active && mayWrite && (online || offlineOk || !['SUPPORT', 'ORDER_RIDER', 'ORDER_SELLER', 'RIDE'].includes(c.kind));
    const mayCall = !t || seat === 'STAFF' || mayStart(t.talk.call, side);
    const blocked = !active ? (c.kind === 'LAND' ? 'POST_GONE' : 'ORDER_OVER') : by === 'OFF' ? 'OFF' : !mayWrite ? 'THEY_START' : canSend ? null : 'OFFLINE';
    return { active, online, canSend, canCall: callsOn && active && mayCall && ChatService.canStartCall(c, seat) && (online || (await this.ringable(c, seat))), blocked };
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
   * Where the talk about this order, ride, booking … is, for one of its two people. Anybody else gets a 404 (no hint
   * whether it exists). Who he is there decides, not his role: a rider can also be the customer.
   */
  private async place(what: TalkWhat, ref: string, u: AuthUser): Promise<Place> {
    const two = <T extends { a: number; b: number | null }>(r: T | undefined): T & { b: number } => {
      if (!r?.b || (Number(r.a) !== u.id && Number(r.b) !== u.id)) throw notFound();
      return { ...r, a: Number(r.a), b: Number(r.b) };
    };
    type Two = { id: number; a: number; b: number | null };
    switch (what) {
      case 'order': {
        const o = (await this.db('orders').where({ order_number: ref }).first('id', 'customer_id', 'status')) as { id: number; customer_id: number; status: OrderStatus } | undefined;
        if (!o || !isActiveStatus(o.status)) throw notFound();
        const q = this.db('delivery_assignments').where({ order_id: o.id }).whereIn('status', ['ACCEPTED', 'PICKED_UP']);
        if (Number(o.customer_id) !== u.id) q.where({ rider_id: u.id });
        const a = (await q.orderBy('id', 'desc').first('id', 'rider_id')) as { id: number; rider_id: number } | undefined;
        if (!a) {
          if (Number(o.customer_id) !== u.id) throw notFound();
          throw conflict('अभी किसी ने यह ऑर्डर नहीं लिया है। जैसे ही कोई लेगा, यहीं से बात हो जाएगी।', { reason: 'NOBODY_YET' }, 'Nobody has taken this order yet. You can talk to them here as soon as somebody does.');
        }
        return { kind: 'ORDER_RIDER', ukey: `OR:${a.id}`, user_id: Number(o.customer_id), partner_id: Number(a.rider_id), order_id: o.id, assignment_id: a.id };
      }
      case 'shop': {
        // FB-…  for the shop itself, FB-….<shop id> for the customer, whose order can hold several shops
        const [no, shop] = ref.split('.');
        const q = this.db('orders as o').join('order_items as i', 'i.order_id', 'o.id').join('sellers as s', 's.id', 'i.seller_id').where({ 'o.order_number': no, 's.is_default': 0, 's.status': 'ACTIVE' }).whereNotNull('s.user_id');
        if (shop) q.where('s.id', Number(shop));
        else q.where('s.user_id', u.id);
        const r = two((await q.first('o.id', 'o.customer_id as a', 's.user_id as b', 's.id as seller', 'o.status')) as (Two & { seller: number; status: OrderStatus }) | undefined);
        if (!isActiveStatus(r.status)) throw notFound();
        return { kind: 'ORDER_SELLER', ukey: `OS:${r.id}:${r.seller}`, user_id: r.a, partner_id: r.b, order_id: r.id, seller_id: r.seller };
      }
      case 'ride': {
        // a new rider (after a give-back) gets a new conversation
        const r = two((await this.db('rides').where({ ride_number: ref }).whereIn('status', ['ACCEPTED', 'ARRIVED', 'STARTED']).first('id', 'customer_id as a', 'rider_id as b')) as Two | undefined);
        return { kind: 'RIDE', ukey: `RD:${r.id}:${r.b}`, user_id: r.a, partner_id: r.b, ride_id: r.id };
      }
      case 'deal': {
        const r = two((await this.db('deals').where({ deal_number: ref }).first('id', 'customer_id as a', 'provider_id as b')) as Two | undefined);
        return { kind: 'DEAL', ukey: `DL:${r.id}`, user_id: r.a, partner_id: r.b, deal_id: r.id };
      }
      case 'med': {
        const r = two((await this.db('med_orders as m').join('sellers as s', 's.id', 'm.seller_id').where('m.med_number', ref).whereIn('m.status', ['PLACED', 'ACCEPTED', 'READY', 'OUT']).first('m.id', 'm.customer_id as a', 's.user_id as b')) as Two | undefined);
        return { kind: 'MED', ukey: `MD:${r.id}`, user_id: r.a, partner_id: r.b, med_order_id: r.id };
      }
      case 'med-rider': {
        const r = two((await this.db('med_trips as t').join('med_orders as o', 'o.id', 't.order_id').where('o.med_number', ref).whereIn('t.status', ['TAKEN', 'PICKED']).first('t.id', 'o.customer_id as a', 't.rider_id as b')) as Two | undefined);
        return { kind: 'MED_RIDER', ukey: `MT:${r.id}:${r.b}`, user_id: r.a, partner_id: r.b, med_trip_id: r.id };
      }
      case 'care': {
        const r = two((await this.db('care_bookings as b').join('sellers as s', 's.id', 'b.seller_id').where('b.booking_no', ref).whereIn('b.status', ['BOOKED', 'ACCEPTED', 'COMING', 'DONE']).first('b.id', 'b.customer_id as a', 's.user_id as b')) as Two | undefined);
        return { kind: 'CARE', ukey: `CB:${r.id}`, user_id: r.a, partner_id: r.b, care_booking_id: r.id };
      }
      case 'consult': {
        const r = two((await this.db('consultations').where({ consult_number: ref, status: 'CONFIRMED' }).first('id', 'patient_id as a', 'doctor_id as b')) as Two | undefined);
        return { kind: 'CONSULT', ukey: `C:${r.id}`, user_id: r.a, partner_id: r.b, consultation_id: r.id };
      }
      case 'land': {
        // C273 — anybody signed in may write to the person who listed it; each buyer has his own conversation
        if (!(await this.settings.feature('land'))) throw notFound();
        const l = (await this.db('board_posts as b').join('users as s', 's.id', 'b.created_by').where({ 'b.id': Number(ref), 'b.kind': 'LAND', 'b.status': 'LIVE', 's.status': 'ACTIVE' }).first('b.id', 'b.created_by')) as { id: number; created_by: number } | undefined;
        if (!l) throw notFound();
        if (Number(l.created_by) === u.id) throw conflict('यह आपकी अपनी ज़मीन है। खरीदने वालों के संदेश "बातचीत" में मिलेंगे।', undefined, 'This is your own land. Messages from buyers are under Chats.');
        return { kind: 'LAND', ukey: `LN:${l.id}:${u.id}`, user_id: u.id, partner_id: Number(l.created_by), land_id: l.id };
      }
    }
  }

  /** Opens it (made on first use). Neither writing nor calling allowed for this kind of work → said plainly. */
  async open(what: TalkWhat, ref: string, u: AuthUser): Promise<ChatView> {
    await this.gate();
    const p = await this.place(what, ref, u);
    const old = (await this.db('conversations').where({ ukey: p.ukey }).first('id')) as { id: number } | undefined;
    const rule_ = await this.talk.forTalk(p);
    if (rule_ && rule_.talk.chat === 'OFF' && rule_.talk.call === 'OFF' && !old) throw conflict('इस काम में सीधे बात बंद है। कस्टमर केयर से बात करें।', { reason: 'OFF' }, 'Talking directly is switched off for this. Please talk to customer care.');
    const watched = rule_?.talk.watch === 'ALWAYS' ? 1 : 0;
    if (old) await this.db('conversations').where({ id: old.id }).whereNot({ watched }).update({ watched });
    else await this.db('conversations').insert({ ...p, watched }).onConflict('ukey').ignore();
    const c = (await this.db('conversations').where({ ukey: p.ukey }).first('id')) as { id: number };
    return this.view(c.id, u, null);
  }

  /** The owner has changed the rules: talks nobody may read along in any more close to customer care at once. */
  async stopWatching(): Promise<void> {
    for (const c of (await this.db('conversations').where({ watched: 1 }).limit(2000)) as ConvRow[])
      if ((await this.talk.forTalk(c))?.talk.watch !== 'ALWAYS') await this.db('conversations').where({ id: c.id }).update({ watched: 0 });
  }

  /** C301 — which buttons his page shows: the rule and the switches, not whether the other one is there this second. */
  async can(what: TalkWhat, ref: string, u: AuthUser): Promise<TalkCan> {
    if (!(await this.settings.feature('support_chat'))) return { chat: false, call: false };
    let p: Place;
    try {
      p = await this.place(what, ref, u);
    } catch {
      return { chat: false, call: false }; // over, nobody yet, or not his: no button either way
    }
    const seat: Seat = p.user_id === u.id ? 'USER' : 'PARTNER';
    const side = seat === 'USER' ? 'CUSTOMER' : 'PARTNER';
    const old = (await this.db('conversations').where({ ukey: p.ukey }).first()) as ConvRow | undefined;
    const t = (await this.talk.forTalk(p))!.talk;
    const answered = old && t.chat !== 'OFF' && (await this.db('conversation_messages').where({ conversation_id: old.id }).whereIn('side', ChatService.incomingSides(seat)).first('id'));
    return { chat: mayStart(t.chat, side) || Boolean(answered), call: p.kind !== 'CONSULT' && mayStart(t.call, side) && (await this.settings.feature('voice_call')) };
  }

  /** "2 बीघा खेत · राम": two people of one village need no surnames to talk about a field. */
  private async landPeer(c: ConvRow, userId: number | null): Promise<string> {
    const [l, p] = (await Promise.all([this.db('board_posts').where({ id: c.land_id ?? 0 }).first('title'), this.db('users').where({ id: userId ?? 0 }).first('name')])) as [{ title: string } | undefined, { name: string | null } | undefined];
    return `${p?.name?.trim().split(/\s+/)[0] || 'ग्राहक'} · ${l?.title.slice(0, 60) ?? 'ज़मीन'}`;
  }

  // ───────────── a visitor without an account (C232) ─────────────

  private static guestHash(key: string): string {
    return createHash('sha256').update(`chat:${key}`).digest('hex');
  }

  private async guestConv(key: string): Promise<ConvRow | null> {
    const c = (await this.db('conversations').where({ ukey: `G:${ChatService.guestHash(key).slice(0, 48)}` }).first()) as ConvRow | undefined;
    return c && c.user_id === null ? { ...c, partner_id: null } : null;
  }

  /** His own page: what was said so far. Asking also says "I am here". */
  async guestView(key: string): Promise<ChatView | null> {
    await this.gate();
    const c = await this.guestConv(key);
    if (!c) return null;
    this.presence.ping(-c.id, false);
    const rows = (await this.db('conversation_messages').where({ conversation_id: c.id }).orderBy('id', 'desc').limit(PAGE)) as Record<string, unknown>[];
    await this.ack(c, 'USER', null, true);
    return {
      id: c.id, kind: 'SUPPORT', orderNumber: null, peerName: 'कस्टमर केयर', peerOnline: await this.presence.supportOnline(),
      canSend: true, canCall: false, callMe: null, blocked: null, watched: false, messages: rows.reverse().map((r) => ChatService.msg(r, ['USER'], false)), hasMore: false,
    };
  }

  async guestSend(key: string, name: string, raw: string): Promise<ChatView> {
    await this.gate();
    const body = cleanBody(raw);
    const who = cleanBody(name).replace(/\s+/g, ' ').slice(0, 60);
    if (!body) throw rule('संदेश खाली है', undefined, 'The message is empty');
    const hash = ChatService.guestHash(key);
    let c = await this.guestConv(key);
    if (!c) {
      if (who.length < 2) throw rule('अपना नाम लिखें', undefined, 'Write your name');
      await this.db.raw("INSERT IGNORE INTO conversations (kind, ukey, user_id, guest_name, guest_hash) VALUES ('SUPPORT', ?, NULL, ?, ?)", [`G:${hash.slice(0, 48)}`, who, hash]);
      c = await this.guestConv(key);
      if (!c) throw notFound();
    }
    this.presence.ping(-c.id, false);
    await this.write(c, 'USER', null, body);
    return (await this.guestView(key)) as ChatView;
  }

  /** He signed in: what he wrote as a visitor becomes part of his own conversation. */
  async adoptGuest(userId: number, key: string): Promise<void> {
    const g = await this.guestConv(key);
    if (!g) return;
    const mine = await this.supportFor(userId);
    await this.db.transaction(async (trx) => {
      await trx('conversations').whereIn('id', [g.id, mine.id]).orderBy('id').forUpdate().select('id');
      await trx('conversation_messages').where({ conversation_id: g.id }).update({ conversation_id: mine.id });
      const old = (await trx('conversations').where({ id: g.id }).first()) as Record<string, unknown>;
      await trx('conversations').where({ id: mine.id }).update({
        status: 'OPEN', unread_other: trx.raw('unread_other + ?', [Number(old.unread_other)]), unread_user: trx.raw('unread_user + ?', [Number(old.unread_user)]),
        waiting_since: trx.raw('COALESCE(waiting_since, ?)', [old.waiting_since as Date | null]),
        ...(old.last_message_at ? { last_message_at: old.last_message_at as Date, last_preview: old.last_preview as string, last_side: old.last_side as string } : {}),
      });
      await trx('conversations').where({ id: g.id }).delete();
    });
    await this.escalations.resolve('CHAT_REPLY', g.id, 'SIGNED_IN');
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

  private static incomingSides(seat: Seat): Side[] {
    if (seat === 'USER') return ['PARTNER', 'STAFF', 'SYSTEM'];
    return seat === 'PARTNER' ? ['USER', 'STAFF', 'SYSTEM'] : ['USER'];
  }

  async peerName(c: ConvRow, seat: Seat): Promise<string> {
    if (c.kind === 'LAND') return this.landPeer(c, seat === 'USER' ? c.partner_id : c.user_id);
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
        return s?.name ?? 'केंद्र';
      }
      const r = (await this.db('users').where({ id: c.partner_id }).first('name')) as { name: string | null } | undefined;
      if (c.kind === 'CONSULT') return r?.name ?? 'डॉक्टर';
      // before a booking nobody learns more than the list shows: the first name (C195)
      const deal = c.kind === 'DEAL' ? ((await this.db('deals').where({ id: c.deal_id }).first('kind')) as { kind: string } | undefined) : undefined;
      if (deal?.kind === 'WORK') return r?.name?.trim().split(/\s+/)[0] ?? 'मिस्त्री';
      return r?.name ? `${deal ? r.name.trim().split(/\s+/)[0] : r.name} (राइडर)` : 'राइडर';
    }
    if (c.user_id === null) return c.guest_name ?? 'मेहमान';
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
    return { id: c.id, kind: c.kind, orderNumber: order?.order_number ?? null, peerName, peerOnline: st.online, canSend: st.canSend, canCall: st.canCall, callMe: await this.callMe(c, seat), blocked: st.blocked, watched: Boolean(Number(c.watched)), messages, hasMore };
  }

  private async callMe(c: ConvRow, seat: Seat): Promise<ChatView['callMe']> {
    if (c.kind !== 'SUPPORT' || seat !== 'USER' || !(await this.settings.feature('voice_call'))) return null;
    return c.call_asked_at ? 'ASKED' : 'ASK';
  }

  /** C240 — "call me": one line in his talk with customer care, one loud alert to them, once until they have called. */
  async askCall(u: AuthUser): Promise<ChatView> {
    await this.gate();
    if (!(await this.settings.feature('voice_call'))) throw conflict('कॉल की सुविधा अभी बंद है', { reason: 'OFF' }, 'Voice calls are switched off');
    if (isSupportStaff(u)) throw conflict('आप ख़ुद कस्टमर केयर में हैं', { reason: 'SELF' }, 'You are customer care yourself');
    const c = await this.supportFor(u.id);
    const claimed = await this.db('conversations').where({ id: c.id }).whereNull('call_asked_at').update({ call_asked_at: this.db.fn.now() });
    if (claimed) {
      await this.write(c, 'USER', u.id, '📞 मुझे कॉल करें', true);
      await this.notify.sendToPermission('support.manage', {
        type: 'support.call_me', title: '📞 कॉल करने को कहा है', body: `${await this.peerName(c, 'STAFF')} को कस्टमर केयर से कॉल चाहिए`, linkUrl: `/admin/support?t=${c.id}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `callme:${c.id}:${Date.now()}`,
      });
    }
    return this.view(c.id, u, null);
  }

  /** Somebody from customer care has him on the line. */
  async callDone(conversationId: number): Promise<void> {
    await this.db('conversations').where({ id: conversationId }).update({ call_asked_at: null, waiting_since: null, nudged_at: null });
    await this.escalations.resolve('CHAT_REPLY', conversationId, 'CARE_ANSWERED');
  }

  /** Everything I am part of (not the customer-care hub — that is `staffList`). */
  async list(u: AuthUser): Promise<ChatListItem[]> {
    await this.gate();
    const rows = (await this.db('conversations')
      .where((w) => w.where('user_id', u.id).orWhere('partner_id', u.id))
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
    if (seat === 'STAFF' && c.kind !== 'SUPPORT') return; // customer care looking on is not the person it was written to
    const sides = ChatService.incomingSides(seat);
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
      if (c.kind === 'SUPPORT' || c.escalated_at || Number(c.watched)) this.gateway.emitChat(null, 'chat.receipt', payload);
      if (c.kind !== 'SUPPORT') this.gateway.emitChat(Number(c.partner_id), 'chat.receipt', payload);
    } else if (c.user_id !== null) this.gateway.emitChat(c.user_id, 'chat.receipt', payload);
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
    if (!st.active && c.kind === 'LAND') throw rule('यह ज़मीन अब सूची में नहीं है', undefined, 'This land is no longer listed');
    if (st.blocked === 'OFF') throw conflict('इस काम में सीधी चैट बंद है। कस्टमर केयर से बात करें।', { reason: 'OFF' }, 'Direct chat is switched off for this. Please talk to customer care.');
    if (st.blocked === 'THEY_START') throw conflict('यहाँ बात सामने वाला शुरू करता है। उनके लिखने के बाद आप जवाब दे सकते हैं।', { reason: 'THEY_START' }, 'The other side begins here. You can answer once they have written.');
    if (!st.active) throw rule('यह ऑर्डर पूरा हो गया — अब बात कस्टमर केयर से करें', undefined, 'This order is over — talk to customer care now');
    if (!st.canSend) throw conflict('सामने वाला अभी ऑनलाइन नहीं है', undefined, 'The other side is not online right now');
    return this.write(c, seat, u.id, body);
  }

  /** The message itself: stored, told to everyone who is in the conversation, and the waiting clock set or stopped. */
  private async write(c: ConvRow, seat: Seat, senderId: number | null, body: string, quiet = false): Promise<SupportMessage> {
    const direct = c.kind !== 'SUPPORT';
    const { row, first } = await this.db.transaction(async (trx) => {
      const cur = (await trx('conversations').where({ id: c.id }).forUpdate().first('unread_user', 'unread_other')) as { unread_user: number; unread_other: number };
      const [mid] = await trx('conversation_messages').insert({ conversation_id: c.id, sender_id: senderId, side: seat, body });
      const up = (k: string): Knex.Raw => trx.raw('?? + 1', [k]);
      await trx('conversations')
        .where({ id: c.id })
        .update({
          status: 'OPEN',
          closed_at: null,
          closed_by: null,
          last_message_at: trx.fn.now(),
          last_preview: body.slice(0, 160),
          last_side: seat,
          // customer care writing into someone else's talk has read nobody's message for them
          ...(seat === 'USER' ? { unread_other: up('unread_other'), unread_user: 0 } : seat === 'STAFF' && direct ? { unread_user: up('unread_user'), unread_other: up('unread_other') } : { unread_user: up('unread_user'), unread_other: 0 }),
          ...(seat === 'STAFF' ? { assigned_to: trx.raw('COALESCE(assigned_to, ?)', [senderId]) } : {}),
          ...(seat === 'USER' && c.kind !== 'LAND' ? { waiting_since: trx.raw('COALESCE(waiting_since, NOW())') } : { waiting_since: null, nudged_at: null }),
        });
      const r = await trx('conversation_messages as m').leftJoin('users as su', 'su.id', 'm.sender_id').where('m.id', mid).first('m.*', 'su.name as sender_name');
      return { row: r as Record<string, unknown>, first: Number(seat === 'USER' ? cur.unread_other : cur.unread_user) === 0 };
    });
    if (seat !== 'USER') await this.escalations.resolve('CHAT_REPLY', c.id, seat === 'STAFF' ? 'CARE_ANSWERED' : 'ANSWERED', senderId);
    const tell = (to: number | null, sides: Side[], staff: boolean): void => this.gateway.emitChat(to, 'chat.message', { conversationId: c.id, kind: c.kind, userId: c.user_id, message: ChatService.msg(row, sides, staff) });
    // to everyone in it, my own other devices included
    if (c.user_id !== null) tell(Number(c.user_id), ['USER'], false);
    if (direct) tell(Number(c.partner_id), ['PARTNER'], false);
    if (!direct || c.escalated_at || Number(c.watched)) tell(null, ['STAFF'], true);
    if (first && !quiet) await this.alert(c, seat, body, Number(row.id));
    return ChatService.msg(row, ChatService.sidesOf(seat), seat === 'STAFF');
  }

  /** C230 — the customer's message nobody has answered: remind the other side, then bring the whole talk to customer care. */
  async lookAtWaiting(): Promise<number> {
    const [nudge, limit] = await Promise.all([this.settings.int('chat_nudge_minutes', 5), this.settings.int('chat_escalate_minutes', 10)]);
    const old = (min: number): Knex.Raw => this.db.raw('NOW() - INTERVAL ? MINUTE', [min]);
    const rows = (await this.db('conversations')
      .where('waiting_since', '<', old(Math.min(nudge, limit)))
      .where((w) => w.whereNull('nudged_at').orWhere((x) => x.where('waiting_since', '<', old(limit)).where((y) => y.whereNull('escalated_at').orWhereRaw('escalated_at < waiting_since'))))
      .orderBy('waiting_since')
      .limit(100)) as (ConvRow & { nudged_at: Date | null; waiting_since: Date | string })[];
    let n = 0;
    for (const raw of rows) {
      const c = { ...raw, partner_id: raw.partner_id === null ? null : Number(raw.partner_id) };
      if (!(await this.isActive(c))) {
        await this.db('conversations').where({ id: c.id }).update({ waiting_since: null }); // the order is over: nothing to wait for
        await this.escalations.resolve('CHAT_REPLY', c.id, 'OVER');
        continue;
      }
      const since = new Date(c.waiting_since);
      const mins = Math.floor((Date.now() - since.getTime()) / 60_000);
      if (mins < limit) {
        if (!(await this.db('conversations').where({ id: c.id }).whereNull('nudged_at').update({ nudged_at: this.db.fn.now() }))) continue;
        await this.alert(c, 'USER', `${mins} मिनट से जवाब का इंतज़ार`, Number(since));
        n++;
        continue;
      }
      const claimed = await this.db('conversations').where({ id: c.id }).whereNotNull('waiting_since').where((w) => w.whereNull('escalated_at').orWhereRaw('escalated_at < waiting_since')).update({ escalated_at: this.db.fn.now(), nudged_at: this.db.raw('COALESCE(nudged_at, NOW())') });
      if (!claimed) continue;
      const e = await this.silentSide(c);
      const work = c.kind === 'DEAL' && (await this.db('escalations').where({ kind: 'WORK_REPLY', ref_id: c.deal_id, open_slot: 1 }).first('id')); // his price talk is already with the admin
      if (!work) await this.escalations.open('CHAT_REPLY', { type: 'conversation', id: c.id, label: `${e.about || 'Chat'} · ${e.who}` }, 'NO_REPLY', since);
      if (c.kind !== 'SUPPORT') await this.note(c, 'जवाब नहीं आया, इसलिए कस्टमर केयर को बता दिया है। वे यहीं बात करेंगे।');
      const title = c.kind === 'SUPPORT' ? `⏰ ग्राहक ${mins} मिनट से इंतज़ार में` : `⏰ ${e.who} ने ${mins} मिनट से जवाब नहीं दिया`;
      const n1: Omit<NotifyInput, 'userId'> = { type: 'support.escalated', title, body: `${await this.peerName(c, 'STAFF')}${e.about ? ` · ${e.about}` : ''}: ${String((raw as unknown as { last_preview: string | null }).last_preview ?? '').slice(0, 80)}`, linkUrl: `/admin/support?t=${c.id}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `chatesc:${c.id}:${Number(since)}` };
      const own = await this.handler(c);
      await (own ? this.notify.send({ ...n1, userId: own }) : this.notify.sendToPermission('support.manage', n1));
      n++;
    }
    return n;
  }

  /** C301 — the one who looks after this kind of talk, while he still works here and may answer. */
  private async handler(c: ConvRow): Promise<number | null> {
    const id = (await this.talk.forTalk(c))?.talk.handlerId ?? null;
    if (!id) return null;
    const u = (await this.db('users').where({ id, status: 'ACTIVE' }).first('role', 'is_global_admin')) as { role: string; is_global_admin: number } | undefined;
    if (!u) return null;
    if (!Number(u.is_global_admin)) {
      const own = (await this.db('user_permissions').where({ user_id: id, permission_code: 'support.manage' }).first('granted')) as { granted: number } | undefined;
      if (own ? !Number(own.granted) : !(await this.db('role_permissions').where({ role: u.role, permission_code: 'support.manage' }).first('role'))) return null;
    }
    await this.db('conversations').where({ id: c.id }).update({ assigned_to: id });
    return id;
  }

  /** A line from the shop itself, seen by both. */
  private async note(c: ConvRow, body: string): Promise<void> {
    const [id] = await this.db('conversation_messages').insert({ conversation_id: c.id, sender_id: null, side: 'SYSTEM', body });
    const row = (await this.db('conversation_messages').where({ id }).first()) as Record<string, unknown>;
    for (const to of [c.user_id, c.partner_id]) if (to !== null) this.gateway.emitChat(Number(to), 'chat.message', { conversationId: c.id, kind: c.kind, userId: c.user_id, message: ChatService.msg(row, [], false) });
  }

  private static readonly WHO: Record<ChatKind, string> = { SUPPORT: 'Customer care', ORDER_SELLER: 'Shop', ORDER_RIDER: 'Rider', RIDE: 'Rider', CONSULT: 'Doctor', DEAL: 'Rider / worker', MED: 'Medical store', MED_RIDER: 'Rider', CARE: 'Test centre / hospital', LAND: 'Land seller' };

  /** Who did not answer, and about which order — what customer care needs to see first. */
  private async silentSide(c: ConvRow): Promise<{ who: string; role: string; about: string }> {
    if (c.kind === 'SUPPORT') return { who: 'Customer care', role: ChatService.WHO.SUPPORT, about: '' };
    const p = (await this.db('users').where({ id: c.partner_id }).first('name')) as { name: string | null } | undefined;
    const one = async (table: string, col: string, id: number | null | undefined): Promise<string> => (id ? String(((await this.db(table).where({ id }).first(col)) as Record<string, unknown> | undefined)?.[col] ?? '') : '');
    const about =
      c.kind === 'RIDE' ? await one('rides', 'ride_number', c.ride_id)
      : c.kind === 'DEAL' ? await one('deals', 'deal_number', c.deal_id)
      : c.kind === 'MED' ? await one('med_orders', 'med_number', c.med_order_id)
      : c.kind === 'MED_RIDER' ? await one('med_orders', 'med_number', Number(((await this.db('med_trips').where({ id: c.med_trip_id ?? 0 }).first('order_id')) as { order_id: number } | undefined)?.order_id))
      : c.kind === 'CARE' ? await one('care_bookings', 'booking_no', c.care_booking_id)
      : c.kind === 'CONSULT' ? await one('consultations', 'consult_number', c.consultation_id)
      : await one('orders', 'order_number', c.order_id);
    const role = (await this.isWorkerJob(c)) ? 'Worker' : c.kind === 'DEAL' ? 'Rider' : ChatService.WHO[c.kind];
    const shop = c.kind === 'MED' || c.kind === 'CARE' || c.kind === 'ORDER_SELLER' ? await this.peerName(c, 'USER') : null;
    return { who: shop ?? p?.name ?? role, role, about };
  }

  /** One alert per waiting conversation, not one per line. */
  private async alert(c: ConvRow, seat: Seat, body: string, msgId: number): Promise<void> {
    const dedupeKey = `chat:${c.id}:${msgId}`;
    if (seat === 'USER' && c.kind === 'SUPPORT') {
      const who = { name: await this.peerName(c, 'STAFF') };
      await this.notify.sendToPermission('support.manage', { type: 'support.new', title: 'नया चैट संदेश', body: `${who.name}: ${body.slice(0, 80)}`, linkUrl: `/admin/support?t=${c.id}`, channels: ['IN_APP', 'PUSH'], dedupeKey });
      return;
    }
    if (seat === 'STAFF' && c.kind !== 'SUPPORT') await this.toPartner(c, 'कस्टमर केयर', body, `${dedupeKey}:p`);
    if (seat === 'USER') return this.toPartner(c, 'नया संदेश', body, dedupeKey);
    if (c.user_id === null) return; // a visitor: his open page shows it
    const to = Number(c.user_id);
    const title = seat === 'STAFF' ? 'कस्टमर केयर का जवाब' : 'नया संदेश';
    await this.notify.send({ userId: to, type: seat === 'STAFF' ? 'support.reply' : 'chat.new', title, body: body.slice(0, 120), linkUrl: await this.linkFor(c, 'USER'), channels: ['IN_APP', 'PUSH'], dedupeKey });
  }

  private async toPartner(c: ConvRow, title: string, body: string, dedupeKey: string): Promise<void> {
    await this.notify.send({ userId: Number(c.partner_id), type: 'chat.new', title, body: body.slice(0, 120), linkUrl: await this.linkFor(c, 'PARTNER'), channels: ['IN_APP', 'PUSH'], dedupeKey });
  }

  /** Where each of the two opens this conversation. */
  async linkFor(c: ConvRow, side: 'USER' | 'PARTNER'): Promise<string> {
    const me = side === 'USER';
    if (c.kind === 'SUPPORT') return '/chat';
    if (c.kind === 'DEAL') {
      const d = (await this.db('deals').where({ id: c.deal_id }).first('deal_number', 'kind')) as { deal_number: string; kind: string };
      return `/${me ? 'mera' : d.kind === 'WORK' ? 'worker' : 'delivery'}/deals/${d.deal_number}`;
    }
    if (c.kind === 'MED') return `/${me ? 'mera' : 'seller'}/dawa/${((await this.db('med_orders').where({ id: c.med_order_id }).first('med_number')) as { med_number: string }).med_number}`;
    if (c.kind === 'CARE') return `/${me ? 'mera' : 'seller'}/jaanch/${((await this.db('care_bookings').where({ id: c.care_booking_id }).first('booking_no')) as { booking_no: string }).booking_no}`;
    if (me || c.kind === 'LAND') return `/mera/chats/${c.id}`;
    if (c.kind === 'CONSULT') return `/doctor-panel/chat/${c.id}`;
    if (c.kind === 'ORDER_SELLER') return `/seller/chat/${c.id}`;
    return (await this.isWorkerJob(c)) ? `/worker/chat/${c.id}` : `/delivery/chat/${c.id}`;
  }

  /** Somebody who both delivers and does jobs (C292): the order says which of the two this chat is about. */
  private async isWorkerJob(c: ConvRow): Promise<boolean> {
    if (!c.partner_id) return false;
    const does = await heldRoles(this.db, Number(c.partner_id));
    if (!does.includes('WORKER') || !does.includes('DELIVERY_BOY')) return does.includes('WORKER') && c.kind === 'ORDER_RIDER';
    return Boolean(c.order_id && (await this.db('orders').where({ id: c.order_id, order_type: 'SERVICE' }).first('id')));
  }

  // ───────────── customer care hub ─────────────

  async staffList(q: { status?: 'OPEN' | 'CLOSED' | 'LATE'; mine?: boolean; search?: string; page: number; perPage: number }, actor: AuthUser): Promise<{ items: SupportThreadRow[]; total: number }> {
    const base = this.db('conversations as t').leftJoin('users as u', 'u.id', 't.user_id').where((w) => w.where('t.kind', 'SUPPORT').orWhereNotNull('t.escalated_at').orWhere('t.watched', 1)).whereNotNull('t.last_message_at');
    if (q.status === 'LATE') base.whereNotNull('t.waiting_since').whereNotNull('t.escalated_at');
    else if (q.status) base.where('t.status', q.status);
    if (q.mine) base.where('t.assigned_to', actor.id);
    if (q.search) base.whereRaw('COALESCE(u.name, t.guest_name) LIKE ?', [`%${q.search.replace(/[%_\\]/g, '')}%`]);
    const total = Number(((await base.clone().count({ n: '*' })) as { n: number }[])[0].n);
    const rows = (await this.hubSelect(base)
      // asked to be called first, then waiting past the limit, then unread, then newest
      .orderByRaw('(t.call_asked_at IS NOT NULL) DESC, (t.waiting_since IS NOT NULL AND t.escalated_at IS NOT NULL) DESC, (t.unread_other > 0) DESC, t.last_message_at DESC')
      .limit(q.perPage)
      .offset((q.page - 1) * q.perPage)) as Record<string, unknown>[];
    const items = await Promise.all(rows.map((r) => this.fullRow(r)));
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

  private async fullRow(r: Record<string, unknown>): Promise<SupportThreadRow> {
    const c = { ...r, partner_id: r.partner_id === null ? null : Number(r.partner_id) } as unknown as ConvRow;
    const ts = (v: Date | string): string => (v instanceof Date ? v.toISOString() : String(v));
    const e = c.escalated_at ? await this.silentSide(c) : null;
    const online = await this.presence.isOnline(c.user_id === null ? -Number(c.id) : Number(c.user_id));
    return {
      ...this.row(r),
      online,
      canCall: c.user_id !== null && (online || (await this.notify.reachesPhone(Number(c.user_id)))),
      escalated: e && c.escalated_at ? { ...e, at: ts(c.escalated_at), open: Boolean(c.waiting_since), waitingSince: c.waiting_since ? ts(c.waiting_since) : null } : null,
    };
  }

  private row(r: Record<string, unknown>): SupportThreadRow {
    const ts = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));
    return {
      id: Number(r.id),
      userId: r.user_id === null ? null : Number(r.user_id),
      userName: (r.user_name as string | null) ?? (r.guest_name as string | null) ?? null,
      userRole: r.user_id === null ? 'GUEST' : String(r.user_role),
      village: (r.village_hi as string | null) ?? (r.village as string | null) ?? null,
      status: r.status as SupportThreadRow['status'],
      assignedTo: r.assigned_to === null ? null : Number(r.assigned_to),
      assignedName: (r.assigned_name as string | null) ?? null,
      lastMessageAt: ts(r.last_message_at),
      lastPreview: (r.last_preview as string | null) ?? null,
      lastSide: (r.last_side as SupportThreadRow['lastSide']) ?? null,
      // in someone else's talk the count belongs to the other person, not to customer care
      unreadStaff: r.kind === 'SUPPORT' ? Number(r.unread_other) : 0,
      callAskedAt: ts(r.call_asked_at),
      kind: r.kind as ChatKind,
      escalated: null,
    };
  }

  async staffRow(id: number): Promise<SupportThreadRow> {
    const r = (await this.hubSelect(this.db('conversations as t').leftJoin('users as u', 'u.id', 't.user_id').where({ 't.id': id })).first()) as Record<string, unknown> | undefined;
    if (!r || (r.kind !== 'SUPPORT' && !r.escalated_at && !Number(r.watched))) throw notFound();
    return this.fullRow(r);
  }

  async staffThread(id: number, actor: AuthUser, before: number | null): Promise<SupportThreadRow & ChatView> {
    const row = await this.staffRow(id);
    const { seat } = await this.access(id, actor);
    if (seat !== 'STAFF') throw notFound();
    const v = await this.view(id, actor, before);
    // reading two other people's talk leaves a trace
    if (v.kind !== 'SUPPORT' && !before) await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'support.read_escalated', entityType: 'conversation', entityId: id, after: { about: row.escalated?.about } });
    return { ...row, ...v };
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
    if (c.kind !== 'SUPPORT' && !c.escalated_at && !Number(c.watched)) throw notFound();
    const patch: Record<string, unknown> = {};
    if (b.status) Object.assign(patch, b.status === 'CLOSED' ? { status: 'CLOSED', closed_at: this.db.fn.now(), closed_by: actor.id, waiting_since: null, call_asked_at: null } : { status: 'OPEN', closed_at: null, closed_by: null });
    if (b.assignedTo !== undefined) {
      if (b.assignedTo !== null) {
        const s = await this.db('users').where({ id: b.assignedTo }).whereIn('role', ['ADMIN', 'SUPERVISOR']).where({ status: 'ACTIVE' }).first('id');
        if (!s) throw rule('यह स्टाफ नहीं है', undefined, 'Not an active staff member');
      }
      patch.assigned_to = b.assignedTo;
    }
    if (Object.keys(patch).length) {
      await this.db('conversations').where({ id }).update(patch);
      if (b.status === 'CLOSED') await this.escalations.resolve('CHAT_REPLY', id, 'CLOSED', actor.id);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'support.update', entityType: 'conversation', entityId: id, before: { status: c.status, assignedTo: c.assigned_to }, after: b, ip });
    }
    return this.staffRow(id);
  }

  async purgeOld(): Promise<number> {
    const days = Math.max(30, await this.settings.int('support_retention_days', 365));
    return this.db('conversation_messages').where('created_at', '<', this.db.raw('NOW() - INTERVAL ? DAY', [days])).limit(500).delete();
  }
}
