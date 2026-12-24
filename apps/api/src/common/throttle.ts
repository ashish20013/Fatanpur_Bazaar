import { createHmac } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { LRUCache } from 'lru-cache';
import { edgeInfo } from './edge';
import { clientIp } from './types';
import { safeEqual } from './utils/hash';

const WINDOW_MS = 300_000;
export interface Limits {
  /** one signed-in person */
  user: number;
  /** everybody without a login behind one address */
  guest: number;
  /** everything from one address, signed in or not */
  address: number;
}
/**
 * Mobile networks put hundreds of phones behind one address, so 300 requests per address (the old rule) meant ten villagers
 * on the same network could shut each other out. A signed-in person has his own count; an address has a much higher one.
 */
export const LIMITS: Limits = { user: 600, guest: 1500, address: 6000 };

/** The user id of a token this server signed and that has not run out; null otherwise. Only picks the bucket — never a login. */
export function signedUser(authorization: string | undefined, secret: string, now = Date.now()): string | null {
  if (!authorization?.startsWith('Bearer ') || authorization.length > 2048) return null;
  const [h, p, s, extra] = authorization.slice(7).trim().split('.');
  if (!h || !p || !s || extra !== undefined) return null;
  if (!safeEqual(createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url'), s)) return null;
  try {
    const c = JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as { sub?: unknown; exp?: unknown };
    return typeof c.exp === 'number' && c.exp * 1000 > now && c.sub ? String(c.sub) : null;
  } catch {
    return null;
  }
}

/** In memory (one API process); the limits that guard OTPs, orders and money are in the database. */
export function globalThrottle(secret: string, limits: Limits = LIMITS): (req: Request, res: Response, next: NextFunction) => void {
  const hits = new LRUCache<string, { n: number; reset: number }>({ max: 20_000 });
  const over = (key: string, limit: number, now: number): number => {
    const cur = hits.get(key);
    const e = !cur || cur.reset < now ? { n: 0, reset: now + WINDOW_MS } : cur;
    e.n++;
    hits.set(key, e);
    return e.n > limit ? Math.ceil((e.reset - now) / 1000) : 0;
  };
  return (req, res, next) => {
    // The website rebuilding its own page cache is the shop's server, not a shopper: it is not counted. A shopper's
    // request through the website is counted under the shopper's own address (common/edge.ts).
    const edge = edgeInfo(req);
    if (edge.trusted && !edge.clientIp) return next();
    const now = Date.now();
    const ip = clientIp(req);
    const user = signedUser(req.headers.authorization, secret, now);
    const wait = Math.max(over(`a:${ip}`, limits.address, now), user ? over(`u:${user}`, limits.user, now) : over(`g:${ip}`, limits.guest, now));
    if (!wait) return next();
    res.setHeader('Retry-After', String(wait));
    res.status(429).json({ ok: false, error: { code: 'RATE_LIMITED', message: 'बहुत ज़्यादा कोशिश — थोड़ी देर बाद फिर करें', messageEn: 'Too many requests — please try again in a while' } });
  };
}
