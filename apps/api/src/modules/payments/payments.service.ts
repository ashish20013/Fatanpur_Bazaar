import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import QRCode from 'qrcode';
import type { GatewayTest, OrderStatus } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { hasPhone, localPhone } from '../../common/utils/phone';
import { AppError, conflict, isDuplicateKey, notFound, rule } from '../../common/errors';
import { Log } from '../../common/logger';
import { fromPaise, toPaise } from '../../common/utils/money';
import type { AuthUser } from '../../common/types';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { WalletService } from '../wallet/wallet.service';
import { NotificationService } from '../notifications/notification.service';
import { QueueService } from '../jobs/queue.service';
import { OrderStateService, SYSTEM_ACTOR, type TransitionCtx } from '../orders/order-state.service';
import { PaymentRecordsService } from './payment-records.service';
import { PaymentMethodsService, type GatewayState } from './payment-methods.service';
import { CronService } from '../jobs/cron.service';
import { CashfreeProvider, GatewayOrderPaid, RazorpayProvider, type IPaymentProvider, type WebhookEvent } from './gateway.provider';
import { excessPaise, heldPaise } from '../../domain/payment-money';

const NEGATIVE: OrderStatus[] = ['CANCELLED', 'REJECTED', 'PAYMENT_FAILED', 'DELIVERY_FAILED'];

/** A17 — COD, UPI direct (HDFC, manual verify), gateway (ready, OFF). */
@Injectable()
export class PaymentsService implements OnModuleInit {

  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly wallet: WalletService,
    private readonly notify: NotificationService,
    private readonly queue: QueueService,
    private readonly state: OrderStateService,
    private readonly records: PaymentRecordsService,
    private readonly methods: PaymentMethodsService,
    private readonly cron: CronService,
  ) {
  }

  /**
   * The gateway, built fresh from settings on every call.
   *
   * It used to be built once in the constructor from environment variables, which meant switching
   * the gateway on — or fixing a mistyped key — needed an edit on the server and a restart. The
   * owner is applying for Cashfree now and will be given his keys long after this is live, from
   * his phone, so the keys live in Admin → Payments (encrypted) and are read at the moment they
   * are used. Building the object is a few microseconds; it is not on any hot path, because
   * nothing calls it unless a gateway payment or a webhook is actually in flight.
   *
   * .env still wins where it is set, so a server that would rather keep its keys out of the
   * database entirely can, and nothing about the existing deployment has to change.
   */
  private async provider(forDriver?: string): Promise<IPaymentProvider> {
    /*
     * A webhook names its driver in the URL the gateway was given, and that name wins over the
     * configured one. Answering "not my driver, here's a 200" would mean an unsigned POST to
     * /webhooks/payment/razorpay is accepted without a single check the day someone switches the
     * setting to cashfree. Building the named provider instead means the request still has to
     * carry a valid signature, and with no keys for that driver it simply cannot.
     */
    const driver = forDriver ?? (await this.settings.str('payment_gateway_driver', 'cashfree'));
    if (driver === 'razorpay') {
      return new RazorpayProvider(process.env.GATEWAY_WEBHOOK_SECRET, process.env.GATEWAY_KEY_ID, process.env.GATEWAY_KEY_SECRET);
    }
    const [appId, secretKey, webhookSecret, mode, apiVersion] = await Promise.all([
      this.settings.str('cashfree_app_id'),
      this.settings.secret('cashfree_secret_key'),
      this.settings.secret('cashfree_webhook_secret'),
      this.settings.str('cashfree_mode', 'TEST'),
      this.settings.str('cashfree_api_version', '2025-01-01'),
    ]);
    const key = process.env.CASHFREE_SECRET_KEY || secretKey;
    return new CashfreeProvider(
      // Cashfree signs Payment Gateway webhooks with the CLIENT SECRET (their docs). The separate
      // field stays only as an override for an account that was given a different signing key.
      process.env.CASHFREE_WEBHOOK_SECRET || webhookSecret || key,
      process.env.CASHFREE_APP_ID || appId,
      key,
      mode === 'PROD' ? 'PROD' : 'TEST',
      /^\d{4}-\d{2}-\d{2}$/.test(apiVersion) ? apiVersion : '2025-01-01',
    );
  }

  /**
   * P5d — money for something that is not an order (a plan) goes through the same gateway, keys and signed
   * webhook. Its reference starts with its own prefix ("SUB-"); a captured payment is handed to its owner.
   */
  private readonly external: { prefix: string; captured: (ref: string, gatewayPaymentId: string | null, amountPaise: number | null) => Promise<void> }[] = [];
  registerExternal(prefix: string, captured: (ref: string, gatewayPaymentId: string | null, amountPaise: number | null) => Promise<void>): void {
    this.external.push({ prefix, captured });
  }
  private externalFor(ref: string): ((ref: string, id: string | null, amt: number | null) => Promise<void>) | null {
    return this.external.find((e) => ref.startsWith(e.prefix))?.captured ?? null;
  }

  /** Cashfree down or refusing is not our crash: the customer is told what to do, the log says why. */
  private async openSession(p: CashfreeProvider, i: Parameters<CashfreeProvider['createOrder']>[0]): ReturnType<CashfreeProvider['createOrder']> {
    try {
      return await p.createOrder(i);
    } catch (e) {
      if (e instanceof GatewayOrderPaid) throw conflict('आपका भुगतान हो चुका है। दोबारा पैसे न दें, "भुगतान दोबारा जाँचें" दबाएं', undefined, 'Your payment has already gone through. Do not pay again, press "Check payment again"');
      Log.error('payment.gateway_session_failed', { ref: i.orderNumber, err: String(e) });
      throw new AppError('PAYMENT_METHOD_UNAVAILABLE', { reason: 'भुगतान का पेज अभी नहीं खुला — थोड़ी देर बाद दोबारा कोशिश करें', reasonEn: 'The payment page did not open — please try again a little later' });
    }
  }

  /** The payment page wants a mobile number. An account opened by email has none: then the one on his newest address (C305). */
  private async payer(userId: number): Promise<{ name: string | null; phone10: string }> {
    const u = (await this.db('users').where({ id: userId }).first('name', 'phone')) as { name: string | null; phone: string };
    if (hasPhone(u.phone)) return { name: u.name, phone10: localPhone(u.phone) };
    const a = (await this.db('addresses').where({ user_id: userId }).orderBy('id', 'desc').first('phone')) as { phone: string } | undefined;
    if (!a) throw rule('ऑनलाइन भुगतान के लिए पहले अपना मोबाइल नंबर या पता जोड़ें (मेरा खाता)।', undefined, 'To pay online, first add your mobile number or an address (My account).');
    return { name: u.name, phone10: a.phone.replace(/\D/g, '').slice(-10) };
  }

  /** A Cashfree checkout session for an external reference (plan). Never marks anything paid. */
  async externalSession(i: { ref: string; amount: string; userId: number; returnUrl: string }): Promise<{ driver: string; mode: string; paymentSessionId: string; amount: string }> {
    const ready = await this.gatewayReady();
    if (!ready.ready) throw new AppError('PAYMENT_METHOD_UNAVAILABLE', { reason: 'ऑनलाइन भुगतान अभी चालू नहीं है', reasonEn: 'Online payment is not switched on yet' });
    const provider = await this.provider();
    if (!(provider instanceof CashfreeProvider)) throw new AppError('PAYMENT_METHOD_UNAVAILABLE');
    const customer = await this.payer(i.userId);
    const session = await this.openSession(provider, {
      orderNumber: i.ref,
      amountPaise: toPaise(i.amount),
      customerId: `fb-${i.userId}`,
      phone10: customer.phone10,
      name: customer.name,
      returnUrl: i.returnUrl,
      paymentMethods: await this.onlineMethods(),
    });
    Log.info('payment.gateway_session', { ref: i.ref, driver: provider.name, mode: ready.mode });
    return { driver: provider.name, mode: ready.mode, paymentSessionId: session.paymentSessionId, amount: i.amount };
  }

  /**
   * C165 — first time we see this gateway payment? (inside the caller's transaction). false = the same payment told
   * again (webhook + reconcile, retries) → do nothing. No id from the gateway → true; the caller goes by status then.
   */
  async firstSeen(trx: Knex.Transaction, ref: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<boolean> {
    if (!gatewayPaymentId) return true;
    const r = (await trx.raw('INSERT IGNORE INTO external_payments_seen (gateway_payment_id, ref, amount) VALUES (?, ?, ?)', [String(gatewayPaymentId).slice(0, 64), ref, amountPaise === null ? null : fromPaise(amountPaise)])) as [{ affectedRows: number }];
    return r[0].affectedRows === 1;
  }

  /** C174 — money of an external reference (big order) back to the account it was paid from. `key` = one refund, once. */
  async externalRefund(ref: string, gatewayPaymentId: string, amountPaise: number, key: string): Promise<string> {
    return (await this.provider()).refund(`${ref}:${gatewayPaymentId}`, amountPaise, key);
  }

  /** Ask the gateway about an external reference (the customer came back before the webhook). */
  async externalReconcile(ref: string): Promise<boolean> {
    const captured = this.externalFor(ref);
    if (!captured || !(await this.gatewayReady()).ready) return false;
    const provider = await this.provider();
    if (!(provider instanceof CashfreeProvider)) return false;
    const r = await provider.orderPayments(ref);
    if (r.status !== 'SUCCESS') return false;
    await captured(ref, r.cfPaymentId, r.amountPaise);
    return true;
  }

  /** Admin → "test Cashfree": do the saved keys work, and has their server ever reached ours? Never returns a key. */
  async gatewayTest(): Promise<GatewayTest> {
    const s = await this.gatewayReady();
    const last = (await this.db('webhook_events').where({ provider: 'cashfree' }).orderBy('id', 'desc').first('created_at')) as { created_at: Date } | undefined;
    const base = { mode: s.mode === 'PROD' ? ('PROD' as const) : ('TEST' as const), enabled: s.reason !== 'gateway_disabled', webhookUrl: `${this.env.API_URL.replace(/\/$/, '')}/v1/webhooks/payment/cashfree`, lastWebhookAt: last ? last.created_at.toISOString() : null };
    const p = await this.provider('cashfree');
    try {
      const code = await (p as CashfreeProvider).probe();
      return { ...base, result: code === 404 || code === 200 ? 'OK' : code === 401 || code === 403 ? 'REFUSED' : 'ERROR' };
    } catch (e) {
      if (String(e).includes('not configured')) return { ...base, result: 'NO_KEYS' };
      Log.warn('payment.gateway_test_failed', { err: String(e) });
      return { ...base, result: 'UNREACHABLE' };
    }
  }

  gatewayReady(): Promise<GatewayState> {
    return this.methods.gatewayReady();
  }
  onlineMethods(): Promise<string> {
    return this.methods.onlineMethods();
  }
  upiDirectAvailable(): Promise<boolean> {
    return this.methods.upiDirectAvailable();
  }

  onModuleInit(): void {
    this.state.registerHook({ name: 'payments', after: (ctx) => this.onTransition(ctx) });
    this.queue.register('payment.gateway_refund', (p) => this.gatewayRefund(Number(p.paymentId)));
    // P4 — a lost webhook must not leave a paid customer's order stuck: ask Cashfree every 15 min.
    this.cron.register({ name: 'payments:gateway-reconcile', schedule: { everyMinutes: 15 }, run: async () => `${await this.reconcileStale()} paid` });
  }

  /** State-machine hook: refunds on negative terminal (A15 §11), COD → PAID on delivery (§12). */
  private async onTransition(ctx: TransitionCtx): Promise<void> {
    const { trx, order, to } = ctx;
    const pay = await trx('payments').where({ order_id: order.id }).forUpdate().first();
    if (!pay) return;
    // P5d — a plan delivery was paid from the plan: its money goes back to the plan (plans hook), never to the wallet here.
    if (pay.method === 'PLAN') return;
    if (NEGATIVE.includes(to)) {
      // From what the shop HOLDS — received minus anything already given back — never from what is
      // owed. Using "owed" here subtracted an adjustment's refund twice (domain/payment-money.ts).
      const paid = heldPaise(pay);
      if (pay.status === 'PAID' && paid > 0) {
        if (pay.method === 'GATEWAY' && pay.gateway_payment_id) {
          await trx('payments').where({ id: pay.id }).update({ status: 'REFUND_PENDING' });
          await trx('orders').where({ id: order.id }).update({ payment_status: 'REFUND_PENDING' });
          await this.queue.push('payment.gateway_refund', { paymentId: pay.id }, { trx, priority: 2 });
        } else {
          // UPI / COD money we hold → instant, dispute-free wallet credit.
          await this.wallet.credit(trx, order.customer_id, paid, 'ORDER_REFUND', order.order_number, 'रद्द ऑर्डर का भुगतान वापस');
          await trx('payments').where({ id: pay.id }).update({ status: 'REFUNDED', refund_amount: fromPaise(toPaise(pay.refund_amount) + paid), refunded_at: trx.fn.now(), refund_ref: 'WALLET' });
          await trx('orders').where({ id: order.id }).update({ payment_status: 'REFUNDED' });
        }
      } else if (pay.status === 'AWAITING_VERIFICATION') {
        // ⚠️ the customer really sent money — park it in the admin refund queue, never drop it.
        await trx('payments').where({ id: pay.id }).update({ status: 'REFUND_PENDING' });
        await trx('orders').where({ id: order.id }).update({ payment_status: 'REFUND_PENDING' });
        await this.notify.sendToRole('ADMIN', { type: 'refund.pending', title: '⚠️ रिफंड बाकी', body: `${order.order_number}: ग्राहक ने UTR ${pay.upi_utr ?? ''} से भुगतान किया था, ऑर्डर रद्द हुआ — रिफंड करें।`, linkUrl: '/admin/payments?tab=refunds', channels: ['IN_APP', 'PUSH'], dedupeKey: `refund:${order.order_number}` }, trx);
      } else if (pay.status === 'PENDING') {
        await trx('payments').where({ id: pay.id }).update({ status: 'FAILED', failure_reason: `order ${to}` });
      }
      return;
    }
    if (to === 'RETURNED') {
      // Goods came back after delivery. How much to give back depends on what came back and in
      // what state (half the sabzi? all of it?) — a person decides, so it goes to the refund queue
      // with the full held amount as the ceiling, never paid out automatically.
      if (pay.status === 'PAID' && heldPaise(pay) > 0) {
        await trx('payments').where({ id: pay.id }).update({ status: 'REFUND_PENDING' });
        await trx('orders').where({ id: order.id }).update({ payment_status: 'REFUND_PENDING' });
        await this.notify.sendToRole('ADMIN', { type: 'refund.pending', title: 'वापसी — रिफंड तय करें', body: `${order.order_number}: सामान वापस आया। कितना पैसा लौटाना है, रिफंड कतार में तय करें।`, linkUrl: '/admin/payments?tab=refunds', channels: ['IN_APP', 'PUSH'], dedupeKey: `refund:${order.order_number}` }, trx);
      }
      return;
    }
    if ((to === 'DELIVERED' || to === 'COMPLETED') && pay.method === 'COD') {
      const collected = order.final_grand_total ?? order.grand_total;
      await trx('payments').where({ id: pay.id }).update({ status: 'PAID', paid_at: trx.fn.now(), amount_final: collected, amount_received: collected });
      await trx('orders').where({ id: order.id }).update({ payment_status: 'PAID' });
      order.payment_status = 'PAID'; // later hooks (referral) read it
    }
  }

  private async loadForCustomer(orderNumber: string, userId: number): Promise<{ order: Record<string, unknown>; pay: Record<string, unknown> }> {
    const order = await this.db('orders').where({ order_number: orderNumber, customer_id: userId }).first();
    if (!order) throw notFound();
    const pay = await this.db('payments').where({ order_id: order.id }).first();
    if (!pay) throw notFound();
    return { order, pay };
  }

  async upiDetails(orderNumber: string, userId: number): Promise<unknown> {
    const { order } = await this.loadForCustomer(orderNumber, userId);
    if (order.payment_method !== 'UPI') throw notFound();
    return this.records.upiDetails(orderNumber, String(order.final_grand_total ?? order.grand_total), this.env.API_URL);
  }

  /**
   * Start a gateway payment for an order: returns the session token its checkout needs.
   *
   * Everything the call needs — keys, mode, whether the gateway is on at all — is read at this
   * moment from settings, so the day Cashfree approves the shop the owner pastes three values into
   * Admin → Payments and this begins working. No deploy, no restart, nobody needed.
   *
   * ⚠️ The amount is taken from the ORDER, never from the request. A client that could name its
   * own amount could buy a month of groceries for one rupee.
   */
  async gatewaySession(orderNumber: string, userId: number, client: 'web' | 'app' = 'web'): Promise<{ driver: string; mode: string; paymentSessionId: string; orderNumber: string; amount: string }> {
    const ready = await this.gatewayReady();
    if (!ready.ready) throw new AppError('PAYMENT_METHOD_UNAVAILABLE', { reason: 'ऑनलाइन भुगतान अभी चालू नहीं है — COD या UPI चुनें', reasonEn: 'Online payment is not switched on yet — choose COD or UPI' });
    const { order, pay } = await this.loadForCustomer(orderNumber, userId);
    if (pay.method !== 'GATEWAY') throw notFound();
    if (pay.status === 'PAID') throw conflict('इस ऑर्डर का भुगतान हो चुका है', undefined, 'This order is already paid');
    if (['CANCELLED', 'PAYMENT_FAILED', 'REJECTED'].includes(String(order.status))) throw conflict('यह ऑर्डर रद्द हो चुका है', undefined, 'This order has been cancelled');

    const provider = await this.provider();
    if (!(provider instanceof CashfreeProvider)) throw new AppError('PAYMENT_METHOD_UNAVAILABLE');
    const amount = String(order.final_grand_total ?? order.grand_total);
    const customer = await this.payer(userId);
    const session = await this.openSession(provider, {
      orderNumber,
      amountPaise: toPaise(amount),
      customerId: `fb-${userId}`,
      phone10: customer.phone10,
      name: customer.name,
      // web: back to the order page, which asks the server to check; app: a page that says "go back to the app"
      returnUrl:
        client === 'app'
          ? `${this.env.APP_URL}/pay/done?o=${encodeURIComponent(orderNumber)}`
          : (await this.settings.str('cashfree_return_url')) || `${this.env.APP_URL}/mera/order/${orderNumber}?check=1`,
      paymentMethods: await this.onlineMethods(),
    });
    // The payment is NOT marked paid here, and must never be: only a signed webhook does that.
    // This id is just the handle the customer's browser hands to Cashfree's checkout.
    await this.db('payments').where({ id: pay.id }).update({ gateway_order_id: session.cfOrderId });
    Log.info('payment.gateway_session', { orderNumber, driver: provider.name, mode: ready.mode });
    return { driver: provider.name, mode: ready.mode, paymentSessionId: session.paymentSessionId, orderNumber, amount };
  }

  /** Server-side QR (desktop checkout) — never trust a client-built QR. */
  async upiQrPng(orderNumber: string, userId: number): Promise<Buffer> {
    const d = (await this.upiDetails(orderNumber, userId)) as { intentUrl: string };
    return QRCode.toBuffer(d.intentUrl, { type: 'png', width: 320, margin: 1, errorCorrectionLevel: 'M' });
  }

  /** Customer says "I paid" with a UTR → AWAITING_VERIFICATION. Never PAID from the client. */
  async claimUpi(orderNumber: string, utr: string | undefined, userId: number): Promise<unknown> {
    const { order, pay } = await this.loadForCustomer(orderNumber, userId);
    if (pay.method !== 'UPI') throw new AppError('BUSINESS_RULE', { reason: 'यह UPI ऑर्डर नहीं है' });
    if (!['PENDING', 'FAILED'].includes(String(pay.status))) throw conflict('इस ऑर्डर का भुगतान पहले ही दर्ज है');
    if (['CANCELLED', 'PAYMENT_FAILED', 'REJECTED'].includes(String(order.status))) throw conflict('यह ऑर्डर रद्द हो चुका है');
    try {
      await this.db.transaction(async (trx) => {
        // NULL, not '', when there is no UTR: the column carries a unique index, and MySQL lets
        // NULLs repeat while a second empty string would collide with the previous claim.
        const ref = utr ? utr.toUpperCase() : null;
        // What he was shown on the UPI screen is what he sent. Recorded now, because the shop may
        // still weigh the order short before somebody verifies it — and then the difference is
        // his to get back (see verify()).
        await trx('payments').where({ id: pay.id }).update({ status: 'AWAITING_VERIFICATION', upi_utr: ref, upi_claimed_at: trx.fn.now(), reject_reason: null, amount_received: order.final_grand_total ?? order.grand_total });
        await trx('orders').where({ id: order.id }).update({ payment_status: 'AWAITING_VERIFICATION' });
        await this.notify.sendToPermission(
          'payments.verify',
          {
            type: 'payment.claimed',
            title: 'UPI भुगतान जाँचें',
            body: `${orderNumber} · ₹${Number(order.final_grand_total ?? order.grand_total)}${ref ? ` · UTR ${ref}` : ' · UTR नहीं दिया — बैंक ऐप में रकम और समय से मिलाएं'}`,
            linkUrl: '/admin/payments',
            channels: ['IN_APP', 'PUSH'],
            dedupeKey: `claim:${orderNumber}:${ref ?? 'no-utr'}`,
          },
          trx,
        );
      });
    } catch (e) {
      if (isDuplicateKey(e)) throw new AppError('DUPLICATE_UTR');
      throw e;
    }
    // Small UPI orders can be confirmed on claim; big ones wait for admin (GATE-PAY-CONFIRM decides).
    if (order.status === 'PENDING_PAYMENT' && order.prescription_status !== 'PENDING_REVIEW') {
      try {
        await this.state.changeStatus(orderNumber, 'CONFIRMED', SYSTEM_ACTOR, { note: 'UPI दावा — छोटी राशि' });
      } catch (e) {
        if (!(e instanceof AppError)) throw e; // PAYMENT_NOT_VERIFIED for big amounts is expected
      }
    }
    return { status: 'AWAITING_VERIFICATION' };
  }

  /** ADMIN-only by default (payments.verify) — the money lands in the owner's HDFC account. */
  async verify(paymentId: number, actor: AuthUser, ip: string): Promise<unknown> {
    const orderNumber = await this.db.transaction(async (trx) => {
      const pay = await trx('payments').where({ id: paymentId }).forUpdate().first();
      if (!pay) throw notFound();
      if (!['AWAITING_VERIFICATION', 'PENDING'].includes(pay.status)) throw conflict('इस भुगतान की स्थिति बदल चुकी है');
      const order = await trx('orders').where({ id: pay.order_id }).forUpdate().first('id', 'order_number', 'customer_id', 'grand_total', 'final_grand_total');
      const received = pay.amount_received ?? pay.amount_final ?? pay.amount;
      await trx('payments').where({ id: paymentId }).update({ status: 'PAID', verified_by: actor.id, verified_at: trx.fn.now(), paid_at: trx.fn.now(), amount_received: received });
      await trx('orders').where({ id: order.id }).update({ payment_status: 'PAID' });
      /*
       * ⚠️ The normal UPI path, not an edge case. Small UPI orders are confirmed the moment the
       * customer submits his UTR, while the money is still waiting to be checked — and confirmed
       * orders are exactly the ones the shop weighs and adjusts. So a ₹300 payment can be verified
       * against a ₹250 order. The adjustment could not refund the ₹50 (nothing was PAID yet), and
       * nothing here did either: the customer simply lost it. The difference is settled now.
       */
      const owed = toPaise(order.final_grand_total ?? order.grand_total);
      const over = excessPaise({ amount: pay.amount, amount_received: received, refund_amount: pay.refund_amount }, owed);
      if (over > 0) {
        await this.wallet.credit(trx, order.customer_id, over, 'ORDER_REFUND', order.order_number, 'ऑर्डर बदलाव का अंतर वापस');
        await trx('payments').where({ id: paymentId }).update({ refund_amount: fromPaise(toPaise(pay.refund_amount) + over) });
      }
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'payment.verify', entityType: 'payment', entityId: paymentId, before: { status: pay.status }, after: { status: 'PAID', utr: pay.upi_utr }, ip }, trx);
      await this.notify.send({ userId: order.customer_id, type: 'payment.verified', title: 'भुगतान मिल गया ✓', body: `ऑर्डर ${order.order_number} का भुगतान मिल गया।`, linkUrl: `/mera/order/${order.order_number}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `paid:${order.order_number}` }, trx);
      return order.order_number as string;
    });
    const o = await this.db('orders').where({ order_number: orderNumber }).first('status', 'prescription_status');
    if (o.status === 'PENDING_PAYMENT' && o.prescription_status !== 'PENDING_REVIEW') {
      await this.state.changeStatus(orderNumber, 'CONFIRMED', { id: actor.id, kind: actor.role, permissions: actor.permissions, isGlobalAdmin: actor.isGlobalAdmin }, { note: 'UPI भुगतान जाँचा', ip });
    }
    return { status: 'PAID', orderNumber };
  }

  /** Reject a UTR claim → FAILED; the order is either converted to COD or cancelled. */
  async reject(paymentId: number, reason: string, action: 'CONVERT_COD' | 'CANCEL', actor: AuthUser, ip: string): Promise<unknown> {
    const pay = await this.db('payments').where({ id: paymentId }).first();
    if (!pay) throw notFound();
    /*
     * Only a claim that is still waiting to be checked can be rejected. Rejecting a PAID payment
     * reset it to PENDING, so the cancellation that followed refunded nothing; rejecting one in the
     * refund queue knocked it out of the queue while the customer was still owed his money.
     */
    if (!['AWAITING_VERIFICATION', 'PENDING'].includes(String(pay.status))) throw conflict('इस भुगतान की स्थिति बदल चुकी है — इसे अब अस्वीकार नहीं किया जा सकता', undefined, 'This payment can no longer be rejected');
    const order = await this.db('orders').where({ id: pay.order_id }).first('order_number', 'customer_id');
    if (action === 'CONVERT_COD') return this.convertToCod(order.order_number, actor, ip, reason);
    // The reject and the cancellation stand or fall together: a reject that commits and a cancel that
    // then fails would leave a "PENDING" payment on an order nobody is going to deliver.
    const ac: TransitionCtx['afterCommit'] = [];
    await this.db.transaction(async (trx) => {
      // amount_received is cleared too: the money was not there, so nothing is held.
      await trx('payments').where({ id: paymentId }).update({ status: 'PENDING', reject_reason: reason.slice(0, 255), upi_utr: null, amount_received: null });
      await trx('orders').where({ id: pay.order_id }).update({ payment_status: 'PENDING' });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'payment.reject', entityType: 'payment', entityId: paymentId, before: { status: pay.status, utr: pay.upi_utr }, after: { action }, reason, ip }, trx);
      await this.state.changeStatusInTrx(trx, order.order_number, 'CANCELLED', { id: actor.id, kind: actor.role, permissions: actor.permissions, isGlobalAdmin: actor.isGlobalAdmin }, { note: `भुगतान नहीं मिला: ${reason}`, ip }, ac);
    });
    for (const fn of ac) {
      try { await fn(); } catch (err) { Log.error('payment.after_commit_failed', { paymentId, err: String(err) }); }
    }
    return { status: 'CANCELLED' };
  }

  async convertToCod(orderNumber: string, actor: AuthUser, ip: string, reason = 'COD में बदला'): Promise<unknown> {
    await this.db.transaction(async (trx) => {
      const order = await trx('orders').where({ order_number: orderNumber }).forUpdate().first('id', 'payment_method', 'payment_status', 'customer_id');
      if (!order) throw notFound();
      if (order.payment_status === 'PAID') throw conflict('भुगतान पहले ही हो चुका है');
      await trx('orders').where({ id: order.id }).update({ payment_method: 'COD', payment_status: 'PENDING' });
      await trx('payments').where({ order_id: order.id }).update({ method: 'COD', status: 'PENDING', upi_utr: null, reject_reason: reason.slice(0, 255) });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'payment.convert_cod', entityType: 'order', entityId: orderNumber, before: { method: order.payment_method }, after: { method: 'COD' }, reason, ip }, trx);
      await this.notify.send({ userId: order.customer_id, type: 'payment.cod', title: 'भुगतान का तरीका बदला', body: `ऑर्डर ${orderNumber} अब कैश ऑन डिलीवरी है — सामान मिलने पर भुगतान करें।`, linkUrl: `/mera/order/${orderNumber}`, channels: ['IN_APP', 'PUSH'] }, trx);
    });
    const o = await this.db('orders').where({ order_number: orderNumber }).first('status', 'prescription_status');
    if (o.status === 'PENDING_PAYMENT' && o.prescription_status !== 'PENDING_REVIEW') await this.state.changeStatus(orderNumber, 'CONFIRMED', { id: actor.id, kind: actor.role, permissions: actor.permissions, isGlobalAdmin: actor.isGlobalAdmin }, { note: 'COD में बदला', ip });
    return { status: 'COD' };
  }

  /** Refund-queue resolution (REFUND_PENDING → REFUNDED). Default: wallet credit. */
  async refund(paymentId: number, b: { method: 'WALLET' | 'UPI_MANUAL' | 'GATEWAY'; reference?: string; amount?: string }, actor: AuthUser, ip: string): Promise<unknown> {
    return this.db.transaction(async (trx) => {
      const pay = await trx('payments').where({ id: paymentId }).forUpdate().first();
      if (!pay) throw notFound();
      if (pay.status !== 'REFUND_PENDING') throw conflict('यह भुगतान रिफंड कतार में नहीं है');
      const order = await trx('orders').where({ id: pay.order_id }).first('id', 'order_number', 'customer_id');
      const held = heldPaise(pay);
      const amount = b.amount ? toPaise(b.amount) : held;
      if (amount <= 0) throw conflict('रिफंड राशि शून्य है');
      // A typo of ₹4500 for ₹450 must not become ₹4500 in a customer's wallet.
      if (amount > held) throw new AppError('BUSINESS_RULE', { reason: `इस भुगतान पर अधिकतम ₹${fromPaise(held)} ही वापस हो सकते हैं`, reasonEn: `At most ₹${fromPaise(held)} can be refunded on this payment` });
      if (b.method === 'WALLET') await this.wallet.credit(trx, order.customer_id, amount, 'ORDER_REFUND', order.order_number, 'भुगतान वापस', actor.id);
      let gatewayRef: string | null = null;
      if (b.method === 'GATEWAY') {
        // P4 — full or partial refund back to the customer's card/UPI through Cashfree.
        if (pay.method !== 'GATEWAY' || !pay.gateway_payment_id) throw new AppError('BUSINESS_RULE', { reason: 'यह ऑनलाइन (गेटवे) भुगतान नहीं है', reasonEn: 'This is not a gateway payment' });
        gatewayRef = await (await this.provider()).refund(`${order.order_number}:${pay.gateway_payment_id}`, amount, `${pay.id}x${toPaise(pay.refund_amount)}`);
      }
      await trx('payments').where({ id: paymentId }).update({ status: 'REFUNDED', refund_amount: fromPaise(toPaise(pay.refund_amount) + amount), refunded_at: trx.fn.now(), refund_ref: (gatewayRef ?? b.reference ?? b.method).slice(0, 80) });
      await trx('orders').where({ id: order.id }).update({ payment_status: 'REFUNDED' });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'refund.initiate', entityType: 'payment', entityId: paymentId, after: { amount: fromPaise(amount), method: b.method, reference: b.reference }, ip }, trx);
      await this.notify.send({ userId: order.customer_id, type: 'payment.refunded', title: 'रिफंड हो गया', body: `ऑर्डर ${order.order_number} के ₹${Number(fromPaise(amount))} ${b.method === 'WALLET' ? 'आपके वॉलेट में' : b.method === 'GATEWAY' ? 'आपके कार्ड/UPI/बैंक में (3–7 दिन)' : 'आपके UPI में'} वापस भेजे गए।`, channels: ['IN_APP', 'PUSH'] }, trx);
      return { status: 'REFUNDED', amount: fromPaise(amount) };
    });
  }

  /** "अटके हुए भुगतान" — should be empty every evening. */
  async pending(): Promise<{ awaiting: unknown[]; stuck: unknown[]; refunds: unknown[] }> {
    const cols = ['p.id', 'p.method', 'p.status', 'p.amount', 'p.amount_final as amountFinal', 'p.upi_utr as utr', 'p.upi_claimed_at as claimedAt', 'o.order_number as orderNumber', 'o.status as orderStatus', 'o.ship_name as customer', 'o.placed_at as placedAt'];
    const [awaiting, stuck, refunds] = await Promise.all([
      this.db('payments as p').join('orders as o', 'o.id', 'p.order_id').where('p.status', 'AWAITING_VERIFICATION').orderBy('p.upi_claimed_at').select(cols),
      this.db('payments as p').join('orders as o', 'o.id', 'p.order_id').whereIn('o.payment_status', ['PENDING', 'AWAITING_VERIFICATION']).whereIn('o.status', ['DELIVERED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'COMPLETED']).select(cols),
      this.db('payments as p').join('orders as o', 'o.id', 'p.order_id').where('p.status', 'REFUND_PENDING').orderBy('p.updated_at').select([...cols, 'p.amount_received', 'p.refund_amount']),
    ]);
    // The refund screen offers "held" — the most that may go back — never the amount owed.
    const withHeld = (refunds as (Record<string, unknown> & { amount: string; amount_received: string | null; refund_amount: string })[]).map(({ amount_received, refund_amount, ...r }) => ({
      ...r,
      held: fromPaise(heldPaise({ amount: r.amount, amount_received, refund_amount })),
    }));
    return { awaiting, stuck, refunds: withHeld };
  }

  // ───────────── gateway webhook (A17) ─────────────
  async webhook(driver: string, rawBody: Buffer | undefined, headers: Record<string, string | string[] | undefined>): Promise<{ received: true }> {
    if (!rawBody) return { received: true };
    const gateway = await this.provider(driver);
    // An unknown driver in the URL is not a gateway we ever configured — nothing to verify against.
    if (driver !== gateway.name) return { received: true };
    const ok = gateway.verifyWebhook(rawBody, headers);
    if (!ok) {
      Log.warn('security.webhook_bad_signature', { driver });
      throw new AppError('VALIDATION_FAILED'); // 400 — signature mismatch is the one non-200
    }
    let evt;
    try {
      evt = gateway.parseWebhook(rawBody);
    } catch (e) {
      Log.warn('webhook.unparseable', { err: String(e) });
      return { received: true };
    }
    try {
      await this.db('webhook_events').insert({ provider: driver, event_id: evt.eventId.slice(0, 120), event_type: evt.type, payload: rawBody.toString('utf8').slice(0, 60000), signature_ok: 1 });
    } catch (e) {
      if (isDuplicateKey(e)) return { received: true }; // already processed — idempotent
      throw e;
    }
    await this.processEvent(driver, evt);
    return { received: true }; // always 200 so the gateway stops retrying; what failed here is taken up again by retryEvents()
  }

  private async processEvent(driver: string, evt: WebhookEvent): Promise<boolean> {
    const row = this.db('webhook_events').where({ provider: driver, event_id: evt.eventId.slice(0, 120) });
    try {
      if (evt.orderNumber && evt.type === 'captured') {
        await this.applyCaptured(evt.orderNumber, evt.gatewayPaymentId, evt.amountPaise);
      } else if (evt.orderNumber && evt.type === 'failed' && !this.externalFor(evt.orderNumber)) {
        await this.state.changeStatus(evt.orderNumber, 'PAYMENT_FAILED', SYSTEM_ACTOR, { note: 'gateway failed' }).catch((err) => Log.warn('webhook.fail_transition', { err: String(err) }));
      }
      await row.update({ processed_at: this.db.fn.now(), error: null });
      return true;
    } catch (e) {
      await row.update({ error: String(e).slice(0, 500) });
      Log.error('webhook.process_failed', { err: String(e) });
      return false;
    }
  }

  /**
   * C269 — the gateway was told "received" but our side stumbled (database restarting, a lock): its signed message is
   * kept, so it is worked through again here. Every step under it ignores a payment it has already seen.
   */
  private async retryEvents(): Promise<number> {
    const rows = (await this.db('webhook_events')
      .where({ signature_ok: 1 })
      .whereNull('processed_at')
      .whereRaw('created_at BETWEEN NOW() - INTERVAL 1 DAY AND NOW() - INTERVAL 2 MINUTE')
      .orderBy('id')
      .limit(20)
      .select('provider', 'payload')) as { provider: string; payload: unknown }[];
    let done = 0;
    for (const r of rows) {
      const gateway = await this.provider(r.provider);
      if (await this.processEvent(r.provider, gateway.parseWebhook(Buffer.from(typeof r.payload === 'string' ? r.payload : JSON.stringify(r.payload))))) done++;
    }
    return done;
  }

  /** Paid, but the step to "confirmed" failed at that moment: the shop never saw the order. */
  private async confirmPaid(): Promise<void> {
    const stuck = (await this.db('orders').where({ payment_method: 'GATEWAY', payment_status: 'PAID', status: 'PENDING_PAYMENT' }).whereRaw('updated_at < NOW() - INTERVAL 1 MINUTE').limit(50).pluck('order_number')) as string[];
    for (const no of stuck) await this.state.changeStatus(no, 'CONFIRMED', SYSTEM_ACTOR, { note: 'gateway captured' }).catch((err) => Log.warn('webhook.confirm_failed', { orderNumber: no, err: String(err) }));
  }

  /** A gateway payment the gateway says it took — from a signed webhook or from asking it (reconcile). */
  private async applyCaptured(orderNumber: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<'PAID' | 'REFUND_PENDING' | 'SKIPPED'> {
    const ext = this.externalFor(orderNumber);
    if (ext) {
      await ext(orderNumber, gatewayPaymentId, amountPaise);
      return 'PAID';
    }
    // The read and the write happen under one row lock: a webhook and a reconcile (or two retries)
    // arriving together must not both record the money.
    const r = await this.db.transaction(async (trx) => {
      const o = await trx('orders').where({ order_number: orderNumber }).forUpdate().first('id', 'status', 'payment_status', 'customer_id', 'grand_total', 'final_grand_total');
      if (!o) return null;
      if (['PAID', 'REFUND_PENDING', 'REFUNDED'].includes(String(o.payment_status))) {
        // C165 — the same payment told again → nothing. A DIFFERENT payment for an order already paid is the customer's
        // extra money: it goes back whole to his wallet, once, and the order's own payment row is not touched.
        const pay = await trx('payments').where({ order_id: o.id }).first('gateway_payment_id');
        if (!gatewayPaymentId || !amountPaise || String(pay?.gateway_payment_id ?? '') === String(gatewayPaymentId)) return null;
        if (!(await this.firstSeen(trx, orderNumber, gatewayPaymentId, amountPaise))) return null;
        await this.wallet.credit(trx, Number(o.customer_id), amountPaise, 'ORDER_REFUND', orderNumber, 'दोबारा आया ऑनलाइन पैसा वापस');
        return null;
      }
      const owed = o.final_grand_total ?? o.grand_total;
      // The gateway says how much it actually took; that is what the shop received.
      const received = amountPaise !== null ? fromPaise(amountPaise) : owed;
      /*
       * ⚠️ Money arriving for an order that is already dead.
       *
       * A customer can pay on Cashfree's page after the order was cancelled behind him (auto-
       * cancel for an unpaid order, the shop running out of stock). Marking that PAID left the
       * money with the shop on an order nobody was going to deliver, and nothing would ever
       * refund it. It goes into the refund queue instead, and the owner is told at once.
       */
      const dead = ['CANCELLED', 'REJECTED', 'PAYMENT_FAILED', 'DELIVERY_FAILED'].includes(String(o.status));
      await trx('payments').where({ order_id: o.id }).update({ status: dead ? 'REFUND_PENDING' : 'PAID', paid_at: trx.fn.now(), gateway_payment_id: gatewayPaymentId, amount_received: received });
      await trx('orders').where({ id: o.id }).update({ payment_status: dead ? 'REFUND_PENDING' : 'PAID' });
      return { dead, received, status: String(o.status) };
    });
    if (!r) return 'SKIPPED';
    if (r.dead) {
      await this.notify.sendToRole('ADMIN', { type: 'refund.pending', title: '⚠️ रिफंड बाकी', body: `${orderNumber}: ऑनलाइन भुगतान ₹${r.received} रद्द ऑर्डर पर आया — रिफंड करें।`, linkUrl: '/admin/payments?tab=refunds', channels: ['IN_APP', 'PUSH'], dedupeKey: `refund:${orderNumber}` });
      return 'REFUND_PENDING';
    }
    // "Paid only when the gateway says so" (MASTER §7): the order is confirmed here and nowhere else.
    if (r.status === 'PENDING_PAYMENT') {
      await this.state.changeStatus(orderNumber, 'CONFIRMED', SYSTEM_ACTOR, { note: 'gateway captured' }).catch((err) => Log.warn('webhook.confirm_failed', { err: String(err) }));
    }
    return 'PAID';
  }

  /**
   * P4 reconciliation: ask Cashfree what happened to a gateway order that still shows unpaid here
   * (customer came back from their page before the webhook; webhook lost). Customer (own order),
   * admin "check now", and the half-hourly job all come through here. Never trusts the client.
   */
  async reconcile(orderNumber: string, userId: number | null): Promise<{ paymentStatus: string; gateway: string }> {
    const order = await this.db('orders').where(userId === null ? { order_number: orderNumber } : { order_number: orderNumber, customer_id: userId }).first('id', 'payment_status', 'payment_method');
    if (!order) throw notFound();
    if (order.payment_method !== 'GATEWAY' || order.payment_status === 'PAID' || !(await this.gatewayReady()).ready) return { paymentStatus: String(order.payment_status), gateway: 'SKIPPED' };
    const provider = await this.provider();
    if (!(provider instanceof CashfreeProvider)) return { paymentStatus: String(order.payment_status), gateway: 'SKIPPED' };
    const r = await provider.orderPayments(orderNumber);
    if (r.status === 'SUCCESS') await this.applyCaptured(orderNumber, r.cfPaymentId, r.amountPaise);
    const now = await this.db('orders').where({ id: order.id }).first('payment_status');
    return { paymentStatus: String(now.payment_status), gateway: r.status };
  }

  /** The job: gateway orders still unpaid 10–180 minutes after placing. */
  async reconcileStale(): Promise<number> {
    if (!(await this.gatewayReady()).ready) return 0;
    await this.retryEvents();
    await this.confirmPaid();
    const rows = (await this.db('orders')
      .where({ payment_method: 'GATEWAY' })
      .whereIn('payment_status', ['PENDING'])
      .whereRaw('placed_at BETWEEN NOW() - INTERVAL 180 MINUTE AND NOW() - INTERVAL 10 MINUTE')
      .limit(50)
      .pluck('order_number')) as string[];
    let paid = 0;
    for (const no of rows) {
      try {
        if ((await this.reconcile(no, null)).paymentStatus === 'PAID') paid++;
      } catch (e) {
        Log.warn('payment.reconcile_failed', { orderNumber: no, err: String(e) });
      }
    }
    return paid;
  }

  private async gatewayRefund(paymentId: number): Promise<void> {
    const pay = await this.db('payments').where({ id: paymentId }).first();
    if (!pay || pay.status !== 'REFUND_PENDING' || !pay.gateway_payment_id) return;
    const amount = heldPaise(pay);
    if (amount <= 0) return;
    // Cashfree refunds are keyed by OUR order id + their payment id ("<orderNumber>:<cfPaymentId>").
    const order = await this.db('orders').where({ id: pay.order_id }).first('order_number');
    const ref = await (await this.provider()).refund(`${order.order_number}:${pay.gateway_payment_id}`, amount, `${pay.id}x${toPaise(pay.refund_amount)}`);
    await this.db('payments').where({ id: paymentId }).update({ status: 'REFUNDED', refund_ref: ref, refunded_at: this.db.fn.now(), refund_amount: fromPaise(toPaise(pay.refund_amount) + amount) });
    await this.db('orders').where({ id: pay.order_id }).update({ payment_status: 'REFUNDED' });
  }

  async gatewayEnabled(): Promise<boolean> {
    return (await this.gatewayReady()).ready;
  }
}
