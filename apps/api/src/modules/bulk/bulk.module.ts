import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Put, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { PaymentsModule } from '../payments/payments.module';
import { BulkService } from './bulk.service';

const NO = /^BK-\d{8}-\d{4,6}$/;
const bulkNo = (no: string): string => {
  if (!NO.test(no)) throw notFound();
  return no;
};
const ymd = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const money = z.string().regex(/^\d{1,7}(\.\d{1,2})?$/);
const qty = z.number().int().min(1).max(100_000);
const CreateSchema = z
  .object({
    occasion: z.enum(['WEDDING', 'PUJA', 'PARTY', 'OTHER']),
    needDate: ymd,
    people: z.number().int().min(1).max(100_000).optional(),
    addressId: z.number().int().positive(),
    note: z.string().trim().max(500).optional(),
    items: z.array(z.object({ productId: z.number().int().positive(), variantId: z.number().int().positive().nullable().optional(), quantity: qty }).strict()).max(60),
    others: z.array(z.object({ name: z.string().trim().min(2).max(160), quantity: qty }).strict()).max(60),
  })
  .strict();
const part = z.enum(['ADVANCE', 'BALANCE']);
const PaySchema = z.object({ method: z.enum(['WALLET', 'ONLINE']), version: z.number().int().positive(), part }).strict();
const QuoteSchema = z
  .object({
    lines: z.array(z.object({ name: z.string().trim().min(1).max(160), pack: z.string().trim().max(60).optional(), quantity: qty, price: money }).strict()).min(1).max(120),
    deliveryFee: money,
    discount: money,
    advance: money.optional(),
    deliveryDate: ymd,
    deliveryTime: z.string().trim().max(40).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const ByHandSchema = z.object({ version: z.number().int().positive(), part, reference: z.string().trim().min(3).max(80) }).strict();
const MoveSchema = z.object({ deliveryDate: ymd, deliveryTime: z.string().trim().max(40).optional(), reason: z.string().trim().min(3).max(255) }).strict();
const ReasonSchema = z.object({ reason: z.string().trim().min(3).max(255) }).strict();
const RefundSchema = z.object({ amount: money, reason: z.string().trim().min(3).max(255) }).strict();
const SentSchema = z.object({ reference: z.string().trim().min(3).max(80) }).strict();
const ClientQuery = z.object({ client: z.enum(['web', 'app']).default('web') });
const ListQuery = z.object({ status: z.enum(['NEW', 'CONTACTED', 'QUOTED', 'PAID', 'DONE', 'CANCELLED']).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1) });

/** v2 P11d — the customer's own big orders (someone else's: 404). */
@Controller('bulk-requests')
export class BulkController {
  constructor(private readonly bulk: BulkService) {}

  @Post()
  @RateLimit({ bucket: 'bulk_create', by: 'user', limit: 20, windowSec: 3600 })
  create(@Body(new ZodPipe(CreateSchema)) b: z.infer<typeof CreateSchema>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bulk.create(u, b);
  }

  @Get('mine')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bulk.mine(u);
  }

  @Get(':no')
  one(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bulk.one(u, bulkNo(no));
  }

  @Post(':no/pay')
  @HttpCode(200)
  @RateLimit({ bucket: 'bulk_pay', by: 'user', limit: 20, windowSec: 600 })
  pay(@Param('no') no: string, @Query(new ZodPipe(ClientQuery)) q: z.infer<typeof ClientQuery>, @Body(new ZodPipe(PaySchema)) b: z.infer<typeof PaySchema>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bulk.pay(u, bulkNo(no), b, q.client);
  }

  @Post(':no/check')
  @HttpCode(200)
  @RateLimit({ bucket: 'bulk_check', by: 'user', limit: 60, windowSec: 600 })
  check(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bulk.check(u, bulkNo(no));
  }

  @Post(':no/cancel')
  @HttpCode(200)
  cancel(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bulk.cancelByCustomer(u, bulkNo(no));
  }
}

/** v2 P11d — admin + supervisor (bulk.manage). Taking money down needs payments.verify, giving it back payments.refund. */
@Controller('admin/bulk-requests')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('bulk.manage')
export class AdminBulkController {
  constructor(private readonly bulk: BulkService) {}

  @Get()
  list(@Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>): Promise<unknown> {
    return this.bulk.adminList(q);
  }

  @Get(':no')
  one(@Param('no') no: string): Promise<unknown> {
    return this.bulk.adminOne(bulkNo(no));
  }

  @Post(':no/contacted')
  @HttpCode(200)
  contacted(@Param('no') no: string, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bulk.contacted(bulkNo(no), a, clientIp(req));
  }

  @Put(':no/quote')
  quote(@Param('no') no: string, @Body(new ZodPipe(QuoteSchema)) b: z.infer<typeof QuoteSchema>, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bulk.quote(bulkNo(no), b, a, clientIp(req));
  }

  @Post(':no/paid-by-hand')
  @HttpCode(200)
  @RequirePermission('bulk.manage', 'payments.verify')
  paid(@Param('no') no: string, @Body(new ZodPipe(ByHandSchema)) b: z.infer<typeof ByHandSchema>, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bulk.paidByHand(bulkNo(no), b, a, clientIp(req));
  }

  @Put(':no/delivery')
  move(@Param('no') no: string, @Body(new ZodPipe(MoveSchema)) b: z.infer<typeof MoveSchema>, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bulk.move(bulkNo(no), b, a, clientIp(req));
  }

  @Post(':no/done')
  @HttpCode(200)
  done(@Param('no') no: string, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bulk.done(bulkNo(no), a, clientIp(req));
  }

  @Post(':no/cancel')
  @HttpCode(200)
  cancel(@Param('no') no: string, @Body(new ZodPipe(ReasonSchema)) b: z.infer<typeof ReasonSchema>, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bulk.cancel(bulkNo(no), b.reason, a, clientIp(req));
  }

  @Post(':no/refund')
  @HttpCode(200)
  @RequirePermission('bulk.manage', 'payments.refund')
  refund(@Param('no') no: string, @Body(new ZodPipe(RefundSchema)) b: z.infer<typeof RefundSchema>, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bulk.refundPart(bulkNo(no), b, a, clientIp(req));
  }

  @Post(':no/refunds/:id/sent')
  @HttpCode(200)
  @RequirePermission('bulk.manage', 'payments.refund')
  sent(@Param('no') no: string, @Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(SentSchema)) b: z.infer<typeof SentSchema>, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bulk.refundSent(bulkNo(no), id, b.reference, a, clientIp(req));
  }

  @Post(':no/refunds/:id/retry')
  @HttpCode(200)
  @RequirePermission('bulk.manage', 'payments.refund')
  retry(@Param('no') no: string, @Param('id', ParseIntPipe) id: number, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bulk.refundRetry(bulkNo(no), id, a, clientIp(req));
  }
}

@Module({ imports: [PaymentsModule], controllers: [BulkController, AdminBulkController], providers: [BulkService], exports: [BulkService] })
export class BulkModule {}
