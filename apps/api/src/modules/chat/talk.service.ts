import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { TALK_SPEC, mayStart, resolveTalk, type Talk, type TalkAdminView, type TalkRule, type TalkService as Service } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { rule as refuse } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';

/** What the rules need to know of a conversation. */
export type TalkRef = { kind: string; partner_id: number | null; order_id?: number | null; seller_id?: number | null; ride_id?: number | null; deal_id?: number | null; care_booking_id?: number | null };
/** own category first, then the one it belongs to */
type Chain = string[];

const FRESH_MS = 10_000;

/** C301 — reads the owner's rules (shared `talk.ts` decides) and finds which service, category and person a talk is about. */
@Injectable()
export class TalkService {
  private kept: { at: number; rules: TalkRule[] } | null = null;

  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async rules(): Promise<TalkRule[]> {
    if (this.kept && Date.now() - this.kept.at < FRESH_MS) return this.kept.rules;
    const rows = (await this.db('talk_rules').select('service', 'scope', 'ref_key', 'chat_by', 'call_by', 'watch', 'handler_id')) as Record<string, unknown>[];
    const rules = rows.map((r) => ({ service: r.service, scope: r.scope, refKey: String(r.ref_key), chat: r.chat_by, call: r.call_by, watch: r.watch, handlerId: r.handler_id === null ? null : Number(r.handler_id) }) as TalkRule);
    this.kept = { at: Date.now(), rules };
    return rules;
  }
  /** Tests and the panel: the next question reads the table. */
  forget(): void {
    this.kept = null;
  }

  async decide(service: Service, chains: Chain[], partnerId: number | null): Promise<Talk> {
    const rules = await this.rules();
    const has = (key: string): boolean => rules.some((r) => r.service === service && r.scope === 'CATEGORY' && r.refKey === key);
    const keys = [...new Set(chains.map((c) => c.find(has) ?? c[0]!).filter(Boolean))];
    return resolveTalk(rules, service, keys, partnerId === null ? null : String(partnerId));
  }

  /** Customer care talks to everybody at any time: null. */
  async forTalk(c: TalkRef, conn: Knex | Knex.Transaction = this.db): Promise<{ service: Service; talk: Talk } | null> {
    if (c.kind === 'SUPPORT') return null;
    const [service, chains] = await this.about(c, conn);
    return { service, talk: await this.decide(service, chains, c.partner_id === null ? null : Number(c.partner_id)) };
  }

  private async about(c: TalkRef, conn: Knex | Knex.Transaction): Promise<[Service, Chain[]]> {
    switch (c.kind) {
      case 'ORDER_SELLER':
        return ['ORDER_SHOP', await this.productChains(conn, Number(c.order_id ?? 0), Number(c.seller_id ?? 0))];
      case 'ORDER_RIDER': {
        const o = (await conn('orders').where({ id: c.order_id ?? 0 }).first('order_type')) as { order_type: string } | undefined;
        return [o?.order_type === 'SERVICE' ? 'JOB' : 'ORDER_RIDER', await this.productChains(conn, Number(c.order_id ?? 0))];
      }
      case 'RIDE': {
        const r = (await conn('rides').where({ id: c.ride_id ?? 0 }).first('vehicle_kind')) as { vehicle_kind: string } | undefined;
        return ['RIDE', r ? [[r.vehicle_kind]] : []];
      }
      case 'DEAL': {
        const d = (await conn('deals as d').leftJoin('ride_vehicles as v', 'v.id', 'd.vehicle_id').leftJoin('work_ads as a', 'a.id', 'd.ad_id').where('d.id', c.deal_id ?? 0).first('d.kind', 'v.kind as vehicle', 'a.type_id')) as { kind: string; vehicle: string | null; type_id: number | null } | undefined;
        return d?.kind === 'WORK' ? ['WORK', d.type_id ? [[String(d.type_id)]] : []] : ['LATER_RIDE', d?.vehicle ? [[d.vehicle]] : []];
      }
      case 'MED':
        return ['MED', []];
      case 'MED_RIDER':
        return ['MED_RIDER', []];
      case 'CARE': {
        const x = (await conn('care_bookings as b').join('care_centres as k', 'k.seller_id', 'b.seller_id').where('b.id', c.care_booking_id ?? 0).first('k.kind')) as { kind: string } | undefined;
        return [x?.kind === 'HOSPITAL' ? 'HOSPITAL' : 'LAB', []];
      }
      case 'CONSULT':
        return ['DOCTOR', await this.deptChains(conn, Number(c.partner_id ?? 0))];
      default:
        return ['LAND', []];
    }
  }

  private async productChains(conn: Knex | Knex.Transaction, orderId: number, sellerId = 0): Promise<Chain[]> {
    const q = conn('order_items as i').join('products as p', 'p.id', 'i.product_id').join('categories as c', 'c.id', 'p.category_id').where({ 'i.order_id': orderId, 'i.is_removed': 0 }).distinct('c.id', 'c.parent_id');
    if (sellerId) q.where('i.seller_id', sellerId);
    return ((await q) as { id: number; parent_id: number | null }[]).map((r) => (r.parent_id ? [String(r.id), String(r.parent_id)] : [String(r.id)]));
  }
  private async deptChains(conn: Knex | Knex.Transaction, doctorId: number): Promise<Chain[]> {
    const rows = (await conn('doctor_dept_map as m').join('doctor_depts as d', 'd.id', 'm.dept_id').where('m.doctor_id', doctorId).select('d.id', 'd.parent_id')) as { id: number; parent_id: number | null }[];
    return rows.map((r) => (r.parent_id ? [String(r.id), String(r.parent_id)] : [String(r.id)]));
  }

  /** The two buttons on the cards of a list: what this customer may begin with each person. */
  async buttons<T>(service: Service, cards: T[], of: (c: T) => { partner: number; category: string }): Promise<(T & { talk: { chat: boolean; call: boolean } })[]> {
    const [chatOn, callOn] = [await this.settings.feature('support_chat'), await this.settings.feature('voice_call')];
    return Promise.all(
      cards.map(async (c) => {
        const x = of(c);
        const t = await this.decide(service, [[x.category]], x.partner);
        return { ...c, talk: { chat: chatOn && mayStart(t.chat, 'CUSTOMER'), call: chatOn && callOn && mayStart(t.call, 'CUSTOMER') } };
      }),
    );
  }

  // ── Global Admin ──
  async admin(): Promise<TalkAdminView> {
    this.forget();
    const rules = await this.rules();
    const named = (rows: { id: number; name: string; name_hi: string | null }[]): { key: string; hi: string; en: string }[] => rows.map((r) => ({ key: String(r.id), hi: r.name_hi ?? r.name, en: r.name }));
    const vehicles = (['BIKE', 'SCOOTY', 'ERICKSHAW', 'AUTO', 'TAXI', 'BOLERO'] as const).map((k, i) => ({ key: k, hi: ['बाइक', 'स्कूटी', 'बैटरी रिक्शा', 'ऑटो', 'कार', 'बोलेरो'][i]!, en: ['Bike', 'Scooty', 'Battery rickshaw', 'Auto', 'Car', 'Bolero'][i]! }));
    const [goods, jobs, work, depts, staff] = await Promise.all([
      this.db('categories').where({ is_active: 1 }).where('worker_booking', 0).orderBy([{ column: 'parent_id' }, { column: 'sort_order' }]).select('id', 'name', 'name_hi'),
      this.db('categories').where({ is_active: 1 }).where('worker_booking', 1).orderBy('sort_order').select('id', 'name', 'name_hi'),
      this.db('work_types').orderBy('sort_order').select('id', 'name', 'name_hi'),
      this.db('doctor_depts').whereNull('parent_id').orderBy('sort_order').select('id', 'name', 'name_hi'),
      this.db('users').whereIn('role', ['ADMIN', 'SUPERVISOR']).where({ status: 'ACTIVE' }).orderBy('name').select('id', 'name'),
    ]);
    const people = [...new Set(rules.filter((r) => r.scope === 'LISTING').map((r) => Number(r.refKey)))];
    const names = people.length ? ((await this.db('users').whereIn('id', people).select('id', 'name')) as { id: number; name: string | null }[]) : [];
    return {
      rules,
      categories: { ORDER_RIDER: named(goods), ORDER_SHOP: named(goods), JOB: named(jobs), WORK: named(work), RIDE: vehicles, LATER_RIDE: vehicles, DOCTOR: named(depts) },
      people: Object.fromEntries(names.map((n) => [String(n.id), n.name ?? `#${n.id}`])),
      handlers: (staff as { id: number; name: string | null }[]).map((s) => ({ id: Number(s.id), name: s.name ?? `#${s.id}` })),
    };
  }

  /** Everything empty = the row goes, and the step above counts again. */
  async save(r: TalkRule, actor: AuthUser, ip: string): Promise<void> {
    const spec = TALK_SPEC[r.service];
    if (r.scope === 'ALL' ? r.refKey !== '' : !r.refKey) throw refuse('किस पर लागू करना है, चुनें', { field: 'refKey' }, 'Choose what it applies to');
    if (r.scope === 'CATEGORY' && !spec.category) throw refuse('इस सेवा में श्रेणी नहीं है', { field: 'scope' }, 'This service has no categories');
    if (r.scope === 'LISTING' && !(await this.db('users').where({ id: Number(r.refKey) || 0 }).first('id'))) throw refuse('यह व्यक्ति नहीं मिला', { field: 'refKey' }, 'This person was not found');
    if (spec.noCall && r.call && r.call !== 'OFF') throw refuse('डॉक्टर से वीडियो कॉल बुकिंग के समय होती है, यहाँ से कॉल चालू नहीं होगी', { field: 'call' }, 'A doctor is called on video in the booked time; calls cannot be switched on here');
    if (spec.private && r.watch === 'ALWAYS') throw refuse('डॉक्टर और मरीज़ की बात कोई और नहीं देखता', { field: 'watch' }, 'What a patient tells the doctor is not watched');
    if (r.handlerId !== null && !(await this.db('users').where({ id: r.handlerId, status: 'ACTIVE' }).whereIn('role', ['ADMIN', 'SUPERVISOR']).first('id'))) throw refuse('यह स्टाफ नहीं है', { field: 'handlerId' }, 'Not an active staff member');
    const key = { service: r.service, scope: r.scope, ref_key: r.refKey };
    const before = await this.db('talk_rules').where(key).first('chat_by', 'call_by', 'watch', 'handler_id');
    if (!r.chat && !r.call && !r.watch && r.handlerId === null) await this.db('talk_rules').where(key).delete();
    else await this.db('talk_rules').insert({ ...key, chat_by: r.chat, call_by: r.call, watch: r.watch, handler_id: r.handlerId, updated_by: actor.id }).onConflict(['service', 'scope', 'ref_key']).merge(['chat_by', 'call_by', 'watch', 'handler_id', 'updated_by']);
    this.forget();
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'talk.rule', entityType: 'talk_rule', entityId: `${r.service}:${r.scope}:${r.refKey}`, before: before ?? null, after: { chat: r.chat, call: r.call, watch: r.watch, handlerId: r.handlerId }, ip });
  }
}
