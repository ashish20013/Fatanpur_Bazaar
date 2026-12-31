import { ChatModule } from '../chat/chat.module';
import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { DEAL_STATUSES, RIDE_VEHICLE_KINDS } from '@fb/shared-types';
import { FeedbackModule } from '../feedback/feedback.module';
import { notFound } from '../../common/errors';
import { CurrentUser, Public, RateLimit, RequireAnyPermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { PaymentsModule } from '../payments/payments.module';
import { RidesModule } from '../rides/rides.module';
import { TrackingModule } from '../tracking/tracking.module';
import { WorkModule } from '../work/work.module';
import { DealsService } from './deals.service';

const no = (s: string): string => {
  if (!/^DL-\d{8}-\d{4,6}$/.test(s)) throw notFound();
  return s;
};
const Point = z.object({ lat: z.number().finite(), lng: z.number().finite(), label: z.string().trim().min(2).max(200) }).strict();
const Offer = z
  .object({
    price: z.number().int().min(10).max(1_000_000),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    pickup: Point.extend({ villageId: z.number().int().positive().nullable().optional() }).strict(),
    drop: Point.optional(),
    note: z.string().trim().max(300).optional(),
  })
  .strict();
const OpenDeal = z.union([z.object({ vehicleId: z.number().int().positive() }).strict(), z.object({ adId: z.number().int().positive() }).strict()]);
/** a listed job: no price here — it is the worker's own, read on the server */
const Book = Offer.omit({ price: true, drop: true }).extend({ adId: z.number().int().positive(), qty: z.number().int().min(1).max(30).default(1) }).strict();
const Extra = z.object({ amount: z.number().int().min(10).max(1_000_000), reason: z.string().trim().min(3).max(200) }).strict();
const Accept = z.object({ version: z.number().int().positive() }).strict();
const Pay = z.object({ payMethod: z.enum(['WALLET', 'ONLINE']) }).strict();
const Client = z.object({ client: z.enum(['web', 'app']).default('web') });
const Otp = z.object({ otp: z.string().regex(/^\d{4}$/).optional() }).strict();
const Cancel = z.object({ reason: z.string().trim().max(255).optional() }).strict();
const Reason = z.object({ reason: z.string().trim().min(3).max(255) }).strict();
const Kind = z.object({ kind: z.enum(RIDE_VEHICLE_KINDS).optional() });
const List = z.object({ status: z.enum(DEAL_STATUSES).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1) });

/** Public: vehicles that can be booked for a later time (no number, no phone, first name only). */
@Controller('ride-later')
export class RideLaterController {
  constructor(private readonly svc: DealsService) {}
  @Public()
  @Get('vehicles')
  vehicles(@Query(new ZodPipe(Kind)) q: z.infer<typeof Kind>): Promise<unknown> {
    return this.svc.cards(q.kind);
  }
}

/** The two people of a deal (a stranger always gets 404; which side one is comes from the row, never the client). */
@Controller('deals')
export class DealsController {
  constructor(private readonly svc: DealsService) {}

  @Post()
  @HttpCode(201)
  @RateLimit({ bucket: 'deal_open', by: 'user', limit: 20, windowSec: 3600 })
  open(@Body(new ZodPipe(OpenDeal)) b: z.infer<typeof OpenDeal>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return 'adId' in b ? this.svc.openWork(u, b.adId) : this.svc.open(u, b.vehicleId);
  }
  @Post('book')
  @HttpCode(201)
  @RateLimit({ bucket: 'deal_open', by: 'user', limit: 20, windowSec: 3600 })
  book(@Body(new ZodPipe(Book)) b: z.infer<typeof Book>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.bookWork(u, b);
  }
  @Get('mine')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.mine(u);
  }
  @Get(':no')
  one(@Param('no') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.one(u, no(n));
  }
  @Post(':no/offer')
  @HttpCode(200)
  @RateLimit({ bucket: 'deal_offer', by: 'user', limit: 40, windowSec: 3600 })
  offer(@Param('no') n: string, @Body(new ZodPipe(Offer)) b: z.infer<typeof Offer>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.offer(u, no(n), b);
  }
  @Post(':no/accept')
  @HttpCode(200)
  accept(@Param('no') n: string, @Body(new ZodPipe(Accept)) b: { version: number }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.accept(u, no(n), b.version);
  }
  @Post(':no/pay')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_pay', by: 'user', limit: 20, windowSec: 600 })
  pay(@Param('no') n: string, @Body(new ZodPipe(Pay)) b: z.infer<typeof Pay>, @Query(new ZodPipe(Client)) q: z.infer<typeof Client>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.pay(u, no(n), b.payMethod, q.client);
  }
  @Post(':no/check')
  @HttpCode(200)
  check(@Param('no') n: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.check(u, no(n));
  }
  @Post(':no/start')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_otp', by: 'user', limit: 10, windowSec: 600 })
  start(@Param('no') n: string, @Body(new ZodPipe(Otp)) b: { otp?: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.start(u, no(n), b.otp, clientIp(req));
  }
  @Post(':no/finish')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_otp', by: 'user', limit: 10, windowSec: 600 })
  finish(@Param('no') n: string, @Body(new ZodPipe(Otp)) b: { otp?: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.finish(u, no(n), b.otp, clientIp(req));
  }
  @Post(':no/extra')
  @HttpCode(200)
  @RateLimit({ bucket: 'deal_offer', by: 'user', limit: 40, windowSec: 3600 })
  extra(@Param('no') n: string, @Body(new ZodPipe(Extra)) b: z.infer<typeof Extra>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.askExtra(u, no(n), b.amount, b.reason);
  }
  @Post(':no/extra/:id/pay')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_pay', by: 'user', limit: 20, windowSec: 600 })
  payExtra(@Param('no') n: string, @Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Pay)) b: z.infer<typeof Pay>, @Query(new ZodPipe(Client)) q: z.infer<typeof Client>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.payExtra(u, no(n), id, b.payMethod, q.client);
  }
  @Post(':no/extra/:id/refuse')
  @HttpCode(200)
  refuseExtra(@Param('no') n: string, @Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.refuseExtra(u, no(n), id);
  }
  @Post(':no/cancel')
  @HttpCode(200)
  cancel(@Param('no') n: string, @Body(new ZodPipe(Cancel)) b: z.infer<typeof Cancel>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.cancel(u, no(n), b.reason, clientIp(req));
  }
}

@Controller('admin/deals')
@Roles('ADMIN', 'SUPERVISOR')
export class AdminDealsController {
  constructor(private readonly svc: DealsService) {}
  @Get()
  @RequireAnyPermission('rides.verify', 'delivery.assign')
  list(@Query(new ZodPipe(List)) q: z.infer<typeof List>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.adminList(u, q.status, q.page);
  }
  @Post(':no/finish')
  @HttpCode(200)
  @RequireAnyPermission('rides.verify', 'delivery.assign')
  async finish(@Param('no') n: string, @Body(new ZodPipe(Reason)) b: { reason: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.svc.adminFinish(no(n), b.reason, u, clientIp(req));
    return { ok: true };
  }
  @Post(':no/cancel')
  @HttpCode(200)
  @RequireAnyPermission('rides.verify', 'delivery.assign')
  async cancel(@Param('no') n: string, @Body(new ZodPipe(Reason)) b: { reason: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.svc.adminCancel(no(n), b.reason, u, clientIp(req));
    return { ok: true };
  }
}

@Module({
  imports: [PaymentsModule, TrackingModule, RidesModule, WorkModule, FeedbackModule, ChatModule],
  controllers: [RideLaterController, DealsController, AdminDealsController],
  providers: [DealsService],
  exports: [DealsService],
})
export class DealsModule {}
