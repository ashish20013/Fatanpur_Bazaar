import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { ReferralsService } from './referrals.service';

const OpenSchema = z.object({ code: z.string().trim().toUpperCase().max(12), source: z.enum(['WEB', 'APP']).default('WEB') }).strict();
const NoteSchema = z.object({ note: z.string().trim().min(3).max(255) }).strict();

/** v2 P8b — invite link opened (public) and the customer's own invite page. */
@Controller('referrals')
export class ReferralsController {
  constructor(private readonly referrals: ReferralsService) {}

  @Post('open')
  @Public()
  @HttpCode(200)
  @RateLimit({ bucket: 'referral_open', by: 'ip', limit: 30, windowSec: 3600 })
  open(@Body(new ZodPipe(OpenSchema)) b: z.infer<typeof OpenSchema>, @Req() req: AppRequest): Promise<unknown> {
    return this.referrals.open(b.code, clientIp(req), String(req.headers['user-agent'] ?? ''), b.source);
  }

  @Get('me')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.referrals.mine(u);
  }
}

@Controller('admin/referrals')
@Roles('ADMIN')
@RequirePermission('customers.manage')
export class AdminReferralsController {
  constructor(private readonly referrals: ReferralsService) {}
  /** v2 P8b — funnel: link opens → sign-ups → first orders → delivered → rewarded (+ flagged) */
  @Get('funnel')
  funnel(@Query('days') days?: string): Promise<unknown> {
    return this.referrals.funnel(Math.min(365, Math.max(1, Number(days) || 30)));
  }
  @Get()
  list(@Query('status') status?: string, @Query('page') page?: string): Promise<unknown> {
    return this.referrals.list(status, Math.max(1, Math.min(200, Number(page) || 1)));
  }
  @Get('flagged')
  flagged(): Promise<unknown> {
    return this.referrals.flagged();
  }
  @Post(':id/approve')
  @HttpCode(200)
  async approve(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Body() _b: unknown): Promise<{ ok: true }> {
    await this.referrals.approve(id, u.id);
    return { ok: true };
  }
  @Post(':id/reject')
  @HttpCode(200)
  async reject(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(NoteSchema)) b: z.infer<typeof NoteSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.referrals.reject(id, u, b.note, clientIp(req));
    return { ok: true };
  }
}

@Module({ controllers: [ReferralsController, AdminReferralsController], providers: [ReferralsService] })
export class ReferralsModule {}
