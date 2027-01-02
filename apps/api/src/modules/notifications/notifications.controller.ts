import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { NOTIFY_TOPICS, type NotifyChoice } from '@fb/shared-types';
import { z } from 'zod';
import { CurrentUser, Public, RateLimit } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { NotificationService } from './notification.service';

const DeviceToken = z.object({ token: z.string().min(20).max(255), platform: z.enum(['ANDROID', 'IOS']), deviceId: z.string().max(64).optional() });
const Choice = z.object({ topic: z.enum(NOTIFY_TOPICS), on: z.boolean() }).strict();
const Test = z.object({ what: z.enum(['ORDER', 'CALL']) }).strict();
/** The server posts to this address, so only the browsers' own push services (Chrome, Edge, Firefox, Safari) are taken. */
const PUSH_HOST = /^(?:fcm\.googleapis\.com|[a-z0-9-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com)$/;
const pushAddress = (v: string): boolean => {
  const u = URL.canParse(v) ? new URL(v) : null;
  return u !== null && u.protocol === 'https:' && !u.port && PUSH_HOST.test(u.hostname);
};
const WebPushSub = z.object({ endpoint: z.string().max(600).refine(pushAddress, { message: 'not a push service' }), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) });

@Controller()
export class NotificationsController {
  constructor(private readonly notify: NotificationService) {}

  @Get('users/me/notifications')
  async list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 20, 50);
    const r = await this.notify.list(u.id, page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Get('users/me/notification-choices')
  async choices(@CurrentUser() u: AuthUser): Promise<NotifyChoice[]> {
    return this.notify.choices(u.id, u.role);
  }

  @Patch('users/me/notification-choices')
  @RateLimit({ bucket: 'notify_choice', by: 'user', limit: 60, windowSec: 3600 })
  async choose(@CurrentUser() u: AuthUser, @Body(new ZodPipe(Choice)) b: z.infer<typeof Choice>): Promise<NotifyChoice[]> {
    await this.notify.choose(u.id, b.topic, b.on);
    return this.notify.choices(u.id, u.role);
  }

  @Patch('notifications/:id/read')
  async read(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number): Promise<{ ok: true }> {
    await this.notify.markRead(u.id, id);
    return { ok: true };
  }

  @Patch('notifications/read-all')
  async readAll(@CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    await this.notify.markRead(u.id, 'all');
    return { ok: true };
  }

  @Post('notifications/device-token')
  async deviceToken(@CurrentUser() u: AuthUser, @Body(new ZodPipe(DeviceToken)) b: z.infer<typeof DeviceToken>): Promise<{ ok: true }> {
    await this.notify.registerDeviceToken(u.id, b.token, b.platform, b.deviceId);
    return { ok: true };
  }

  @Post('notifications/device-token/deactivate')
  async deactivate(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ token: z.string().max(255) }))) b: { token: string }): Promise<{ ok: true }> {
    await this.notify.deactivateDeviceToken(u.id, b.token);
    return { ok: true };
  }

  @Post('notifications/web-push')
  async webPush(@CurrentUser() u: AuthUser, @Body(new ZodPipe(WebPushSub)) b: z.infer<typeof WebPushSub>, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.notify.saveWebPush(u.id, b, req.headers['user-agent']);
    return { ok: true };
  }

  /** C258 — rings my own phones and browsers, after a few seconds so that I can lock the screen. */
  @Post('notifications/test')
  @HttpCode(200)
  @RateLimit({ bucket: 'push_test', by: 'user', limit: 15, windowSec: 3600 })
  async test(@CurrentUser() u: AuthUser, @Body(new ZodPipe(Test)) b: z.infer<typeof Test>): Promise<unknown> {
    const r = await this.notify.test(u.id, b.what, 8);
    // what Google answered helps only the one who looks after the keys
    return { ...r, error: r.error ? (u.isGlobalAdmin ? r.error : 'SERVER') : null };
  }

  @Public()
  @Get('notifications/vapid-public-key')
  async vapid(): Promise<{ key: string | null }> {
    // the public key in force (panel first, then .env) — the browser subscribes with it
    return { key: (await this.notify.pushConfig()).vapidPublic ?? null };
  }
}
