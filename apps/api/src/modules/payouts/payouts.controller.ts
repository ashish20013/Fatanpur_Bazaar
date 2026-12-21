import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import type { PayoutInput } from '@fb/shared-types';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { PayoutsService } from './payouts.service';

const PayoutBody = z
  .object({
    party: z.enum(['SELLER', 'RIDER', 'WORKER']),
    partyId: z.number().int().positive(),
    amount: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/),
    method: z.enum(['BANK', 'UPI', 'CASH']),
    reference: z.string().trim().max(80).optional(),
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    note: z.string().trim().max(255).optional(),
  })
  .strict()
  // A bank or UPI payment without its UTR cannot be traced later — cash needs none.
  .refine((b) => b.method === 'CASH' || (b.reference ?? '').length >= 4, { path: ['reference'] });

/** v2 P7b — partner payouts (A41, C146): dues, "भेज दिया", history. */
@Controller('admin/payouts')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('payouts.manage')
export class AdminPayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get('due')
  due(): Promise<unknown> {
    return this.payouts.dues();
  }

  @Get()
  history(@Query('party') party?: string, @Query('partyId') partyId?: string): Promise<unknown> {
    return this.payouts.history({ party: party === 'SELLER' || party === 'RIDER' || party === 'WORKER' ? party : undefined, partyId: partyId && /^\d{1,12}$/.test(partyId) ? Number(partyId) : undefined, limit: 100 });
  }

  @Get('bank/:sellerId')
  @RateLimit({ bucket: 'bank_view', by: 'user', limit: 60, windowSec: 3600 })
  bank(@Param('sellerId', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.payouts.bank(id, u, clientIp(req));
  }

  @Post()
  @HttpCode(201)
  @RateLimit({ bucket: 'payout_record', by: 'user', limit: 60, windowSec: 600 })
  pay(@Body(new ZodPipe(PayoutBody)) b: PayoutInput, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.payouts.pay(b, u, clientIp(req));
  }
}

/** The shop's own statement: sales after commission and payments received. */
@Controller('seller')
@Roles('SELLER')
export class SellerMoneyController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get('money')
  money(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.payouts.myMoney(u);
  }
}
