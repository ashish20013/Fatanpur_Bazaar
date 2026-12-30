import { createHmac } from 'node:crypto';
import { safeEqual } from '../../common/utils/hash';

/** IPaymentProvider — gateway code is ready but OFF (settings.gateway_enabled = 0). */
export interface WebhookEvent {
  eventId: string;
  type: 'captured' | 'failed' | 'refunded' | 'other';
  orderNumber: string | null;
  gatewayPaymentId: string | null;
  amountPaise: number | null;
}
export interface IPaymentProvider {
  readonly name: string;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean;
  parseWebhook(rawBody: Buffer): WebhookEvent;
  /** `key`: the same key can never give the money back twice, however often it is asked. */
  refund(gatewayPaymentId: string, amountPaise: number, key: string): Promise<string>;
}

/** Razorpay-style: X-Razorpay-Signature = HMAC-SHA256(rawBody, webhook secret), hex. */
export class RazorpayProvider implements IPaymentProvider {
  readonly name = 'razorpay';
  constructor(private readonly webhookSecret: string | undefined, private readonly keyId?: string, private readonly keySecret?: string) {}

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean {
    const sig = headers['x-razorpay-signature'];
    if (!this.webhookSecret || typeof sig !== 'string') return false;
    const expected = createHmac('sha256', this.webhookSecret).update(rawBody).digest('hex');
    return safeEqual(expected, sig); // timing-safe
  }

  parseWebhook(rawBody: Buffer): WebhookEvent {
    const j = JSON.parse(rawBody.toString('utf8')) as { id?: string; event?: string; payload?: { payment?: { entity?: { id?: string; amount?: number; notes?: { order_number?: string } } } } };
    const p = j.payload?.payment?.entity;
    const type = j.event === 'payment.captured' ? 'captured' : j.event === 'payment.failed' ? 'failed' : j.event === 'refund.processed' ? 'refunded' : 'other';
    return { eventId: String(j.id ?? `${j.event}:${p?.id}`), type, orderNumber: p?.notes?.order_number ?? null, gatewayPaymentId: p?.id ?? null, amountPaise: typeof p?.amount === 'number' ? p.amount : null };
  }

  async refund(gatewayPaymentId: string, amountPaise: number, _key: string): Promise<string> {
    if (!this.keyId || !this.keySecret) throw new Error('gateway keys not configured');
    const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(gatewayPaymentId)}/refund`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ amount: amountPaise }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`refund failed ${res.status}`);
    return ((await res.json()) as { id: string }).id;
  }
}

/** The customer asked to pay again, but Cashfree already has his money: our webhook is only late. */
export class GatewayOrderPaid extends Error {}

/**
 * Cashfree — the gateway this shop is actually applying for.
 *
 * Every credential comes from the settings table, not from .env, because the owner will be handed
 * them by Cashfree weeks after the site is live and will type them into Admin → Payments from his
 * phone. The two that matter are stored encrypted (common/utils/secretbox) and this class is
 * constructed per request with freshly decrypted values, so switching the gateway on, or pasting a
 * corrected key, takes effect on the next request with no deploy and no restart.
 *
 * ⚠️ Their webhook signature is NOT a plain HMAC of the body.
 *
 * It is Base64(HMAC-SHA256(timestamp + rawBody, client secret)) — the `x-webhook-timestamp` header
 * value immediately followed by the body, NO separator (their docs, checked Dec 2026; an earlier
 * version of this file put a "." between them and would have rejected every genuine payment). The
 * timestamp is in MILLISECONDS. It must be computed on the RAW bytes — before any JSON parse, because re-serialising
 * changes whitespace and key order and the signature stops matching for reasons nobody can see in
 * a log. Get either detail wrong and one of two things happens: every genuine payment is rejected,
 * or, far worse, verification is skipped and anyone who knows an order number can post "paid" to
 * this endpoint and have goods delivered for free.
 */
export class CashfreeProvider implements IPaymentProvider {
  readonly name = 'cashfree';
  constructor(
    private readonly webhookSecret: string | undefined,
    private readonly appId?: string,
    private readonly secretKey?: string,
    private readonly mode: 'TEST' | 'PROD' = 'TEST',
    /** x-api-version (Admin → Payments, default 2025-01-01). */
    private readonly apiVersion: string = '2025-01-01',
  ) {}

  private headers(): Record<string, string> {
    return { 'x-client-id': this.appId ?? '', 'x-client-secret': this.secretKey ?? '', 'x-api-version': this.apiVersion, 'content-type': 'application/json' };
  }

  private base(): string {
    return this.mode === 'PROD' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean {
    const sig = headers['x-webhook-signature'];
    const ts = headers['x-webhook-timestamp'];
    if (!this.webhookSecret || typeof sig !== 'string' || typeof ts !== 'string') return false;
    /*
     * Reject anything older than five minutes. Without it a signature stays valid forever, so a
     * webhook captured once (a proxy log, a misconfigured relay) can be replayed to re-confirm a
     * refunded order. The duplicate-event table stops an exact repeat; this stops a stale one.
     */
    const n = Number(ts);
    // milliseconds (13 digits) per their docs; seconds accepted too in case they ever change it
    const sec = n > 1e12 ? n / 1000 : n;
    const age = Math.abs(Date.now() / 1000 - sec);
    if (!Number.isFinite(age) || age > 300) return false;
    const expected = createHmac('sha256', this.webhookSecret).update(Buffer.concat([Buffer.from(ts, 'utf8'), rawBody])).digest('base64');
    return safeEqual(expected, sig); // timing-safe
  }

  parseWebhook(rawBody: Buffer): WebhookEvent {
    const j = JSON.parse(rawBody.toString('utf8')) as {
      type?: string;
      event_time?: string;
      data?: { order?: { order_id?: string; order_amount?: number }; payment?: { cf_payment_id?: string | number; payment_status?: string; payment_amount?: number } };
    };
    const order = j.data?.order;
    const payment = j.data?.payment;
    const status = String(payment?.payment_status ?? '').toUpperCase();
    const type: WebhookEvent['type'] =
      j.type === 'PAYMENT_SUCCESS_WEBHOOK' || status === 'SUCCESS' ? 'captured' :
      j.type === 'PAYMENT_FAILED_WEBHOOK' || status === 'FAILED' || status === 'USER_DROPPED' ? 'failed' :
      j.type === 'REFUND_STATUS_WEBHOOK' ? 'refunded' : 'other';
    const paymentId = payment?.cf_payment_id === undefined || payment.cf_payment_id === null ? null : String(payment.cf_payment_id);
    // Their events carry no id of their own, so the payment id (or the order, for a drop-off with
    // no payment yet) is what makes a repeat detectable in webhook_events.
    const eventId = `${j.type ?? 'event'}:${paymentId ?? order?.order_id ?? j.event_time ?? ''}`;
    const rupees = payment?.payment_amount ?? order?.order_amount ?? null;
    return {
      eventId,
      type,
      // We send our own order number as their order_id, so it comes straight back.
      orderNumber: order?.order_id ?? null,
      gatewayPaymentId: paymentId,
      // ⚠️ Cashfree talks in rupees (a decimal), not paise. Rounding here rather than trusting a
      // float keeps a ₹245.10 order from ever reading as 24509 paise.
      amountPaise: typeof rupees === 'number' ? Math.round(rupees * 100) : null,
    };
  }

  async refund(gatewayPaymentId: string, amountPaise: number, key: string): Promise<string> {
    if (!this.appId || !this.secretKey) throw new Error('gateway keys not configured');
    // Their refund endpoint is keyed by OUR order id, and cf_payment_id identifies which payment
    // inside it — so the caller passes "<orderNumber>:<cfPaymentId>" and we split it here.
    const [orderId = '', cfPaymentId] = gatewayPaymentId.includes(':') ? gatewayPaymentId.split(':') : [gatewayPaymentId, gatewayPaymentId];
    // C174 — was `…-${Date.now()}`: when their answer was lost, the next try was a NEW refund and the money could go back twice.
    const refundId = `rf${cfPaymentId}x${key}`.replace(/[^A-Za-z0-9]/g, '').slice(-40);
    const url = `${this.base()}/orders/${encodeURIComponent(orderId)}/refunds`;
    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ refund_amount: Number((amountPaise / 100).toFixed(2)), refund_id: refundId, refund_note: 'Order cancelled' }),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return refundId;
    // refused — perhaps only because an earlier try did arrive
    const old = await fetch(`${url}/${refundId}`, { headers: this.headers(), signal: AbortSignal.timeout(15_000) });
    const x = old.ok ? ((await old.json()) as { refund_status?: string; refund_amount?: number }) : null;
    if (x && ['SUCCESS', 'PENDING', 'ONHOLD'].includes(String(x.refund_status).toUpperCase()) && Math.round(Number(x.refund_amount) * 100) === amountPaise) return refundId;
    throw new Error(`cashfree refund failed ${res.status}`);
  }

  /** Create a payment session. The customer is sent to Cashfree's checkout with this token. */
  async createOrder(input: { orderNumber: string; amountPaise: number; customerId: string; phone10: string; name: string | null; returnUrl: string | null; paymentMethods?: string }): Promise<{ paymentSessionId: string; cfOrderId: string }> {
    if (!this.appId || !this.secretKey) throw new Error('gateway keys not configured');
    const res = await fetch(`${this.base()}/orders`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        order_id: input.orderNumber,
        order_amount: Number((input.amountPaise / 100).toFixed(2)),
        order_currency: 'INR',
        customer_details: {
          customer_id: input.customerId,
          customer_phone: input.phone10,
          customer_name: input.name ?? undefined,
        },
        // P4 — only the options the owner switched on (Admin → Payments): "upi,cc,dc,nb,app"
        order_meta: input.returnUrl || input.paymentMethods ? { return_url: input.returnUrl ?? undefined, payment_methods: input.paymentMethods || undefined } : undefined,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => ({}))) as { payment_session_id?: string; cf_order_id?: string | number; message?: string };
    // "Pay again": they never take the same order id twice, so the page of the first try is opened once more
    if (res.status === 409) return this.reopenOrder(input.orderNumber, input.amountPaise);
    if (!res.ok || !body.payment_session_id) throw new Error(`cashfree order failed ${res.status}${body.message ? `: ${body.message}` : ''}`);
    return { paymentSessionId: body.payment_session_id, cfOrderId: String(body.cf_order_id ?? input.orderNumber) };
  }

  private async reopenOrder(orderNumber: string, amountPaise: number): Promise<{ paymentSessionId: string; cfOrderId: string }> {
    const res = await fetch(`${this.base()}/orders/${encodeURIComponent(orderNumber)}`, { headers: this.headers(), signal: AbortSignal.timeout(15_000) });
    const o = (await res.json().catch(() => ({}))) as { order_status?: string; order_amount?: number; payment_session_id?: string; cf_order_id?: string | number };
    if (!res.ok) throw new Error(`cashfree order read failed ${res.status}`);
    if (o.order_status === 'PAID') throw new GatewayOrderPaid(orderNumber);
    if (o.order_status !== 'ACTIVE' || !o.payment_session_id) throw new Error(`cashfree order is ${o.order_status ?? 'unknown'}`);
    if (Math.round(Number(o.order_amount) * 100) !== amountPaise) throw new Error('cashfree order has another amount');
    return { paymentSessionId: o.payment_session_id, cfOrderId: String(o.cf_order_id ?? orderNumber) };
  }

  /** Are the keys good? Asks for an order that does not exist: 404 = the keys were accepted, 401 / 403 = refused. */
  async probe(): Promise<number> {
    if (!this.appId || !this.secretKey) throw new Error('gateway keys not configured');
    const res = await fetch(`${this.base()}/orders/fb-key-check-${Date.now()}`, { headers: this.headers(), signal: AbortSignal.timeout(15_000) });
    return res.status;
  }

  /**
   * P4 reconciliation — what Cashfree itself says about an order's payments, for when a webhook
   * never arrived (their retries ran out, our server was down). The newest SUCCESS wins.
   */
  async orderPayments(orderNumber: string): Promise<{ status: 'SUCCESS' | 'FAILED' | 'PENDING' | 'NONE'; cfPaymentId: string | null; amountPaise: number | null }> {
    if (!this.appId || !this.secretKey) throw new Error('gateway keys not configured');
    const res = await fetch(`${this.base()}/orders/${encodeURIComponent(orderNumber)}/payments`, { headers: this.headers(), signal: AbortSignal.timeout(15_000) });
    if (res.status === 404) return { status: 'NONE', cfPaymentId: null, amountPaise: null };
    if (!res.ok) throw new Error(`cashfree payments failed ${res.status}`);
    const list = ((await res.json()) as { cf_payment_id?: string | number; payment_status?: string; payment_amount?: number }[]) ?? [];
    const ok = list.find((p) => String(p.payment_status).toUpperCase() === 'SUCCESS');
    if (ok) return { status: 'SUCCESS', cfPaymentId: String(ok.cf_payment_id), amountPaise: typeof ok.payment_amount === 'number' ? Math.round(ok.payment_amount * 100) : null };
    if (!list.length) return { status: 'NONE', cfPaymentId: null, amountPaise: null };
    const anyPending = list.some((p) => ['PENDING', 'NOT_ATTEMPTED'].includes(String(p.payment_status).toUpperCase()));
    return { status: anyPending ? 'PENDING' : 'FAILED', cfPaymentId: null, amountPaise: null };
  }
}
