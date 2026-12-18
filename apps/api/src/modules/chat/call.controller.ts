import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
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
  .object({ type: z.enum(['offer', 'answer', 'ice']), data: z.record(z.string(), z.unknown()) })
  .refine((s) => JSON.stringify(s.data).length <= 16_000, { message: 'too large' });
const End = z.object({ reason: z.enum(['HANGUP', 'REJECTED', 'FAILED']).default('HANGUP') });

/** v2 P6b — in-app voice call (rules in CallService / ChatService). */
@Controller()
export class CallController {
  constructor(private readonly calls: CallService) {}

  @Post('chats/:id/call')
  @HttpCode(200)
  @RateLimit({ bucket: 'call_start', by: 'user', limit: 10, windowSec: 600 })
  start(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.calls.start(id, u);
  }

  @Post('admin/support/users/:userId/call')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  @RateLimit({ bucket: 'call_start', by: 'user', limit: 30, windowSec: 600 })
  staffCall(@Param('userId', ParseIntPipe) userId: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.calls.staffCall(u, userId);
  }

  @Post('calls/:callId/answer')
  @HttpCode(200)
  @RateLimit({ bucket: 'call_answer', by: 'user', limit: 30, windowSec: 600 })
  answer(@Param('callId') id: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.calls.answer(callId(id), u);
  }

  @Post('calls/:callId/signal')
  @HttpCode(200)
  @RateLimit({ bucket: 'call_signal', by: 'user', limit: 300, windowSec: 600 })
  async signal(@Param('callId') id: string, @Body(new ZodPipe(Sig)) b: Signal, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    await this.calls.signal(callId(id), u, b);
    return { ok: true };
  }

  @Post('calls/:callId/end')
  @HttpCode(200)
  async end(@Param('callId') id: string, @Body(new ZodPipe(End)) b: { reason: 'HANGUP' | 'REJECTED' | 'FAILED' }, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    await this.calls.end(callId(id), u, b.reason);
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
