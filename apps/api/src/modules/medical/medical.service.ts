import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { monthEnd, type MedForm, type MedItemCard, type MedItemMine, type MedStoreCard, type MedStoreMine } from '@fb/shared-types';
import { FeedbackService } from '../feedback/feedback.service';
import { KNEX } from '../../database/knex.provider';
import { AppError, conflict, notFound } from '../../common/errors';
import { dateOnly, istDate } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';

export type Row = Record<string, unknown>;
export const rule = (hi: string, en: string, field?: string): AppError => new AppError('BUSINESS_RULE', { reason: hi, reasonEn: en }, field ? { field } : undefined);
const PAGE = 24;
const MAX_ITEMS = 2000;

export type ItemInput = { name: string; salt: string; company: string; form: MedForm; pack: string; price: number; stockQty: number; rxRequired: boolean; expiry: string; consent: true };
export type StoreInput = { isOpen: boolean; deliveryFee: number; deliveryMin: number };

/**
 * v2 P14g (C194, C203, C204) — the stores and what they sell. The platform is not the seller: every line belongs to a verified
 * store, is priced and stocked by it, and is shown with its name. A store whose licence date has passed, or which the admin
 * stopped, disappears by itself from every list.
 */
@Injectable()
export class MedicalService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly feedback: FeedbackService,
  ) {}

  async gate(): Promise<void> {
    if (!(await this.settings.feature('medstore'))) throw notFound();
  }

  /** Stores customers may see. Synchronous on purpose: a query builder must not be awaited by accident. */
  live(conn: Knex | Knex.Transaction = this.db): Knex.QueryBuilder {
    return conn('med_stores as m').join('sellers as s', 's.id', 'm.seller_id').where('s.status', 'ACTIVE').whereNotNull('s.user_id').whereNull('m.blocked_reason').where('m.licence_till', '>=', istDate());
  }
  private async lastDay(): Promise<string> {
    return istDate(new Date(Date.now() + (await this.settings.int('med_min_expiry_days', 30)) * 86_400_000));
  }
  private async sellable(): Promise<Knex.QueryBuilder[]> {
    // wrapped in an array: returning the builder itself from an async function would run it
    return [this.live().join('med_items as i', 'i.seller_id', 'm.seller_id').where({ 'i.status': 'LIVE', 'i.is_on': 1 }).where('i.expiry', '>=', await this.lastDay())];
  }

  // ── public ──
  async stores(): Promise<MedStoreCard[]> {
    await this.gate();
    const rows = (await this.live().orderBy([{ column: 'm.is_open', order: 'desc' }, { column: 's.name' }]).limit(100).select('m.*', 's.name', 's.address')) as Row[];
    const [q] = await this.sellable();
    const counts = new Map(((await q!.groupBy('m.seller_id').select('m.seller_id as id').count({ n: '*' })) as { id: number; n: number }[]).map((x) => [Number(x.id), Number(x.n)]));
    const fee = await this.carriage();
    return this.feedback.dress(rows.map((r) => this.card(r, counts.get(Number(r.seller_id)) ?? 0, fee)), ['SELLER', (c) => c.id], ['SELLER', (c) => c.id]);
  }
  /** C245 — what the customer pays for the trip: one charge from the panel when our riders bring it, the store's own otherwise. */
  async carriage(): Promise<string | null> {
    return (await this.settings.str('med_delivery_by', 'RIDER')) === 'STORE' ? null : Number(await this.settings.str('med_delivery_fee', '20.00')).toFixed(2);
  }
  private card(r: Row, items: number, fee: string | null): MedStoreCard {
    return {
      id: Number(r.seller_id), name: String(r.name), address: (r.address as string | null) ?? null, licenceNo: String(r.licence_no), pharmacist: String(r.pharmacist), isOpen: Number(r.is_open) === 1,
      deliveryFee: fee ?? String(r.delivery_fee), deliveryMin: Number(r.delivery_min), items,
    };
  }

  async items(f: { q?: string; storeId?: number; page: number }): Promise<{ items: MedItemCard[]; total: number }> {
    await this.gate();
    const [q] = await this.sellable();
    if (f.storeId) q!.where('m.seller_id', f.storeId);
    const words = (f.q ?? '').split(/\s+/).filter(Boolean).slice(0, 4);
    for (const w of words) {
      const like = `%${w.replace(/[\\%_]/g, '\\$&')}%`;
      q!.where((b) => b.where('i.name', 'like', like).orWhere('i.salt', 'like', like).orWhere('i.company', 'like', like));
    }
    const [{ n }] = (await q!.clone().count({ n: '*' })) as [{ n: number }];
    const rows = (await q!
      .clone()
      .orderByRaw('m.is_open DESC, i.stock_qty > 0 DESC, i.name, i.price')
      .limit(PAGE)
      .offset((f.page - 1) * PAGE)
      .select('i.*', 'm.is_open as open', 'm.delivery_fee', 'm.delivery_min', 's.name as store_name')) as Row[];
    const fee = await this.carriage();
    return {
      total: Number(n),
      items: await this.feedback.dress(rows.map((r) => ({
        ...this.base(r), inStock: Number(r.stock_qty) > 0,
        store: { id: Number(r.seller_id), name: String(r.store_name), isOpen: Number(r.open) === 1, deliveryFee: fee ?? String(r.delivery_fee), deliveryMin: Number(r.delivery_min) },
      })), ['MED_ITEM', (c) => c.id], null),
    };
  }
  private base(r: Row): Omit<MedItemCard, 'store' | 'inStock'> {
    return { id: Number(r.id), name: String(r.name), salt: String(r.salt), company: String(r.company), form: r.form as MedForm, pack: String(r.pack), price: String(r.price), rxRequired: Number(r.rx_required) === 1, expiry: dateOnly(r.expiry).slice(0, 7) };
  }
  private mineItem(r: Row): MedItemMine {
    return { ...this.base(r), stockQty: Number(r.stock_qty), status: r.status as MedItemMine['status'], reason: (r.reason as string | null) ?? null, isOn: Number(r.is_on) === 1, ...(r.store_name ? { storeName: String(r.store_name) } : {}) };
  }

  // ── the store's own panel ──
  /** 404 for a shop that is not a medical store — its panel then simply has no medicine tab. */
  async storeOf(u: AuthUser): Promise<Row> {
    await this.gate();
    const r = (await this.db('med_stores as m').join('sellers as s', 's.id', 'm.seller_id').where('s.user_id', u.id).whereNot('s.status', 'ARCHIVED').first('m.*', 's.name', 's.status as shop_status')) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }
  static stopped(r: Row): string | null {
    if (r.blocked_reason) return String(r.blocked_reason);
    if (r.shop_status && r.shop_status !== 'ACTIVE') return 'दुकान एडमिन ने रोकी है';
    return dateOnly(r.licence_till) < istDate() ? 'ड्रग लाइसेंस की तारीख़ निकल गई — नया लाइसेंस डालें और एडमिन को बताएँ' : null;
  }
  /** A store that may take an order right now. */
  async working(u: AuthUser): Promise<Row> {
    const r = await this.storeOf(u);
    const why = MedicalService.stopped(r);
    if (why) throw rule(why, 'This store is stopped or its licence has run out');
    return r;
  }

  async mine(u: AuthUser): Promise<MedStoreMine> {
    const r = await this.storeOf(u);
    const items = (await this.db('med_items').where({ seller_id: r.seller_id }).whereNot('status', 'REMOVED').orderBy([{ column: 'updated_at', order: 'desc' }, { column: 'id', order: 'desc' }]).limit(MAX_ITEMS)) as Row[];
    return {
      id: Number(r.seller_id), name: String(r.name), isOpen: Number(r.is_open) === 1, deliveryFee: String(r.delivery_fee), byRider: (await this.carriage()) !== null, deliveryMin: Number(r.delivery_min), licenceNo: String(r.licence_no), licenceTill: dateOnly(r.licence_till),
      pharmacist: String(r.pharmacist), pharmacistReg: String(r.pharmacist_reg), stopped: MedicalService.stopped(r), items: items.map((i) => this.mineItem(i)),
    };
  }

  async saveStore(u: AuthUser, b: StoreInput): Promise<MedStoreMine> {
    const r = await this.storeOf(u);
    const max = await this.settings.int('med_max_delivery_fee', 100);
    if (b.deliveryFee > max) throw rule(`डिलीवरी चार्ज ₹${max} से ज़्यादा नहीं`, `The delivery charge cannot be more than ₹${max}`, 'deliveryFee');
    await this.db('med_stores').where({ seller_id: r.seller_id }).update({ is_open: b.isOpen ? 1 : 0, delivery_fee: b.deliveryFee.toFixed(2), delivery_min: b.deliveryMin });
    return this.mine(u);
  }

  /** Habit-forming, abortion and other medicines the owner does not want here, by name or salt (panel list). */
  async assertAllowed(texts: string[]): Promise<void> {
    const words = (await this.settings.str('med_blocked_words', '')).split(',').map((w) => w.trim().toLowerCase()).filter((w) => w.length > 2);
    const hit = words.find((w) => texts.some((t) => t.toLowerCase().includes(w)));
    if (hit) throw rule(`"${hit}" वाली दवा यहाँ नहीं बेची जा सकती`, `Medicines with "${hit}" cannot be sold here`, 'name');
  }

  async saveItem(u: AuthUser, id: number | null, b: ItemInput, ip: string): Promise<MedStoreMine> {
    const s = await this.working(u);
    await this.assertAllowed([b.name, b.salt]);
    const expiry = monthEnd(b.expiry);
    if (expiry < (await this.lastDay())) throw rule('इसकी एक्सपायरी बहुत पास है या निकल चुकी है', 'It expires too soon or has already expired', 'expiry');
    const had = id ? ((await this.db('med_items').where({ id, seller_id: s.seller_id }).whereNot('status', 'REMOVED').first()) as Row | undefined) : undefined;
    if (id && !had) throw notFound();
    // Without a prescription: a person looks at it once, and again whenever the name or salt changes. Stock and price never wait.
    const same = !!had && had.status === 'LIVE' && Number(had.rx_required) === 0 && had.name === b.name && had.salt === b.salt;
    const status = b.rxRequired || same ? 'LIVE' : 'PENDING';
    const row = {
      name: b.name, salt: b.salt, company: b.company, form: b.form, pack: b.pack, price: b.price.toFixed(2), stock_qty: b.stockQty, rx_required: b.rxRequired ? 1 : 0, expiry, status, reason: null, consent_at: this.db.fn.now(),
    };
    let itemId = id;
    if (id) await this.db('med_items').where({ id }).update(row);
    else {
      const [{ n }] = (await this.db('med_items').where({ seller_id: s.seller_id }).whereNot('status', 'REMOVED').count({ n: '*' })) as [{ n: number }];
      if (Number(n) >= MAX_ITEMS) throw conflict('सूची भर गई है — पुरानी दवाएँ हटाएँ', undefined, 'The list is full — remove old medicines');
      [itemId] = (await this.db('med_items').insert({ seller_id: s.seller_id, ...row })) as [number];
    }
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: id ? 'med.item_edit' : 'med.item_add', entityType: 'med_item', entityId: itemId ?? undefined, after: { name: b.name, salt: b.salt, price: row.price, rx: b.rxRequired, expiry, consent: true, status }, ip });
    if (status === 'PENDING') await this.notify.sendToPermission('medstore.manage', { type: 'med.item', title: 'बिना पर्ची वाली दवा जाँचें', body: `${b.name} — ${String(s.name)}`, linkUrl: '/admin/medical', channels: ['IN_APP', 'PUSH'], dedupeKey: `med:item:${itemId}:${Date.now()}` }).catch(() => undefined);
    return this.mine(u);
  }

  async changeItem(u: AuthUser, id: number, what: 'ON' | 'OFF' | 'REMOVE'): Promise<MedStoreMine> {
    const s = await this.storeOf(u);
    const n = await this.db('med_items').where({ id, seller_id: s.seller_id }).whereNot('status', 'REMOVED').update(what === 'REMOVE' ? { status: 'REMOVED' } : { is_on: what === 'ON' ? 1 : 0 });
    if (!n) throw notFound();
    return this.mine(u);
  }

  // ── admin ──
  async adminStores(): Promise<unknown[]> {
    const rows = (await this.db('med_stores as m').join('sellers as s', 's.id', 'm.seller_id').orderBy('m.licence_till').limit(300).select('m.*', 's.name', 's.address', 's.status as shop_status', 's.user_id', 's.commission_pct')) as Row[];
    return rows.map((r) => ({ ...this.card(r, 0, null), licenceTill: dateOnly(r.licence_till), pharmacistReg: String(r.pharmacist_reg), userId: r.user_id === null ? null : Number(r.user_id), commissionPct: String(r.commission_pct), blockedReason: r.blocked_reason ?? null, stopped: MedicalService.stopped(r) }));
  }
  async adminSaveStore(id: number, b: { licenceNo: string; licenceTill: string; pharmacist: string; pharmacistReg: string; blockedReason: string | null }, actor: AuthUser, ip: string): Promise<void> {
    const had = (await this.db('med_stores as m').join('sellers as s', 's.id', 'm.seller_id').where('m.seller_id', id).first('m.*', 's.user_id')) as Row | undefined;
    if (!had) throw notFound();
    await this.db('med_stores').where({ seller_id: id }).update({ licence_no: b.licenceNo, licence_till: b.licenceTill, pharmacist: b.pharmacist, pharmacist_reg: b.pharmacistReg, blocked_reason: b.blockedReason, licence_alert: null, verified_by: actor.id, verified_at: this.db.fn.now() });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'med.store_edit', entityType: 'seller', entityId: id, before: { licenceTill: dateOnly(had.licence_till), blocked: had.blocked_reason ?? null }, after: { ...b }, ip });
    if (had.user_id && (had.blocked_reason ?? null) !== b.blockedReason) await this.notify.send({ userId: Number(had.user_id), type: 'med.store', title: b.blockedReason ? 'आपकी दुकान रोकी गई है' : 'आपकी दुकान फिर चालू है', body: b.blockedReason ?? 'ग्राहक अब आपकी दवाएँ देख सकते हैं', linkUrl: '/seller/dawa', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
  }
  async adminItems(f: { status?: string; q?: string; page: number }): Promise<{ items: MedItemMine[]; total: number }> {
    const q = this.db('med_items as i').join('sellers as s', 's.id', 'i.seller_id').whereNot('i.status', 'REMOVED');
    if (f.status) q.where('i.status', f.status);
    if (f.q) {
      const like = `%${f.q.replace(/[\\%_]/g, '\\$&')}%`;
      q.where((b) => b.where('i.name', 'like', like).orWhere('i.salt', 'like', like).orWhere('s.name', 'like', like));
    }
    const [{ n }] = (await q.clone().count({ n: '*' })) as [{ n: number }];
    const rows = (await q.orderByRaw("i.status = 'PENDING' DESC, i.updated_at DESC").limit(50).offset((f.page - 1) * 50).select('i.*', 's.name as store_name')) as Row[];
    return { total: Number(n), items: await this.feedback.dress(rows.map((r) => this.mineItem(r)), ['MED_ITEM', (c) => c.id], null) };
  }
  async decideItem(id: number, ok: boolean, reason: string | null, actor: AuthUser, ip: string): Promise<void> {
    if (!ok && !reason) throw new AppError('VALIDATION_FAILED', {}, { field: 'reason' });
    const i = (await this.db('med_items as i').join('sellers as s', 's.id', 'i.seller_id').where('i.id', id).whereNot('i.status', 'REMOVED').first('i.id', 'i.name', 'i.status', 's.user_id')) as Row | undefined;
    if (!i) throw notFound();
    await this.db('med_items').where({ id }).update({ status: ok ? 'LIVE' : 'REJECTED', reason: ok ? null : reason });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'med.item_decide', entityType: 'med_item', entityId: id, before: { status: i.status }, after: { status: ok ? 'LIVE' : 'REJECTED' }, reason: reason ?? undefined, ip });
    if (i.user_id) await this.notify.send({ userId: Number(i.user_id), type: 'med.item', title: ok ? 'दवा सूची में दिखने लगी' : 'दवा नहीं दिखेगी', body: `${String(i.name)}${ok ? '' : ` — ${reason}`}`, linkUrl: '/seller/dawa', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
  }

  /** Once a month's warning, then again every two weeks and on the day it is over: a store never finds out from an empty day. */
  async licenceAlerts(): Promise<number> {
    const soon = istDate(new Date(Date.now() + 30 * 86_400_000));
    const again = istDate(new Date(Date.now() - 14 * 86_400_000));
    const rows = (await this.db('med_stores as m').join('sellers as s', 's.id', 'm.seller_id').where('m.licence_till', '<=', soon).where((b) => b.whereNull('m.licence_alert').orWhere('m.licence_alert', '<', again).orWhereRaw('m.licence_alert <= m.licence_till AND m.licence_till < ?', [istDate()])).limit(50).select('m.seller_id', 'm.licence_till', 's.name', 's.user_id')) as Row[];
    for (const r of rows) {
      await this.db('med_stores').where({ seller_id: r.seller_id }).update({ licence_alert: istDate() });
      const till = dateOnly(r.licence_till);
      const over = till < istDate();
      const title = over ? 'ड्रग लाइसेंस की तारीख़ निकल गई' : 'ड्रग लाइसेंस जल्द ख़त्म होगा';
      if (r.user_id) await this.notify.send({ userId: Number(r.user_id), type: 'med.licence', title, body: over ? 'नया लाइसेंस डालने तक आपकी दवाएँ नहीं दिखेंगी' : `आख़िरी तारीख़ ${till}. नया लाइसेंस पैनल में डालें।`, linkUrl: '/seller/dawa', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
      await this.notify.sendToPermission('medstore.manage', { type: 'med.licence', title, body: `${String(r.name)} · ${till}`, linkUrl: '/admin/medical', channels: ['IN_APP', 'PUSH'], dedupeKey: `med:lic:${String(r.seller_id)}:${istDate()}` }).catch(() => undefined);
    }
    return rows.length;
  }
}
