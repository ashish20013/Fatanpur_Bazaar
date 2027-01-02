import { istClock } from '../../common/utils/time';
import { lineKey } from '../catalog/catalog.service';
import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { ROLE_HOME, type PlaceOrderResponse } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, isDuplicateKey } from '../../common/errors';
import { hasPhone } from '../../common/utils/phone';
import { isNumberBlocked } from '../people/blocked-number';
import { Log } from '../../common/logger';
import { fromPaise, mulQty, toPaise } from '../../common/utils/money';
import { orderNumber as makeOrderNumber } from '../../common/utils/ids';
import { istYmd } from '../../common/utils/time';
import { LocationService } from '../location/location.service';
import { SettingsService } from '../settings/settings.service';
import { InventoryService } from '../catalog/inventory.service';
import { WalletService } from '../wallet/wallet.service';
import { CouponsService } from '../coupons/coupons.service';
import { CartService } from '../cart/cart.service';
import { NotificationService } from '../notifications/notification.service';
import { RateLimitService } from '../identity/rate-limit.service';
import { PaymentRecordsService } from '../payments/payment-records.service';
import { PaymentMethodsService } from '../payments/payment-methods.service';
import { BookingRecordsService } from '../services/booking-records.service';
import { PrescriptionRecordsService } from '../prescriptions/prescription-records.service';
import { QuoteService, type QuoteInput } from './quote.service';
import { OrderEvents } from './order-events';
import { OrderStateService, SYSTEM_ACTOR } from './order-state.service';
import { EXTRA_COLUMNS } from '../users/address-extras';

export interface PlaceInput extends QuoteInput {
  prescriptionId?: number;
  note?: string;
  slot?: { date: string; start: string };
  /** v2 P11c / P11f (C171) — the total and wallet amounts on his screen when he said "yes" or pressed the button */
  expected?: { total: string; wallet: string; voice?: boolean };
}

/** A14 — idempotent, transaction-safe order placement. */
@Injectable()
export class OrderPlacementService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly location: LocationService,
    private readonly quotes: QuoteService,
    private readonly inventory: InventoryService,
    private readonly wallet: WalletService,
    private readonly coupons: CouponsService,
    private readonly cart: CartService,
    private readonly notify: NotificationService,
    private readonly limiter: RateLimitService,
    private readonly payments: PaymentRecordsService,
    private readonly bookings: BookingRecordsService,
    private readonly rx: PrescriptionRecordsService,
    private readonly payMethods: PaymentMethodsService,
    private readonly events: OrderEvents,
    private readonly state: OrderStateService,
  ) {}

  async place(userId: number, input: PlaceInput, idemKey: string): Promise<PlaceOrderResponse> {
    // 2. rate limit
    await this.limiter.hit(`order:place:${userId}`, 6, 3600);
    // 3. idempotency — INSERT first; SELECT-then-INSERT would race
    try {
      await this.db('order_idempotency').insert({ user_id: userId, idem_key: idemKey });
    } catch (e) {
      if (!isDuplicateKey(e)) throw e;
      const row = await this.db('order_idempotency').where({ user_id: userId, idem_key: idemKey }).first('order_id');
      if (row?.order_id) return this.responseFor(row.order_id);
      throw new AppError('ORDER_IN_PROGRESS');
    }
    try {
      return await this.placeInner(userId, input, idemKey);
    } catch (e) {
      // A failed attempt must not poison the key (the client may retry the same request).
      await this.db('order_idempotency').where({ user_id: userId, idem_key: idemKey }).whereNull('order_id').delete().catch(() => undefined);
      throw e;
    }
  }

  /**
   * Is this the Google Play review account?
   *
   * ⚠️ Decided from the user's own row, never from anything the client sent. The caller already
   * checked that a review phone is configured at all, so for every ordinary shop this costs
   * nothing: one `where id` lookup that only ever runs when the feature is switched on.
   */
  private async isPlayReviewUser(userId: number): Promise<boolean> {
    const u = (await this.db('users').where({ id: userId }).first('phone')) as { phone: string } | undefined;
    return Boolean(u && u.phone === `91${this.env.PLAY_REVIEW_PHONE}`);
  }

  private async placeInner(userId: number, input: PlaceInput, idemKey: string): Promise<PlaceOrderResponse> {
    /*
     * The Google Play review account pays cash on delivery or not at all.
     *
     * ⚠️ UPI here is the owner's real HDFC number: the app shows a `upi://pay` intent and a QR
     * that a reviewer in another country could scan and actually pay. A stranger testing a
     * checkout must not be able to move real money into the shop's account, and a payment that
     * arrives with no customer behind it is worse to unwind than a blocked button. Cash on
     * delivery moves nothing until someone hands over goods, and those orders cancel themselves
     * (`play-review:cleanup`).
     *
     * This is the only place the review account is treated differently in the whole order path,
     * and it is a refusal, not a privilege.
     */
    if (input.paymentMethod !== 'COD' && this.env.PLAY_REVIEW_PHONE && (await this.isPlayReviewUser(userId))) {
      throw new AppError('PAYMENT_METHOD_UNAVAILABLE', {
        reason: 'समीक्षा खाते से सिर्फ़ "सामान मिलने पर नकद" (COD) चुनें',
        reasonEn: 'The review account can only use Cash on Delivery',
      });
    }
    // C305 — a number the shop has shut out must not come back through an email account
    const address = input.addressId ? ((await this.db('addresses as a').join('users as u', 'u.id', 'a.user_id').where({ 'a.id': input.addressId, 'a.user_id': userId }).first('a.phone', 'u.phone as own')) as { phone: string; own: string } | undefined) : undefined;
    if (address && !hasPhone(address.own) && (await isNumberBlocked(this.db, `91${address.phone.slice(-10)}`, this.env))) throw new AppError('ACCOUNT_DISABLED');
    // 6. payment method availability
    if (input.paymentMethod === 'COD' && !(await this.settings.bool('cod_enabled', true))) throw new AppError('PAYMENT_METHOD_UNAVAILABLE');
    // P4 — one rule for both (PaymentMethodsService): UPI direct closes once Cashfree is live; gateway needs keys + an option on
    if (input.paymentMethod === 'UPI' && !(await this.payMethods.upiDirectAvailable())) throw new AppError('PAYMENT_METHOD_UNAVAILABLE');
    if (input.paymentMethod === 'GATEWAY' && !(await this.payMethods.gatewayReady()).ready) throw new AppError('PAYMENT_METHOD_UNAVAILABLE');

    // The quote runs again inside the transaction below. Building it once here first fills every cached table it reads
    // (villages, zones, area rules, settings…) from the pool. Inside the transaction those reads are cache hits — so ten
    // orders at once can never each hold a transaction connection while waiting for another pool connection (pool
    // starvation → "Timeout acquiring a connection", seen in CI). It also turns away a bad cart before any row lock.
    await this.quotes.build(userId, input);

    const created = await this.db.transaction(async (trx) => {
      /*
       * One checkout per customer at a time.
       *
       * A coupon's "once per person" and "first order only" are checked by counting this person's
       * past usages and orders — plain reads that lock nothing. Two checkouts sent together (two
       * tabs, or a retry with a fresh idempotency key) each counted zero, and NAYA50 came off both
       * orders. Locking his own user row first makes the second checkout wait until the first has
       * committed, so its count sees the first. It costs nothing to anybody else: it is his row.
       */
      await trx('users').where({ id: userId }).forUpdate().first('id');
      // 4. quote — recomputed inside the transaction (address/geo/stock/coupon all re-checked: GEO-11)
      const q = await this.quotes.build(userId, input, trx);
      if (q.orderType === 'SERVICE' && !input.slot) throw new AppError('SLOT_UNAVAILABLE');
      // A52 / §11.3 — the customer looked at the saved pin and said "deliver HERE" for this order.
      if (input.locationConfirmed === false && q.address.latitude !== null) {
        throw new AppError('BUSINESS_RULE', { reason: 'पहले नक्शे पर अपनी जगह देखकर "इसी जगह डिलीवरी" पर टिक करें', reasonEn: 'Check your location on the map and tick "Deliver here" first' }, { field: 'locationConfirmed' });
      }

      // v2 P11c, P11f — he agreed to exact amounts; anything else needs a new yes. With a full wallet the total is 0 at any price, so both are compared. A spoken yes is for cash only.
      if (input.expected && ((input.expected.voice && input.paymentMethod !== 'COD') || fromPaise(q.out.grandTotal) !== input.expected.total || fromPaise(q.out.walletUsed) !== input.expected.wallet)) {
        throw new AppError('BUSINESS_RULE', { reason: 'कुल रकम बदल गई है — नई रकम देखकर दोबारा पक्का करें', reasonEn: 'The total has changed — please check it and confirm again' }, { field: 'expected' });
      }

      // 5. prescription gate
      let rxStatus: 'PENDING_REVIEW' | 'APPROVED' | null = null;
      let rxId: number | null = null;
      if (q.out.needsPrescription) {
        const rx = await this.rx.validateForOrder(trx, userId, input.prescriptionId);
        rxStatus = rx.status;
        rxId = rx.id;
      }

      // 8. stock — locked in product_id ASC order, oversell impossible
      const lineInfo = input.items.map((i) => {
        const p = q.products.get(lineKey(i.productId, i.variantId));
        if (!p) throw new AppError('PRODUCT_UNAVAILABLE', { item: `#${i.productId}` });
        return { p, quantity: i.quantity };
      });
      const orderNo = await this.nextOrderNumber(trx);
      await this.inventory.reserveForOrder(trx, lineInfo.map((l) => ({ productId: l.p.id, variantId: l.p.variant_id ?? null, offerId: l.p.offer_id ?? null, quantity: l.quantity, itemType: l.p.item_type, label: l.p.name_hi ?? l.p.name })), orderNo, userId);

      // 10. order row — COD goes straight to CONFIRMED (unless an rx still needs review)
      const o = q.out;
      const needsReview = q.out.needsPrescription && rxStatus !== 'APPROVED';
      // Nothing left to pay (wallet or coupon covered all of it): there is no UPI screen to show
      // and no money to wait for — record it as settled, or the order would sit in
      // PENDING_PAYMENT until the auto-cancel took it.
      const method = o.grandTotal === 0 && (input.paymentMethod === 'UPI' || input.paymentMethod === 'GATEWAY') ? 'WALLET' : input.paymentMethod;
      const status = method === 'COD' || (method === 'WALLET' && o.grandTotal === 0) ? (needsReview ? 'PENDING_PAYMENT' : 'CONFIRMED') : 'PENDING_PAYMENT';
      const a = q.address;
      const [orderId] = await trx('orders').insert({
        order_number: orderNo,
        customer_id: userId,
        address_id: a.id,
        order_type: q.orderType,
        status,
        items_total: fromPaise(o.itemsTotal),
        delivery_fee: fromPaise(o.deliveryFee),
        visiting_charge: fromPaise(o.visitingCharge),
        discount: fromPaise(o.discount),
        wallet_used: fromPaise(o.walletUsed),
        grand_total: fromPaise(o.grandTotal),
        payment_method: method,
        payment_status: method === 'WALLET' ? 'PAID' : 'PENDING',
        ship_name: a.receiver_name,
        ship_phone: a.phone,
        ship_line1: a.line1,
        ship_landmark: a.landmark,
        ship_village: q.villageName,
        ship_lat: a.latitude,
        ship_lng: a.longitude,
        distance_km: q.check.distanceKm,
        coupon_id: q.couponId,
        requires_prescription: q.out.needsPrescription ? 1 : 0,
        // ⚠️ an already-APPROVED rx is NOT sent back to review (else auto-cancel would kill the order)
        prescription_status: !q.out.needsPrescription ? 'NONE' : rxStatus === 'APPROVED' ? 'APPROVED' : 'PENDING_REVIEW',
        customer_note: input.note?.slice(0, 500) ?? null,
        eta_minutes: q.etaMinutes,
        // P5a — the slot as promised at checkout (a later slot edit never changes this order)
        slot_id: q.slot?.chosen.id ?? null,
        slot_label: q.slot?.chosen.label_hi ?? null,
        promised_by: q.slot ? trx.raw('NOW() + INTERVAL ? MINUTE', [q.comesInMin]) : null,
        starts_at: q.startsInMin > 0 ? trx.raw('NOW() + INTERVAL ? MINUTE', [q.startsInMin]) : null,
        slot_needs_admin: q.slot && Number(q.slot.chosen.requires_admin) === 1 ? 1 : 0,
        confirmed_at: status === 'CONFIRMED' ? trx.fn.now() : null,
      });

      // 10a. location snapshot (A52, §11.10) — written once; a later address edit never changes this order.
      //      Coordinates copied DB → DB as strings: no rounding, no geocoding, no road-snap (§11.7).
      const store = (await trx('settings').whereIn('key', ['center_lat', 'center_lng', 'store_pin_source']).select('key', 'value')) as { key: string; value: string }[];
      const sv = (k: string): string | null => store.find((r) => r.key === k)?.value || null;
      await trx('order_location_snapshots').insert({
        order_id: orderId,
        pin_lat: a.latitude,
        pin_lng: a.longitude,
        pin_source: (a.pin_source as string | null) ?? null,
        pin_confirmed_at: (a.pin_confirmed_at as Date | null) ?? null,
        confirmed_for_order: input.locationConfirmed === true && a.latitude !== null ? 1 : 0,
        address_text: [a.line1, a.landmark, q.villageName].filter(Boolean).join(', ').slice(0, 600),
        village_id: (a.village_id as number | null) ?? null,
        locality_id: (a.locality_id as number | null) ?? null,
        approach_point_id: await this.location.verifiedApproachFor(a.id, trx),
        pickup_lat: sv('center_lat'),
        pickup_lng: sv('center_lng'),
        pickup_source: sv('store_pin_source') ?? 'SETTINGS',
      });

      // 10b. rural details snapshot (guardian, alt phone, route, note) — rider sees what was true at order time
      await trx.raw(
        `INSERT INTO order_ship_extras (order_id, ${EXTRA_COLUMNS.join(', ')})
         SELECT ?, ${EXTRA_COLUMNS.join(', ')} FROM address_extras WHERE address_id = ?`,
        [orderId, a.id],
      );

      // 11. item snapshots (data already loaded — no per-item query)
      await trx('order_items').insert(
        lineInfo.map((l) => ({
          order_id: orderId,
          product_id: l.p.id,
          item_type: l.p.item_type,
          product_name: l.p.name,
          product_name_hi: l.p.name_hi,
          supplier_name: l.p.offer_id ? null : l.p.supplier_name, // another shop's goods: seller_name says whose
          image_url: l.p.image_url,
          unit: l.p.unit,
          unit_value: l.p.unit_value,
          unit_price: l.p.price,
          mrp: l.p.mrp,
          tax_rate: l.p.tax_rate,
          quantity: l.quantity,
          line_total: fromPaise(mulQty(toPaise(l.p.price), l.quantity)),
          prescription_required: l.p.prescription_required,
          // P3a — which shop packs it (C80: one order, one rider, many pickups)
          seller_id: l.p.seller_id ?? null,
          offer_id: l.p.offer_id ?? null,
          seller_name: l.p.seller_name ?? null,
          // P3b — the pack (A36); unit/unit_value/price above are already that pack's
          variant_id: l.p.variant_id ?? null,
          variant_label: l.p.variant_label ?? null,
        })),
      );
      // 12. status log
      await trx('order_status_logs').insert({ order_id: orderId, from_status: null, to_status: status, changed_by: userId, actor_role: 'CUSTOMER', note: 'placed' });
      // 13. rx
      if (rxId) await this.rx.attach(trx, rxId, orderId);
      // 14. wallet
      if (o.walletUsed > 0) await this.wallet.debit(trx, userId, o.walletUsed, 'ORDER_PAYMENT', orderNo, 'ऑर्डर में वॉलेट से भुगतान');
      // 15. coupon
      if (q.couponId && o.discount > 0) await this.coupons.recordUsage(trx, q.couponId, userId, orderId, o.discount);
      // 16. payment row
      await this.payments.createForOrder(trx, orderId, method, fromPaise(o.grandTotal));
      // 17. service booking
      if (q.orderType === 'SERVICE' && input.slot) await this.bookings.create(trx, orderId, input.slot, fromPaise(o.visitingCharge), input.note ?? null);
      // 18. idempotency → order
      await trx('order_idempotency').where({ user_id: userId, idem_key: idemKey }).update({ order_id: orderId });
      // 19. cart
      await this.cart.clear({ userId }, trx);
      // 21. notifications written in-trx (dedupe'd), pushes delivered by the queue after commit
      // P5c — every order message says when, and who (names only — never a phone number)
      const when = istClock();
      const slotTxt = q.slot ? ` · ${q.slot.chosen.label_hi}` : '';
      await this.notify.send({ userId, type: 'order.placed', title: 'ऑर्डर मिल गया', body: `ऑर्डर मिल गया — ${orderNo} · ₹${Number(fromPaise(o.grandTotal))}${slotTxt} · ${when}`, linkUrl: `/mera/order/${orderNo}`, dedupeKey: `order:${orderNo}:placed` }, trx);
      await this.notify.sendToPermission('orders.view_all', { type: 'order.placed', title: 'नया ऑर्डर', body: `${orderNo} · ${a.receiver_name ?? 'ग्राहक'} · ${q.villageName ?? ''} · ₹${Number(fromPaise(o.grandTotal))}${slotTxt} · ${when}`, linkUrl: `/admin/orders/${orderNo}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `order:${orderNo}:placed` }, trx);
      if (q.slot && Number(q.slot.chosen.requires_admin) === 1) {
        await this.notify.sendToPermission('orders.view_all', { type: 'order.slot', title: 'समय तय करें', body: `${orderNo}: ग्राहक ने "${q.slot.chosen.label_hi}" चुना — डिलीवरी का समय तय करें`, linkUrl: `/admin/orders/${orderNo}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `order:${orderNo}:slot` }, trx);
      }
      if (needsReview) await this.notify.sendToPermission('prescriptions.review', { type: 'rx.pending', title: 'पर्ची जाँचें', body: `${orderNo} की पर्ची जाँच बाकी है`, linkUrl: '/admin/prescriptions', channels: ['IN_APP', 'PUSH'], dedupeKey: `rx:${orderNo}` }, trx);
      return { orderId, orderNo, status, grandTotal: fromPaise(o.grandTotal), villageName: q.villageName, orderType: q.orderType };
    });

    // 21. realtime side-effects strictly after COMMIT (never fail the order)
    try {
      this.events.orderPlaced({ userId, orderNumber: created.orderNo, total: created.grandTotal, village: created.villageName });
      // Broadcast model: a COD (or fully-wallet-paid) delivery order is CONFIRMED the instant it is
      // placed, so it drops into the rider pool right away. UPI orders reach CONFIRMED later, via the
      // state machine when payment is verified — the delivery hook broadcasts those (no double-fire
      // here because this path only confirms COD/WALLET). Services are assigned by the shop, not pooled.
      if (created.status === 'CONFIRMED' && created.orderType === 'DELIVERY') this.events.orderConfirmed(created.orderNo);
    } catch (e) {
      Log.warn('order.realtime_failed', { err: String(e) });
    }
    // A24: a confirmed service booking moves straight to SCHEDULED (its slot is already fixed).
    if (created.orderType === 'SERVICE' && created.status === 'CONFIRMED') {
      await this.state.changeStatus(created.orderNo, 'SCHEDULED', SYSTEM_ACTOR, { note: 'स्लॉट तय' }).catch((e) => Log.warn('order.schedule_failed', { err: String(e) }));
    }
    return this.responseFor(created.orderId);
  }

  /**
   * FB-YYYYMMDD-NNNN.
   *
   * Reading MAX(order_number) does not survive concurrency: two customers who press "order" in the
   * same second both read the same maximum, both build the same number, and the second insert dies
   * on the unique key — the customer sees a failure for no reason of his own. `LAST_INSERT_ID(x)`
   * makes the increment and the read-back one atomic statement per day-row instead, so each caller
   * gets its own sequence value no matter how many arrive together.
   */
  private async nextOrderNumber(trx: Knex.Transaction): Promise<string> {
    const ymd = istYmd();
    // LAST_INSERT_ID(1) on the insert path too — the table has no AUTO_INCREMENT, so without it the
    // first order of a new day would read back a stale value from an earlier statement.
    await trx.raw('INSERT INTO order_counters (ymd, seq) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE seq = LAST_INSERT_ID(seq + 1)', [ymd]);
    const r = (await trx.raw('SELECT LAST_INSERT_ID() AS seq')) as [{ seq: number }[]];
    return makeOrderNumber(ymd, Number(r[0][0].seq));
  }

  async responseFor(orderId: number): Promise<PlaceOrderResponse> {
    const o = await this.db('orders').where({ id: orderId }).first('order_number', 'status', 'grand_total', 'payment_method', 'eta_minutes');
    return {
      orderNumber: o.order_number,
      status: o.status,
      grandTotal: o.grand_total,
      paymentMethod: o.payment_method,
      upi: o.payment_method === 'UPI' ? await this.payments.upiDetails(o.order_number, o.grand_total, this.env.API_URL) : null,
      etaMinutes: Number(o.eta_minutes ?? 45),
      redirect: `${ROLE_HOME.CUSTOMER}/order/${o.order_number}`,
    };
  }
}
