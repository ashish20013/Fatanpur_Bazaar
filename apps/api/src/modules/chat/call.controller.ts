import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { IceServer } from '@fb/shared-types';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { pageArgs, type AuthUser } from '../../common/types';
import { CallService, type Signal } from './call.service';

const Uuid = z.string().uuid();
const callId = (v: string): string => {
  if (!Uuid.safeParse(v).success) throw notFound();
  return v;
};
/** SDP is a few KB; an ICE candidate a few hundred bytes. Anything bigger is not a call. */
const Sig = z
  .object({ type: z.enum(['offer', 'answer', 'ice', 'restart']), data: z.record(z.string(), z.unknown()) })
  .refine((s) => JSON.stringify(s.data).length <= 16_000, { message: 'too large' });
/** The page or phone that speaks (random, new for every page load); an older client sends none. */
export const CallDevice = z.string().regex(/^[A-Za-z0-9-]{8,40}$/).optional();
const Who = z.object({ device: CallDevice }).nullish();
const Sigs = z.object({ items: z.array(Sig).min(1).max(20), device: CallDevice });
const End = z.object({ reason: z.enum(['HANGUP', 'REJECTED', 'FAILED']).default('HANGUP'), device: CallDevice });
const Connected = z.object({ device: CallDevice, via: z.enum(['DIRECT', 'RELAY']).nullable() });
const Decline = z.object({ key: z.string().min(20).max(400) }).strict();
const NowQuery = z.object({ device: CallDevice, after: z.coerce.number().int().min(0).default(0) });

/** v2 P6b — in-app voice call (rules in CallService / ChatService). */
@Controller()
export class CallController {
  constructor(private readonly calls: CallService) {}

  @Post('chats/:id/call')
  @HttpCode(200)
  @RateLimit({ bucket: 'call_start', by: 'user', limit: 10, windowSec: 600 })
  start(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Who)) b: z.infer<typeof Who>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.calls.start(id, u, b?.device ?? null);
  }

  @Public()
  @Post('calls/decline')
  @HttpCode(200)
  @RateLimit({ bucket: 'call_decline', by: 'ip', limit: 60, windowSec: 600 })
  async decline(@Body(new ZodPipe(Decline)) b: z.infer<typeof Decline>): Promise<{ ok: true }> {
    await this.calls.decline(b.key);
    return { ok: true };
  }

  @Post('admin/support/users/:userId/call')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  @RateLimit({ bucket: 'call_start', by: 'user', limit: 30, windowSec: 600 })
  staffCall(@Param('userId', ParseIntPipe) userId: number, @Body(new ZodPipe(Who)) b: z.infer<typeof Who>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.calls.staffCall(u, userId, b?.device ?? null);
  }

  @Post('calls/:callId/answer')
  @HttpCode(200)
  @RateLimit({ bucket: 'call_answer', by: 'user', limit: 30, windowSec: 600 })
  answer(@Param('callId') id: string, @Body(new ZodPipe(Who)) b: z.infer<typeof Who>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.calls.answer(callId(id), u, b?.device ?? null);
  }

  @Post('calls/:callId/signal')
  @HttpCode(200)
  @RateLimit({ bucket: 'call_signal', by: 'user', limit: 300, windowSec: 600 })
  async signal(@Param('callId') id: string, @Body(new ZodPipe(Sig)) b: Signal, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    await this.calls.signal(callId(id), u, [b]);
    return { ok: true };
  }

  /** Several at once, in order (P12b). */
  @Post('calls/:callId/signals')
  @HttpCode(200)
  @RateLimit({ bucket: 'call_signals', by: 'user', limit: 300, windowSec: 600 })
  async signals(@Param('callId') id: string, @Body(new ZodPipe(Sigs)) b: z.infer<typeof Sigs>, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    await this.calls.signal(callId(id), u, b.items as Signal[], b.device ?? null);
    return { ok: true };
  }

  @Get('calls/current')
  current(@Query(new ZodPipe(NowQuery)) q: z.infer<typeof NowQuery>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.calls.current(u, q.device ?? null, q.after);
  }

  @Post('calls/:callId/connected')
  @HttpCode(200)
  async connected(@Param('callId') id: string, @Body(new ZodPipe(Connected)) b: z.infer<typeof Connected>, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    await this.calls.connected(callId(id), u, b.via);
    return { ok: true };
  }

  /** The owner's "test the call relay" button: short-lived relay details for his own browser, never the secret. */
  @Get('admin/call-relay')
  @Roles('ADMIN')
  @RequirePermission('settings.manage')
  @RateLimit({ bucket: 'call_relay_test', by: 'user', limit: 20, windowSec: 600 })
  async relay(@CurrentUser() u: AuthUser): Promise<{ ice: IceServer[] }> {
    return { ice: (await this.calls.iceFor(u.id, 120)).filter((x) => x.credential) };
  }

  @Post('calls/:callId/end')
  @HttpCode(200)
  async end(@Param('callId') id: string, @Body(new ZodPipe(End)) b: z.infer<typeof End>, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    await this.calls.end(callId(id), u, b.reason, b.device ?? null);
    return { ok: true };
  }

  @Get('admin/support/calls')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  async log(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const r = await this.calls.log(page, perPage);
    return new PagedResult(r.rows, page, perPage, r.total);
  }
}
