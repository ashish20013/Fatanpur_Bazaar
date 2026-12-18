import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { SupportService } from './support.service';

const Msg = z.object({ body: z.string().min(1).max(2000) });
const Upd = z.object({ status: z.enum(['OPEN', 'CLOSED']).optional(), assignedTo: z.number().int().positive().nullable().optional() });
const before = (v?: string): number | null => (v && /^\d{1,18}$/.test(v) ? Number(v) : null);

/** v2 P6a — customer care chat. Every logged-in person has their own thread; staff need `support.manage`. */
@Controller()
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get('support/thread')
  mine(@CurrentUser() u: AuthUser, @Query('before') b?: string): Promise<unknown> {
    return this.support.myThread(u, before(b));
  }

  @Get('support/unread')
  unread(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.support.unreadFor(u.id);
  }

  @Post('support/messages')
  @RateLimit({ bucket: 'support_msg', by: 'user', limit: 30, windowSec: 600 })
  send(@CurrentUser() u: AuthUser, @Body(new ZodPipe(Msg)) b: { body: string }): Promise<unknown> {
    return this.support.userSend(u, b.body);
  }

  // ── customer care ──
  @Get('admin/support/threads')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  async list(@Query() q: Record<string, string>, @CurrentUser() u: AuthUser): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const status = q.status === 'OPEN' || q.status === 'CLOSED' ? q.status : undefined;
    const r = await this.support.list({ status, mine: q.mine === '1', search: q.q?.trim().slice(0, 40) || undefined, page, perPage }, u);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Get('admin/support/threads/:id')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  thread(@Param('id', ParseIntPipe) id: number, @Query('before') b?: string): Promise<unknown> {
    return this.support.staffThread(id, before(b));
  }

  @Post('admin/support/threads/:id/messages')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  @RateLimit({ bucket: 'support_staff_msg', by: 'user', limit: 120, windowSec: 600 })
  reply(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Msg)) b: { body: string }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.support.staffSend(u, { threadId: id }, b.body);
  }

  /** Customer care starts a conversation with anyone (customer, seller, rider…). */
  @Post('admin/support/users/:userId/messages')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  @RateLimit({ bucket: 'support_staff_msg', by: 'user', limit: 120, windowSec: 600 })
  start(@Param('userId', ParseIntPipe) userId: number, @Body(new ZodPipe(Msg)) b: { body: string }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.support.staffSend(u, { userId }, b.body);
  }

  @Patch('admin/support/threads/:id')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('support.manage')
  update(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Upd)) b: z.infer<typeof Upd>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.support.update(id, b, u, clientIp(req));
  }
}
