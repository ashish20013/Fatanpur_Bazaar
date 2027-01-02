import { displayEta, evaluateCod, istNow, openState, resolveItemRules, type CodDecision } from '@fb/shared-types';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { QuoteResponse } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { AppError, notFound } from '../../common/errors';
import { fromPaise, mulQty, toPaise, type Paise } from '../../common/utils/money';
import { hhmmToMinutes, isOpenAt, istMinutes, minutesToHhmm } from '../../common/utils/time';
import { computeQuote, quoteBreakdown, QuoteError, type QuoteOutput } from '../../domain/pricing';
import type { CheckResult } from '../../domain/serviceability';
import { SettingsService } from '../settings/settings.service';
import { ServiceAreaService } from '../service-area/service-area.service';
import { CatalogService, type ProductForOrder, lineKey } from '../catalog/catalog.service';
import { CouponsService } from '../coupons/coupons.service';
import { WalletService } from '../wallet/wallet.service';
import { PaymentMethodsService } from '../payments/payment-methods.service';
import { SlotsService, type SlotChoice } from './slots.service';

export interface QuoteInput {
  addressId: number;
  /** offerId: P3a — the shop the customer chose (null/absent = default seller, C79). */
  items: { productId: number; quantity: number; offerId?: number | null; variantId?: number | null }[];
  couponCode?: string;
  useWallet?: boolean;
  paymentMethod: 'COD' | 'UPI' | 'WALLET' | 'GATEWAY';
  orderType?: 'DELIVERY' | 'SERVICE';
  /** P5a — the delivery slot the customer picked (none = the default slot). */
  slotId?: number | null;
  /**
   * A52 / §10 — "इसी जगह डिलीवरी" ticked for THIS order (saved pin shown on a small map). New clients always send it;
   * `false` blocks the order; missing = an older app build (C69) — allowed, recorded as not confirmed.
   */
  locationConfirmed?: boolean;
}
export interface QuoteContext {
  out: QuoteOutput;
  address: Record<string, unknown> & { id: number; receiver_name: string; phone: string; line1: string; landmark: string | null; latitude: string | null; longitude: string | null };
  villageName: string | null;
  check: CheckResult;
  /** Keyed by `lineKey(product, pack)` (P3b). */
  products: Map<string, ProductForOrder>;
  couponId: number | null;
  etaMinutes: number;
  orderType: 'DELIVERY' | 'SERVICE';
  warnings: string[];
  /** A31 decision for this cart, now (v2 P2.5a) */
  cod: CodDecision;
  online: { upi: boolean; gateway: boolean; gatewayOptions: string[] };
  slot: SlotChoice | null;
  /** A53 items closed now and when they open */
  closedItems: { productId: number; opensAt: string }[];
  /** C238 minutes until the shop opens (0 = open) and until the goods are promised */
  startsInMin: number;
  comesInMin: number;
}

/** A12 — server-only pricing. Nothing monetary is read from the client. */
@Injectable()
export class QuoteService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(CACHE) private readonly cache: ICacheProvider,
    private readonly settings: SettingsService,
    private readonly sa: ServiceAreaService,
    private readonly catalog: CatalogService,
    private readonly coupons: CouponsService,
    private readonly wallet: WalletService,
    private readonly payMethods: PaymentMethodsService,
    private readonly slots: SlotsService,
  ) {}

  /** A31 — active COD-off windows (IST), cached 60 s; any save clears `rules:cod-windows`. */
  private async codWindows(trx?: Knex.Transaction): Promise<{ start: string; end: string; daysMask: number }[]> {
    return this.cache.wrap('rules:cod-windows', 60_000, async () =>
      ((await (trx ?? this.db)('cod_blackout_windows').where({ is_active: 1 }).select('start_time', 'end_time', 'days_mask')) as { start_time: string; end_time: string; days_mask: number }[]).map((w) => ({
        start: String(w.start_time),
        end: String(w.end_time),
        daysMask: Number(w.days_mask),
      })),
    );
  }

  async build(userId: number, input: QuoteInput, trx?: Knex.Transaction): Promise<QuoteContext> {
    const conn = trx ?? this.db;
    // 1. address must be the caller's (else 404 — never 403)
    const address = await conn('addresses').where({ id: input.addressId, user_id: userId }).whereNull('deleted_at').first();
    if (!address) throw notFound();
    // 2. service-area gate — re-evaluated LIVE (village may have been switched off since save)
    const check = await this.sa.check({
      villageId: address.village_id ?? undefined,
      lat: address.latitude !== null ? Number(address.latitude) : undefined,
      lng: address.longitude !== null ? Number(address.longitude) : undefined,
      accuracyM: address.gps_accuracy_m ?? undefined,
      localityId: address.locality_id ?? null,
    });
    const villageName = check.village ? check.village.nameHi ?? check.village.name : null;
    if (!check.serviceable) throw this.sa.outOfAreaError(check, villageName ?? 'इस पते');

    /*
     * 3. Store hours — accepted, not refused.
     *
     * The shop shuts at night; the website does not. An order placed at 11pm is a real order, and
     * turning it away sends a first-time customer to sleep annoyed and to somebody else tomorrow.
     * So we take it and say plainly when it will arrive. `accept_orders_when_closed = 0` puts the
     * old refusal back for a shopkeeper who would rather not wake up to a queue.
     */
    const open = await this.settings.str('store_open_time', '07:00');
    const close = await this.settings.str('store_close_time', '21:00');
    const shopOpen = isOpenAt(istMinutes(), open, close);
    if (!shopOpen && !(await this.settings.bool('accept_orders_when_closed', true))) {
      throw new AppError('STORE_CLOSED', { time: open });
    }

    // 5. products — ONE IN query
    // P3b — one entry per line (product + pack + shop)
    const products = await this.catalog.linesForOrder(input.items.map((i) => ({ productId: i.productId, variantId: i.variantId ?? null, offerId: i.offerId ?? null })), trx);
    const orderType = input.orderType ?? ([...products.values()].some((p) => p.item_type === 'SERVICE') ? 'SERVICE' : 'DELIVERY');
    if ([...products.values()].some((p) => (p.item_type === 'SERVICE') !== (orderType === 'SERVICE'))) {
      throw new AppError('BUSINESS_RULE', { reason: 'सामान और सेवा का ऑर्डर अलग-अलग करें' });
    }

    // 8. coupon (discount is on items only)
    const itemsPreview = input.items.reduce<Paise>((s, i) => {
      const p = products.get(lineKey(i.productId, i.variantId));
      return p ? s + mulQty(toPaise(p.price), i.quantity) : s;
    }, 0);
    let discount: Paise = 0;
    let couponId: number | null = null;
    const warnings: string[] = [];
    if (input.couponCode) {
      const r = await this.coupons.evaluate(input.couponCode, { userId, itemsTotal: itemsPreview, orderType }, trx);
      if (!r.ok) throw new AppError('COUPON_INVALID', { reason: r.reason });
      discount = r.discount;
      couponId = r.coupon.id;
    }

    // A53 / C61 item rules (product → category → global), needed by the slot floor and COD below
    const now = istNow();
    const itemRules = new Map(
      [...products.values()].map((p) => [
        p.id,
        resolveItemRules([
          { codEnabled: nb(p.p_cod), etaMinutes: p.p_eta, openTime: p.p_open, closeTime: p.p_close, daysMask: p.p_days },
          { codEnabled: nb(p.c_cod), etaMinutes: p.c_eta, openTime: p.c_open, closeTime: p.c_close, daysMask: p.c_days },
        ]),
      ]),
    );
    // 14. ETA (A8.8 — never empty): the LONGER of the area time and every item's own time (A53)
    const etaMinutes = displayEta(check.etaMinutes, [...itemRules.values()].map((r) => r.etaMinutes));
    // P5a — delivery slot (A38/A54): only slots that can be kept; a slot's own fee REPLACES the area fee (C114)
    const slot = orderType === 'DELIVERY' ? await this.slots.choose([...products.values()].map((p) => (p.slot_set ? Number(p.slot_set) : null)), etaMinutes, input.slotId, trx) : null;
    const deliveryFee = slot?.chosen.fee !== null && slot?.chosen.fee !== undefined ? toPaise(slot.chosen.fee) : check.deliveryFee;

    // 12. trust facts
    const user = await conn('users').where({ id: userId }).first('phone_verified');
    const [{ delivered }] = (await conn('orders').where({ customer_id: userId }).whereIn('status', ['DELIVERED', 'COMPLETED']).count({ delivered: '*' })) as { delivered: number }[];
    const walletBalance = input.useWallet ? await this.wallet.balance(userId, trx) : 0;

    let out: QuoteOutput;
    try {
      out = computeQuote({
        lines: input.items.map((i) => ({ productId: i.productId, quantity: i.quantity, key: lineKey(i.productId, i.variantId) })),
        products: new Map([...products].map(([k, p]) => [k, { ...p, stock_qty: Number(p.stock_qty) }])),
        orderType,
        minOrder: check.minOrder,
        deliveryFee,
        freeDeliveryAbove: await this.settings.money('free_delivery_above', 0),
        discount,
        walletBalance,
        useWallet: Boolean(input.useWallet),
        paymentMethod: input.paymentMethod,
        trust: {
          phoneVerified: Number(user?.phone_verified) === 1,
          deliveredCount: Number(delivered),
          trustOrdersNeeded: await this.settings.int('trust_orders_needed', 1),
          codUnverifiedLimit: await this.settings.money('cod_unverified_limit', 50000),
        },
      });
    } catch (e) {
      if (e instanceof QuoteError) throw new AppError(e.code, e.params);
      throw e;
    }
    if (input.paymentMethod === 'WALLET' && out.grandTotal > 0) throw new AppError('PAYMENT_METHOD_UNAVAILABLE');

    // 13. A53 / C61 item rules (product → category → global) and A31 COD — decided here, so the quote
    //     and POST /orders (which rebuilds this) can never disagree: a quote at 7:59 and an order at 8:01
    //     get different answers, and the order gets the right one.
    // v2 P9c-2 (C156, A49) — a worker booking (mazdoor/karigar category) is paid first: no COD on those items
    const workerIds = await this.workerProducts([...new Set([...products.values()].map((p) => Number(p.id)))], conn);
    const cod = evaluateCod({
      globalCod: await this.settings.bool('cod_enabled', true),
      items: [...products.values()].map((p) => ({ name: p.name_hi ?? p.name, codEnabled: (itemRules.get(p.id)?.codEnabled ?? true) && !workerIds.has(Number(p.id)), vertical: p.vertical })),
      areaCod: check.codEnabled,
      windows: await this.codWindows(trx), // inside the order's transaction: a second pool connection here can starve under load
      now,
      trustOk: true, // the v1 trust gate is computeQuote's (COD_LIMIT error above, unchanged)
      riskOk: true,
    });
    if (input.paymentMethod === 'COD' && !cod.allowed) throw new AppError('BUSINESS_RULE', { reason: cod.reasonHi ?? '' });
    const closedItems: { productId: number; opensAt: string }[] = [];
    for (const [id, r] of itemRules) {
      const st = openState(now, r.hours);
      if (!st.open && st.opensAt) closedItems.push({ productId: id, opensAt: st.opensAt });
    }
    // C238 — shut now: nothing can start before everything in the cart is open, so the promise counts from there.
    const until = (hhmm: string): number => (hhmmToMinutes(hhmm) - istMinutes() + 1440) % 1440;
    const startsInMin = orderType === 'SERVICE' ? 0 : Math.max(shopOpen ? 0 : until(open), ...closedItems.map((c) => until(c.opensAt)));
    const comesInMin = startsInMin + Math.max(Number(slot?.chosen.max_minutes ?? 0), etaMinutes);
    // Said once here so the cart, the checkout and the confirmation screen all say the same thing.
    if (startsInMin > 0) warnings.push(`CLOSED_NOW:${minutesToHhmm((istMinutes() + comesInMin) % 1440)}`);

    const online = await this.payMethods.online();
    return { out, address, villageName, check, products, couponId, etaMinutes, orderType, warnings, cod, closedItems, online, slot, startsInMin, comesInMin };
  }

  toResponse(ctx: QuoteContext): QuoteResponse {
    const o = ctx.out;
    return {
      itemsTotal: fromPaise(o.itemsTotal),
      deliveryFee: fromPaise(o.deliveryFee),
      visitingCharge: fromPaise(o.visitingCharge),
      discount: fromPaise(o.discount),
      walletUsed: fromPaise(o.walletUsed),
      grandTotal: fromPaise(o.grandTotal),
      needsPrescription: o.needsPrescription,
      etaMinutes: ctx.etaMinutes,
      cod: ctx.cod,
      online: ctx.online,
      closedItems: ctx.closedItems,
      startsInMin: ctx.startsInMin,
      slots: ctx.slot
        ? {
            selectedId: ctx.slot.chosen.id,
            options: ctx.slot.options.map((x) => ({ id: x.id, labelHi: x.label_hi, labelEn: x.label_en, maxMinutes: Number(x.max_minutes), fee: x.fee, isDefault: Number(x.is_default) === 1 })),
          }
        : null,
      breakdown: quoteBreakdown(o),
      warnings: ctx.warnings,
    };
  }

  /** v2 P9c-2 — products whose category (or its parent) is a worker-booking category. */
  private async workerProducts(ids: number[], conn: Knex | Knex.Transaction): Promise<Set<number>> {
    if (!ids.length) return new Set();
    const rows = (await conn('products as p')
      .join('categories as c', 'c.id', 'p.category_id')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .whereIn('p.id', ids)
      .where((w) => w.where('c.worker_booking', 1).orWhere('pc.worker_booking', 1))
      .select('p.id')) as { id: number }[];
    return new Set(rows.map((r) => Number(r.id)));
  }
}

/** NULL-able TINYINT → boolean | null */
function nb(v: number | null | undefined): boolean | null {
  return v === null || v === undefined ? null : Number(v) === 1;
}
