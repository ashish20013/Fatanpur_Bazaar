import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import webpush from 'web-push';
import { Log } from '../../common/logger';

/** One interface for FCM (mobile) and Web Push (browser) — A25. */
export interface PushMessage {
  title: string;
  body: string;
  linkUrl?: string | null;
  data?: Record<string, string>;
  /** not worth delivering later than this */
  ttlSec?: number;
}
export type PushOutcome = 'SENT' | 'INVALID_TOKEN' | 'RETRY';
export interface INotificationProvider {
  readonly enabled: boolean;
  send(target: string, msg: PushMessage): Promise<PushOutcome>;
}

/**
 * C165, C258 — kinds a person must HEAR with the app closed (he loses the work, or the call, otherwise).
 *
 * They go to a phone as DATA only. A message with a `notification` part is drawn by Android itself while the app is in the
 * background: one short sound, no lock-screen page, and our own code (FbMessagingService.kt) is never asked. With data only,
 * that code always runs and rings until he answers or the time is up.
 */
export const LOUD_KINDS: ReadonlySet<string> = new Set(['pool', 'incoming_order', 'seller_order', 'worker_offer', 'ride_offer', 'call']);
/** The app's "ऑर्डर अपडेट" channel (MainApplication.kt): drops down over whatever is open; plain "orders" only lies in the list. */
const UPDATES_CHANNEL = 'fatanpur_orders';
/** for the phone's own code, never shown: the call is over, stop ringing */
const SILENT_KINDS: ReadonlySet<string> = new Set(['call_end']);

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

/**
 * FCM HTTP v1 without firebase-admin (saves ~40 MB / thousands of inodes on shared hosting):
 * sign a service-account JWT → OAuth token (cached ~55 min) → POST messages:send.
 */
export class FcmProvider implements INotificationProvider {
  readonly enabled: boolean;
  private sa: ServiceAccount | null = null;
  private token: { value: string; exp: number } | null = null;

  /** `source` = a path to the JSON file (.env) or the JSON itself (Global Admin panel, v2 P2.6). */
  constructor(source: string | undefined) {
    if (source) {
      try {
        const text = source.trimStart().startsWith('{') ? source : readFileSync(source, 'utf8');
        this.sa = JSON.parse(text) as ServiceAccount;
      } catch (e) {
        Log.error('fcm.service_account_unreadable', { err: String(e) });
      }
    }
    this.enabled = this.sa !== null;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.exp > Date.now() + 60_000) return this.token.value;
    const sa = this.sa as ServiceAccount;
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claim = Buffer.from(
      JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }),
    ).toString('base64url');
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${claim}`);
    const jwt = `${header}.${claim}.${signer.sign(sa.private_key).toString('base64url')}`;
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`FCM oauth ${res.status}`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return j.access_token;
  }

  /** `dry` = Google only checks the key and the phone's address, nothing is delivered. */
  async send(token: string, msg: PushMessage, dry = false): Promise<PushOutcome> {
    if (!this.sa) return 'RETRY';
    const kind = msg.data?.kind ?? '';
    const own = LOUD_KINDS.has(kind) || SILENT_KINDS.has(kind);
    const data = { ...(msg.data ?? {}), ...(msg.linkUrl ? { link: msg.linkUrl } : {}), ...(own ? { title: msg.title, body: msg.body } : {}) };
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${this.sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await this.accessToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        ...(dry ? { validate_only: true } : {}),
        message: {
          token,
          // Google accepts text values only
          data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
          ...(own ? {} : { notification: { title: msg.title, body: msg.body } }),
          // a ring that arrives after the caller gave up helps nobody
          android: { priority: 'HIGH', ...(msg.ttlSec ? { ttl: `${msg.ttlSec}s` } : {}), ...(own ? {} : { notification: { channel_id: msg.data?.channelId ?? UPDATES_CHANNEL } }) },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return 'SENT';
    const text = await res.text();
    if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT|NOT_FOUND/.test(text)) return 'INVALID_TOKEN';
    throw new Error(`FCM ${res.status}`);
  }
}

export class WebPushProvider implements INotificationProvider {
  readonly enabled: boolean;
  constructor(publicKey: string | undefined, privateKey: string | undefined, subject: string) {
    this.enabled = Boolean(publicKey && privateKey);
    if (this.enabled) webpush.setVapidDetails(subject, publicKey as string, privateKey as string);
  }
  /** target = JSON {endpoint, keys:{p256dh, auth}} */
  async send(target: string, msg: PushMessage): Promise<PushOutcome> {
    try {
      await webpush.sendNotification(JSON.parse(target) as webpush.PushSubscription, JSON.stringify({ title: msg.title, body: msg.body, url: msg.linkUrl ?? '/', loud: LOUD_KINDS.has(msg.data?.kind ?? ''), tag: msg.data?.callId ?? msg.data?.orderNumber ?? null }), { TTL: msg.ttlSec ?? 3600, urgency: LOUD_KINDS.has(msg.data?.kind ?? '') ? 'high' : 'normal', timeout: 10_000 });
      return 'SENT';
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'INVALID_TOKEN';
      throw e;
    }
  }
}
