import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { WalletService } from './wallet.service';
import { WithdrawalsService } from './withdrawals.service';

const no = (v: string): string => {
  if (!/^WD-\d{8}-\d{4,}$/.test(v)) throw notFound();
  return v;
};
const holder = z.string().trim().min(2).max(100);
const RequestSchema = z
  .object({
    amount: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/),
    dest: z.discriminatedUnion('method', [
      z.object({ method: z.literal('BANK'), holder, account: z.string().trim().regex(/^\d{9,18}$/), ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/) }).strict(),
      z.object({ method: z.literal('UPI'), holder, upi: z.string().trim().max(100).regex(/^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.-]+$/) }).strict(),
    ]),
  })
  .strict();
const PaidSchema = z.object({ reference: z.string().trim().min(4).max(80) }).strict();
const RejectSchema = z.object({ reason: z.string().trim().min(3).max(255) }).strict();

@Controller('users/me/wallet')
export class WalletController {
  constructor(
    private readonly wallet: WalletService,
    private readonly withdrawals: WithdrawalsService,
  ) {}

  @Get()
  async mine(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>): Promise<{ balance: string; items: unknown[]; page: number; perPage: number; total: number }> {
    const { page, perPage } = pageArgs(q, 20, 50);
    const r = await this.wallet.history(u.id, page, perPage);
    return { balance: r.balance, items: r.items, page, perPage, total: r.total };
  }

  @Get('withdrawals')
  home(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.withdrawals.home(u);
  }

  @Post('withdrawals')
  @RateLimit({ bucket: 'withdrawal', by: 'user', limit: 10, windowSec: 3600 })
  request(@Body(new ZodPipe(RequestSchema)) b: z.infer<typeof RequestSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.withdrawals.request(u, b.amount, b.dest, clientIp(req));
  }

  @Post('withdrawals/:no/cancel')
  @HttpCode(200)
  cancel(@Param('no') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.withdrawals.cancel(u, no(n));
  }
}

/** C181 — the owner's list: who asked, how much, where to; "sent" with its reference, or refused with a reason. */
@Controller('admin/withdrawals')
@Roles('ADMIN')
@RequirePermission('payments.refund')
export class WithdrawalsAdminController {
  constructor(private readonly withdrawals: WithdrawalsService) {}

  @Get()
  list(@Query('done') done?: string): Promise<unknown> {
    return this.withdrawals.list(done !== '1');
  }

  @Get(':no/account')
  account(@Param('no') n: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.withdrawals.dest(no(n), u, clientIp(req));
  }

  @Post(':no/paid')
  @HttpCode(200)
  async paid(@Param('no') n: string, @Body(new ZodPipe(PaidSchema)) b: { reference: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.withdrawals.decide(no(n), { paid: true, reference: b.reference }, u, clientIp(req));
    return { ok: true };
  }

  @Post(':no/reject')
  @HttpCode(200)
  async reject(@Param('no') n: string, @Body(new ZodPipe(RejectSchema)) b: { reason: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.withdrawals.decide(no(n), { paid: false, reason: b.reason }, u, clientIp(req));
    return { ok: true };
  }
}
