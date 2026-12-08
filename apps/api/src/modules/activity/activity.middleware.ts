import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import { clientIp, isGlobalAdmin, type AppRequest } from '../../common/types';
import { ActivityService } from './activity.service';

const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Not worth a row: liveness probes. */
const SKIP = /^\/v1\/health(\/|$)/;
/** Login/OTP bodies: only the masked phone and purpose are kept, never the code. */
const AUTH = /^\/v1\/auth\//;
/** Payment-provider callbacks: signed raw bodies, nothing a person typed. */
const WEBHOOK = /^\/v1\/webhooks\//;

/**
 * Records every write request once the response has finished (status known, guards already ran,
 * so `req.user` is the real actor). Runs as middleware rather than an interceptor because guards
 * reject before interceptors run — and a refused request is exactly what the trail must show.
 */
@Injectable()
export class ActivityMiddleware implements NestMiddleware {
  constructor(private readonly activity: ActivityService) {}

  use(req: AppRequest, res: Response, next: NextFunction): void {
    const path = (req.originalUrl || req.url).split('?')[0] ?? '';
    if (!WRITE.has(req.method) || SKIP.test(path)) return next();
    const t0 = process.hrtime.bigint();
    res.on('finish', () => {
      const user = req.user;
      const route = req.route?.path ? String(req.route.path) : path;
      const body = WEBHOOK.test(path) ? null : AUTH.test(path) ? authBody(req.body) : req.body;
      const header = req.headers['x-platform'];
      this.activity.record({
        actorId: user?.id ?? null,
        actorRole: user ? (isGlobalAdmin(user) ? 'GLOBAL_ADMIN' : user.role) : null,
        method: req.method,
        route,
        path,
        status: res.statusCode,
        durationMs: Number(process.hrtime.bigint() - t0) / 1e6,
        platform: typeof header === 'string' ? header.toLowerCase() : 'web',
        ip: clientIp(req),
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        body,
      });
    });
    next();
  }
}

function authBody(b: unknown): Record<string, unknown> | null {
  if (!b || typeof b !== 'object') return null;
  const o = b as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (o.phone !== undefined) out.phone = o.phone;
  if (o.purpose !== undefined) out.purpose = o.purpose;
  return Object.keys(out).length ? out : null;
}
