import { randomUUID } from 'node:crypto';
import { turnCredential } from '@fb/shared-types/dist/call/turn';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { quietText, type CallEndReason, type CallLogRow, type CallNow, type CallSession, type IceServer } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { conflict, notFound, rule } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { Log } from '../../common/logger';
import { signToken, verifyToken } from '../../common/utils/hash';
import { ENV, type Env } from '../../config/config.module';
import { SettingsService } from '../settings/settings.service';
import { NotificationService } from '../notifications/notification.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { ChatService, type ConvRow, type Seat } from './chat.service';

/** One call in flight. The API is a single process (one container), so the live state is kept in memory; the row is the log. */
type Live = {
  id: number;
  uuid: string;
  conv: ConvRow;
  callerId: number;
  callerSeat: Seat;
  calleeId: number;
  callerName: string;
  ringSec: number;
  status: 'RINGING' | 'ACTIVE';
  answeredAt: number | null;
  endsAt: number | null;
  timer: ReturnType<typeof setTimeout>;
  /** v2 P9d-3 — a doctor consultation: video, its own length limit */
  video: boolean;
  maxSec: number;
  /** v2 P12b — which page / phone holds each side (null = an older client that does not say) */
  devices: Map<number, string | null>;
  /** last sign of life of each side while the call is on; only for clients that ask /calls/current */
  seen: Map<number, number>;
  /** what was sent to each person, numbered: a client whose live connection dropped fetches what it missed */
  outbox: Map<number, { seq: number; type: Signal['type']; data: Record<string, unknown> }[]>;
  watch: ReturnType<typeof setInterval> | null;
};
/** How long it rings when only a push can reach him. */
const AWAY_RING_SEC = 45;
/** Signals kept for one person of one call. A normal call needs 10–30. */
const OUTBOX = 300;
/** A page that was closed without a word must not keep the other side (and both lines) waiting until the limit. */
const GONE_MS = 40_000;

export type Signal = { type: 'offer' | 'answer' | 'ice' | 'restart'; data: Record<string, unknown> };

/**
 * v2 P6b — in-app voice call (owner 19 Dec, C134–C136). Who may call whom comes from ChatService (customer care → anyone,
 * nobody → customer care (C240), customer ↔ whoever serves him while that is on). Audio only; the server
 * ends every call at `call_max_seconds` and every unanswered ring at `call_ring_seconds` — the phones cannot stretch it.
 * Signalling (SDP, ICE) only passes through, between the two people of the call. Nothing is recorded (C136): the
 * `calls` row is who, when and how long.
 */
@Injectable()
export class CallService implements OnModuleInit, OnModuleDestroy {
  private readonly live = new Map<string, Live>();
  private readonly busy = new Map<number, string>();

  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly chat: ChatService,
    private readonly settings: SettingsService,
    private readonly gateway: TrackingGateway,
    private readonly notify: NotificationService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** A restart drops every call in flight — close their rows so the log never shows a call as still going. */
  async onModuleInit(): Promise<void> {
    await this.db('calls').whereIn('status', ['RINGING', 'ACTIVE']).update({ status: 'FAILED', end_reason: 'RESTART', ended_at: this.db.fn.now() }).catch(() => undefined);
  }

  onModuleDestroy(): void {
    this.reset();
  }

  private async gate(): Promise<void> {
    await this.chat.gate();
    // he is signed in and pressed a call button: "not found" would tell him nothing
    if (!(await this.settings.feature('voice_call'))) throw conflict('कॉल की सुविधा अभी बंद है', { reason: 'OFF' }, 'Voice calls are switched off');
  }

  /** STUN from settings + TURN with a short-lived credential (coturn `use-auth-secret`): never the secret itself. */
  async iceFor(userId: number, ttlSec: number): Promise<IceServer[]> {
    const out: IceServer[] = [];
    const stun = (await this.settings.str('stun_urls', '')).split(',').map((x) => x.trim()).filter((x) => /^stuns?:\S+$/.test(x));
    if (stun.length) out.push({ urls: stun });
    const turn = (await this.settings.str('turn_url', '')).split(',').map((x) => x.trim()).filter((x) => /^turns?:\S+$/.test(x));
    if (turn.length && (await this.settings.hasSecret('turn_secret'))) {
      // Shared relay (C139): this site's own tenant + secret; the client gets a pair that dies after this call.
      const { username, credential } = turnCredential({ secret: (await this.settings.secret('turn_secret')).trim(), tenant: await this.settings.str('turn_tenant', 'fb'), userId, ttlSec });
      out.push({ urls: turn, username, credential });
    }
    return out;
  }

  private async limits(): Promise<{ maxSec: number; ringSec: number }> {
    const [maxSec, ringSec] = await Promise.all([this.settings.int('call_max_seconds', 120), this.settings.int('call_ring_seconds', 30)]);
    return { maxSec: Math.min(Math.max(maxSec, 30), 1800), ringSec: Math.min(Math.max(ringSec, 10), 90) };
  }

  /** The other person of a call, from where `userId` stands. */
  private other(l: Live, userId: number): number {
    return userId === l.callerId ? l.calleeId : l.callerId;
  }

  /** The same account on both phones: the commonest way to "test" a call, and it can never connect. */
  private static self(): Error {
    return conflict('दोनों तरफ़ एक ही खाता है — कॉल के लिए दूसरे नंबर से लॉगिन करें', { reason: 'SELF' }, 'Both sides are the same account — sign in with another number to call');
  }

  private find(uuid: string, u: AuthUser): Live {
    const l = this.live.get(uuid);
    if (!l) throw conflict('यह कॉल ख़त्म हो चुकी है', { reason: 'GONE' }, 'This call is over');
    if (l.callerId !== u.id && l.calleeId !== u.id) throw notFound();
    return l;
  }

  async start(conversationId: number, u: AuthUser, device: string | null = null): Promise<CallSession> {
    await this.gate();
    const night = await this.notify.quietNow();
    if (night) throw conflict(quietText(night, 'hi'), { reason: 'NIGHT' }, quietText(night, 'en'));
    const { c, seat } = await this.chat.access(conversationId, u);
    if (c.kind === 'CONSULT') throw notFound(); // consultations ring through /consultations/:no/call (their own rules)
    const st = await this.chat.state(c, seat);
    if (!st.active) throw rule('यह ऑर्डर पूरा हो गया — अब बात कस्टमर केयर से करें', { reason: 'ORDER_OVER' }, 'This order is over — talk to customer care');
    if (c.kind === 'SUPPORT' && seat === 'USER') throw conflict('कस्टमर केयर आपको ख़ुद कॉल करेगा — चैट में "मुझे कॉल करें" दबाएँ', { reason: 'ASK_CALL' }, 'Customer care will call you — press "Call me" in the chat');
    if (!st.canCall) throw conflict('सामने वाला अभी ऑनलाइन नहीं है', { reason: 'OFFLINE' }, 'The other side is not online');
    const calleeId = c.kind === 'SUPPORT' ? Number(c.user_id) : seat === 'USER' ? Number(c.partner_id) : Number(c.user_id);
    const callerName = seat === 'STAFF' ? 'कस्टमर केयर' : await this.chat.peerName(c, seat === 'USER' ? 'PARTNER' : 'USER');
    const { maxSec } = await this.limits();
    return this.begin(c, u, calleeId, callerName, await this.chat.peerName(c, seat), maxSec, false, device);
  }

  /**
   * v2 P9d-3 (C159) — a doctor consultation's video call. The caller (patient or doctor) was already checked by
   * ConsultationsService: his own consultation, confirmed, inside its time window, the other side online.
   */
  async startConsult(c: ConvRow, u: AuthUser, callerName: string, peerName: string, device: string | null = null): Promise<CallSession> {
    const calleeId = u.id === Number(c.user_id) ? Number(c.partner_id) : Number(c.user_id);
    const maxSec = Math.min(Math.max(await this.settings.int('doctor_call_max_seconds', 600), 60), 1800);
    return this.begin(c, u, calleeId, callerName, peerName, maxSec, true, device);
  }

  private async begin(c: ConvRow, u: AuthUser, calleeId: number, callerName: string, peerName: string, maxSec: number, video: boolean, device: string | null): Promise<CallSession> {
    if (calleeId === u.id) throw CallService.self();
    if (this.busy.has(u.id) || this.busy.has(calleeId)) throw conflict('अभी दूसरी कॉल चल रही है', { reason: 'BUSY' }, 'A call is already going on');
    const limits = await this.limits();
    // his app is closed: a push wakes the phone, he unlocks it and the app opens — that takes longer than a tap
    const away = !this.gateway.isConnected(calleeId);
    const ringSec = away && !(await this.chat.isHere(calleeId)) ? Math.max(limits.ringSec, AWAY_RING_SEC) : limits.ringSec;
    const uuid = randomUUID();
    const [id] = await this.db('calls').insert({ call_uuid: uuid, conversation_id: c.id, caller_id: u.id, callee_id: calleeId, status: 'RINGING' });
    const l: Live = {
      id: Number(id),
      uuid,
      conv: c,
      callerId: u.id,
      callerSeat: (u.id === Number(c.user_id) ? 'USER' : c.kind === 'SUPPORT' ? 'STAFF' : 'PARTNER') as Seat,
      calleeId,
      callerName,
      ringSec,
      status: 'RINGING',
      answeredAt: null,
      endsAt: null,
      timer: setTimeout(() => void this.finish(uuid, 'NO_ANSWER', null), ringSec * 1000),
      video,
      maxSec,
      devices: new Map([[u.id, device]]),
      seen: new Map(),
      outbox: new Map(),
      watch: null,
    };
    this.live.set(uuid, l);
    this.busy.set(u.id, uuid);
    this.busy.set(calleeId, uuid);
    this.gateway.emitChat(calleeId, 'call.ring', { callId: uuid, conversationId: c.id, fromName: callerName, ringSec, maxSec, video });
    // his phone rings like for any call, also when the app is closed or only seems connected; a browser only if nothing else hears it
    void this.notify.pushNow(
      calleeId,
      { title: `📞 ${callerName}`, body: video ? 'वीडियो कॉल आ रही है' : 'कॉल आ रही है', linkUrl: '/', data: { kind: 'call', callId: uuid, ringSec: String(ringSec), declineKey: signToken({ c: uuid, u: calleeId }, this.env.APP_SECRET) }, ttlSec: ringSec },
      { web: away },
    );
    return { callId: uuid, conversationId: c.id, peerName, ice: await this.iceFor(u.id, maxSec + ringSec + 60), maxSec, ringSec, endsAt: null, video };
  }

  /** Customer care calls anyone — even someone who never wrote (their customer-care conversation is made on the spot). */
  async staffCall(actor: AuthUser, userId: number, device: string | null = null): Promise<CallSession> {
    await this.gate();
    if (userId === actor.id) throw CallService.self();
    if (!(await this.db('users').where({ id: userId }).first('id'))) throw notFound();
    const c = await this.chat.supportFor(userId);
    return this.start(c.id, actor, device);
  }

  async answer(uuid: string, u: AuthUser, device: string | null = null): Promise<CallSession> {
    const l = this.find(uuid, u);
    if (!l.video) await this.gate(); // a consultation call is governed by the doctor switch (checked when it rang)
    if (l.callerId === u.id) throw CallService.self();
    // his own answer got through but the reply was lost: the same page asks again
    if (l.status === 'ACTIVE' && l.calleeId === u.id && device !== null && l.devices.get(u.id) === device) return this.answeredSession(l, u.id);
    if (l.status !== 'RINGING') throw conflict('यह कॉल अब नहीं है', { reason: 'GONE' }, 'This call is no longer ringing');
    if (this.busy.has(u.id) && this.busy.get(u.id) !== uuid) throw conflict('अभी दूसरी कॉल चल रही है', { reason: 'BUSY' }, 'A call is already going on');
    const maxSec = l.maxSec;
    l.status = 'ACTIVE';
    l.answeredAt = Date.now();
    l.endsAt = l.answeredAt + maxSec * 1000;
    clearTimeout(l.timer);
    l.timer = setTimeout(() => void this.finish(uuid, 'MAX', null), maxSec * 1000);
    l.devices.set(u.id, device);
    l.watch = setInterval(() => this.lookForGone(l), 5000);
    l.watch.unref();
    await this.db('calls').where({ id: l.id }).update({ status: 'ACTIVE', answered_at: this.db.fn.now() });
    this.hush(l);
    // his own other tabs and phones stop ringing (the page that answered is past ringing)
    if (device !== null) this.gateway.emitChat(u.id, 'call.end', { callId: uuid, reason: 'TAKEN', device });
    if (l.conv.kind === 'SUPPORT') await this.chat.callDone(l.conv.id);
    this.gateway.emitChat(l.callerId, 'call.answer', { callId: uuid, endsAt: new Date(l.endsAt).toISOString(), leftMs: l.endsAt - Date.now() });
    return this.answeredSession(l, u.id);
  }

  private async answeredSession(l: Live, userId: number): Promise<CallSession> {
    return {
      callId: l.uuid,
      conversationId: l.conv.id,
      peerName: l.callerName,
      ice: await this.iceFor(userId, l.maxSec + 60),
      maxSec: l.maxSec,
      ringSec: l.ringSec,
      endsAt: l.endsAt ? new Date(l.endsAt).toISOString() : null,
      leftMs: l.endsAt ? l.endsAt - Date.now() : null, // a phone's own clock may be minutes wrong: it counts from this
      video: l.video,
    };
  }

  /**
   * v2 P12b — "what is going on with my call?" The socket is the fast way; this is the sure one.
   */
  async current(u: AuthUser, device: string | null, after: number): Promise<CallNow | null> {
    const uuid = this.busy.get(u.id);
    const l = uuid ? this.live.get(uuid) : undefined;
    if (!l) return null;
    const side = l.callerId === u.id ? ('CALLER' as const) : ('CALLEE' as const);
    const holder = l.devices.get(u.id) ?? null;
    const here = device !== null && holder === device;
    if (here) l.seen.set(u.id, Date.now());
    return {
      callId: l.uuid,
      status: l.status,
      side,
      device: holder,
      leftMs: l.endsAt ? l.endsAt - Date.now() : null,
      ring: side === 'CALLEE' && l.status === 'RINGING' ? { callId: l.uuid, conversationId: l.conv.id, fromName: l.callerName, ringSec: l.ringSec, maxSec: l.maxSec, video: l.video } : null,
      signals: here ? (l.outbox.get(u.id) ?? []).filter((x) => x.seq > after) : [],
    };
  }

  private lookForGone(l: Live): void {
    for (const id of [l.callerId, l.calleeId]) {
      const at = l.seen.get(id);
      if (at !== undefined && Date.now() - at > GONE_MS) return void this.finish(l.uuid, 'FAILED', null);
    }
  }

  /** The voice is really through (told once by each side). */
  async connected(uuid: string, u: AuthUser, via: 'DIRECT' | 'RELAY' | null): Promise<void> {
    const l = this.live.get(uuid);
    if (!l || l.status !== 'ACTIVE' || (l.callerId !== u.id && l.calleeId !== u.id)) throw notFound();
    await this.db('calls').where({ id: l.id }).whereNull('connected_at').update({ connected_at: this.db.fn.now(), via });
  }

  /** Another tab or phone of the same person must not touch a call that this one holds. */
  private foreign(l: Live, u: AuthUser, device: string | null): boolean {
    const holder = l.devices.get(u.id);
    return device !== null && holder !== undefined && holder !== null && holder !== device;
  }

  /** SDP / ICE pass straight to the other person of an answered call, numbered in the order they came. */
  async signal(uuid: string, u: AuthUser, list: Signal[], device: string | null = null): Promise<void> {
    const l = this.find(uuid, u);
    if (l.status !== 'ACTIVE' || this.foreign(l, u, device)) throw conflict('कॉल अभी जुड़ी नहीं', { reason: 'NOT_ACTIVE' }, 'The call is not connected');
    const to = this.other(l, u.id);
    const box = l.outbox.get(to) ?? [];
    l.outbox.set(to, box);
    for (const s of list) {
      const x = { seq: (box.at(-1)?.seq ?? 0) + 1, type: s.type, data: s.data };
      box.push(x);
      if (box.length > OUTBOX) box.shift();
      this.gateway.emitChat(to, 'call.signal', { callId: uuid, ...x });
    }
  }

  /** The phones that ring by push fall silent. */
  private hush(l: Live): void {
    void this.notify.pushNow(l.calleeId, { title: '', body: '', data: { kind: 'call_end', callId: l.uuid }, ttlSec: 60 }, { web: false });
  }

  /** "Decline" on the lock screen: the app is not running, so the phone sends back the note that came with the ring. */
  async decline(key: string): Promise<void> {
    const k = verifyToken<{ c: string; u: number }>(key, this.env.APP_SECRET);
    const l = k ? this.live.get(k.c) : undefined;
    if (!k || !l || l.calleeId !== k.u || l.status !== 'RINGING') return;
    await this.finish(k.c, 'REJECTED', null);
  }

  async end(uuid: string, u: AuthUser, why: 'HANGUP' | 'REJECTED' | 'FAILED', device: string | null = null): Promise<void> {
    const l = this.find(uuid, u);
    if (this.foreign(l, u, device)) return;
    // "Decline" pressed on a page that had not heard yet that the call was answered elsewhere
    if (l.status === 'ACTIVE' && why === 'REJECTED') return;
    const reason: CallEndReason = l.status === 'RINGING' ? (u.id === l.callerId ? 'CANCELLED' : 'REJECTED') : why === 'FAILED' ? 'FAILED' : 'HANGUP';
    await this.finish(uuid, reason, u.id);
  }

  private async finish(uuid: string, reason: CallEndReason, by: number | null): Promise<void> {
    const l = this.live.get(uuid);
    if (!l) return;
    this.live.delete(uuid);
    clearTimeout(l.timer);
    if (l.watch) clearInterval(l.watch);
    for (const id of [l.callerId, l.calleeId]) if (this.busy.get(id) === uuid) this.busy.delete(id);
    const status = l.status === 'ACTIVE' ? (reason === 'FAILED' ? 'FAILED' : 'ENDED') : reason === 'REJECTED' ? 'REJECTED' : 'MISSED';
    const duration = l.answeredAt ? Math.round((Date.now() - l.answeredAt) / 1000) : null;
    await this.db('calls')
      .where({ id: l.id })
      .update({ status, ended_at: this.db.fn.now(), duration_sec: duration, end_reason: reason })
      .catch((e: unknown) => Log.warn('call.log_failed', { callId: l.id, err: String(e) }));
    if (l.status === 'RINGING') this.hush(l);
    const payload = { callId: uuid, reason };
    for (const id of [l.callerId, l.calleeId]) if (id !== by) this.gateway.emitChat(id, 'call.end', payload);
    // he never heard it, or was too late: say who it was
    if (status === 'MISSED') {
      await this.notify
        .send({ userId: l.calleeId, type: 'call.missed', title: 'कॉल छूट गई', body: l.callerName, linkUrl: await this.chat.linkFor(l.conv, l.callerSeat === 'USER' ? 'PARTNER' : 'USER'), channels: ['IN_APP', 'PUSH'], dedupeKey: `callmissed:${uuid}` })
        .catch(() => undefined);
    }
  }

  /** Customer care: the call log (who, when, how long — never the audio). */
  async log(page: number, limit: number): Promise<{ rows: CallLogRow[]; total: number }> {
    const base = this.db('calls as k').join('conversations as c', 'c.id', 'k.conversation_id');
    const [{ n }] = (await base.clone().count({ n: '*' })) as { n: number }[];
    const rows = (await base
      .clone()
      .leftJoin('users as a', 'a.id', 'k.caller_id')
      .leftJoin('users as b', 'b.id', 'k.callee_id')
      .orderBy('k.id', 'desc')
      .limit(limit)
      .offset((page - 1) * limit)
      .select('k.id', 'k.started_at', 'k.status', 'k.duration_sec', 'k.end_reason', 'k.connected_at', 'k.via', 'c.kind', 'a.name as caller_name', 'a.role as caller_role', 'b.name as callee_name', 'b.role as callee_role')) as Record<string, unknown>[];
    const who = (name: unknown, role: unknown): string => `${(name as string | null) ?? '—'}${role ? ` (${String(role)})` : ''}`;
    return {
      total: Number(n),
      rows: rows.map((r) => ({
        id: Number(r.id),
        at: r.started_at instanceof Date ? r.started_at.toISOString() : String(r.started_at),
        callerName: who(r.caller_name, r.caller_role),
        calleeName: r.callee_name === undefined || r.callee_name === null ? null : who(r.callee_name, r.callee_role),
        kind: r.kind as CallLogRow['kind'],
        status: r.status as CallLogRow['status'],
        durationSec: r.duration_sec === null ? null : Number(r.duration_sec),
        endReason: (r.end_reason as string | null) ?? null,
        connected: r.connected_at !== null,
        via: (r.via as CallLogRow['via']) ?? null,
      })),
    };
  }

  /** Shutdown and tests. */
  reset(): void {
    for (const l of this.live.values()) {
      clearTimeout(l.timer);
      if (l.watch) clearInterval(l.watch);
    }
    this.live.clear();
    this.busy.clear();
  }
}
