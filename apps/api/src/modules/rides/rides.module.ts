import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { TrackingModule } from '../tracking/tracking.module';
import { RidesService } from './rides.service';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { RIDE_DOC_KINDS, RIDE_VEHICLE_KINDS } from '@fb/shared-types';
import { AppError, notFound } from '../../common/errors';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { RawResponse } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { RideVehiclesService } from './ride-vehicles.service';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const VehicleSchema = z
  .object({
    kind: z.enum(RIDE_VEHICLE_KINDS),
    regNo: z.string().trim().min(6).max(16),
    model: z.string().trim().min(2).max(60),
    colour: z.string().trim().max(30).optional(),
    seats: z.number().int().min(1).max(10),
  })
  .strict();
const DocFields = z.object({ kind: z.enum(RIDE_DOC_KINDS), docNo: z.string().trim().max(40).optional(), expiresOn: ymd.optional().or(z.literal('').transform(() => undefined)) });
const VehicleReview = z.object({ status: z.enum(['APPROVED', 'REJECTED', 'ARCHIVED']), note: z.string().trim().max(255).optional() }).strict();
const DocReview = z.object({ status: z.enum(['ACCEPTED', 'REJECTED']), note: z.string().trim().max(255).optional() }).strict();
const ListQuery = z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED']).optional() });
const LegalSchema = z.object({ checkedOn: ymd, validUntil: ymd, summary: z.string().trim().min(10).max(600) }).strict();

/** v2 P10a — a rider's own ride vehicles and papers (flag `rides`, role DELIVERY_BOY; anything else 404). */
@Controller('rider/ride-vehicles')
@Roles('DELIVERY_BOY')
export class RiderVehiclesController {
  constructor(private readonly svc: RideVehiclesService) {}

  @Get()
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.mine(u);
  }

  @Post()
  @HttpCode(201)
  @RateLimit({ bucket: 'ride_vehicle_add', by: 'user', limit: 10, windowSec: 86400 })
  add(@Body(new ZodPipe(VehicleSchema)) b: z.infer<typeof VehicleSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.add(u, b, clientIp(req));
  }

  @Post(':id/docs')
  @HttpCode(201)
  @RateLimit({ bucket: 'ride_doc_upload', by: 'user', limit: 30, windowSec: 86400 })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  doc(@Param('id', ParseIntPipe) id: number, @UploadedFile() file: Express.Multer.File | undefined, @Body() raw: Record<string, string>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    if (!file) throw new AppError('VALIDATION_FAILED', {}, { field: 'file' });
    const b = new ZodPipe(DocFields).transform(raw) as z.infer<typeof DocFields>;
    return this.svc.addDoc(u, id, b, file.buffer, clientIp(req));
  }
}

/** Reviewers (rides.verify): every ride vehicle, its papers, approve / reject. Works with the flag off (getting ready). */
@Controller('admin/ride-vehicles')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('rides.verify')
export class AdminRideVehiclesController {
  constructor(private readonly svc: RideVehiclesService) {}

  @Get()
  list(@Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.adminList(u, q.status);
  }

  @Post(':id/review')
  @HttpCode(200)
  async review(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(VehicleReview)) b: z.infer<typeof VehicleReview>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.svc.reviewVehicle(id, b.status, b.note, u, clientIp(req));
    return { ok: true };
  }

  @Post('riders/:id/work')
  @HttpCode(200)
  async work(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(z.object({ rideOnly: z.boolean() }).strict())) b: { rideOnly: boolean }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.svc.setRideOnly(id, b.rideOnly, u, clientIp(req));
    return { ok: true };
  }

  @Post('docs/:id/review')
  @HttpCode(200)
  async reviewDoc(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(DocReview)) b: z.infer<typeof DocReview>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.svc.reviewDoc(id, b.status, b.note, u, clientIp(req));
    return { ok: true };
  }
}

/** The owner's legal-check record (C59, C162): anyone with rides.verify reads it, only the global admin adds one. */
@Controller('admin/ride-legal-checks')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('rides.verify')
export class AdminRideLegalController {
  constructor(private readonly svc: RideVehiclesService) {}

  @Get()
  list(): Promise<unknown> {
    return this.svc.legalChecks();
  }

  @Post()
  @HttpCode(201)
  add(@Body(new ZodPipe(LegalSchema)) b: z.infer<typeof LegalSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.addLegalCheck(b, u, clientIp(req));
  }
}

/** The paper itself: always an attachment, never cached, never sniffed. Auth + link + DB re-check in the service. */
@Controller('files/ride-doc')
export class RideDocFileController {
  constructor(private readonly svc: RideVehiclesService) {}

  @Get(':token')
  async file(@Param('token') token: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response): Promise<RawResponse> {
    const f = await this.svc.serve(token, u, clientIp(req));
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new RawResponse(f.buf);
  }
}

// ── v2 P10b: booking ──
const rideNo = (s: string): string => {
  if (!/^RD-\d{8}-\d{4,6}$/.test(s)) throw notFound();
  return s;
};
const Point = z.object({ lat: z.number().finite(), lng: z.number().finite(), label: z.string().trim().min(2).max(200) }).strict();
const QuoteSchema = z.object({ kind: z.enum(RIDE_VEHICLE_KINDS), pickup: Point.extend({ villageId: z.number().int().positive().nullable().optional() }).strict(), drop: Point, routeToken: z.string().max(600).optional() }).strict();
const BookSchema = QuoteSchema.extend({
  pickupFixId: z.number().int().positive().nullable().optional(),
  payMethod: z.enum(['WALLET', 'ONLINE']),
  quotedFare: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/),
  note: z.string().trim().max(200).optional(),
  /** the day and hour he wants it; nothing = now */
  startsAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)).nullable().optional(),
}).strict();
const ClientQuery = z.object({ client: z.enum(['web', 'app']).default('web') });
const CancelSchema = z.object({ reason: z.string().trim().max(255).optional() }).strict();
const ReasonSchema = z.object({ reason: z.string().trim().min(3).max(255) }).strict();
const OtpSchema = z.object({ otp: z.string().regex(/^\d{4}$/) }).strict();
const LocSchema = z.object({ lat: z.number().finite(), lng: z.number().finite(), accuracy: z.number().finite().min(0).max(100_000).optional(), ts: z.number().int().positive() }).strict();
const SosSchema = z.object({ note: z.string().trim().max(255).optional(), lat: z.number().finite().optional(), lng: z.number().finite().optional() }).strict();
const HandleSchema = z.object({ note: z.string().trim().min(3).max(255) }).strict();
const SosQuery = z.object({ open: z.enum(['0', '1']).default('1') });
const AssignSchema = z.object({ riderId: z.number().int().positive() }).strict();
const RidesListQuery = z.object({ status: z.enum(['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED', 'ARRIVED', 'STARTED', 'COMPLETED', 'CANCELLED', 'EXPIRED']).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1) });

/** Public: which rides can be booked + a fare quote (no login; pickup must be in our area). */
@Controller('rides')
export class RidesPublicController {
  constructor(private readonly svc: RidesService) {}

  @Public()
  @Get('options')
  options(): Promise<unknown> {
    return this.svc.options();
  }

  @Public()
  @Post('quote')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_quote', by: 'ip', limit: 60, windowSec: 600 })
  quote(@Body(new ZodPipe(QuoteSchema)) b: z.infer<typeof QuoteSchema>): Promise<unknown> {
    return this.svc.quote(b);
  }
}

/** The customer's own rides (any logged-in person; ownership in the service → 404). */
@Controller('rides')
export class RidesCustomerController {
  constructor(private readonly svc: RidesService) {}

  @Post()
  @HttpCode(201)
  @RateLimit({ bucket: 'ride_book', by: 'user', limit: 10, windowSec: 600 })
  book(@Body(new ZodPipe(BookSchema)) b: z.infer<typeof BookSchema>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.book(u, b);
  }

  @Get('mine')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.mine(u);
  }

  @Get(':no')
  one(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.one(u, rideNo(no));
  }

  @Post(':no/pay')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_pay', by: 'user', limit: 20, windowSec: 600 })
  pay(@Param('no') no: string, @Query(new ZodPipe(ClientQuery)) q: z.infer<typeof ClientQuery>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.pay(u, rideNo(no), q.client);
  }

  @Post(':no/check')
  @HttpCode(200)
  check(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.check(u, rideNo(no));
  }

  /** v2 P10c — customer or rider of this ride: urgent alert to customer care with the last position. */
  @Post(':no/sos')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_sos', by: 'user', limit: 5, windowSec: 600 })
  sos(@Param('no') no: string, @Body(new ZodPipe(SosSchema)) b: z.infer<typeof SosSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.sos(u, rideNo(no), b, clientIp(req));
  }

  @Post(':no/cancel')
  @HttpCode(200)
  cancel(@Param('no') no: string, @Body(new ZodPipe(CancelSchema)) b: z.infer<typeof CancelSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.cancelByCustomer(u, rideNo(no), b.reason, clientIp(req));
  }
}

/** The rider's ride board: offers, the one he is on, history (DELIVERY_BOY + flag; else 404). */
@Controller('rider/rides')
@Roles('DELIVERY_BOY')
export class RiderRidesController {
  constructor(private readonly svc: RidesService) {}

  @Get()
  board(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.riderBoard(u);
  }

  @Post(':no/decline')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_decline', by: 'user', limit: 60, windowSec: 600 })
  decline(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    return this.svc.decline(u, rideNo(no));
  }

  @Post(':no/accept')
  @HttpCode(200)
  accept(@Param('no') no: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.accept(u, rideNo(no), clientIp(req));
  }

  @Post(':no/arrived')
  @HttpCode(200)
  arrived(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.arrived(u, rideNo(no));
  }

  @Post(':no/start')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_otp', by: 'user', limit: 10, windowSec: 600 })
  start(@Param('no') no: string, @Body(new ZodPipe(OtpSchema)) b: z.infer<typeof OtpSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.start(u, rideNo(no), b.otp, clientIp(req));
  }

  @Post(':no/complete')
  @HttpCode(200)
  complete(@Param('no') no: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.complete(u, rideNo(no), clientIp(req));
  }

  /** v2 P10c — the rider's position while the ride is on (filtered like deliveries, A19). */
  @Post(':no/location')
  @HttpCode(200)
  @RateLimit({ bucket: 'ride_loc', by: 'user', limit: 40, windowSec: 60 })
  location(@Param('no') no: string, @Body(new ZodPipe(LocSchema)) b: z.infer<typeof LocSchema>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.svc.riderLocation(u, rideNo(no), b);
  }

  @Post(':no/give-back')
  @HttpCode(200)
  giveBack(@Param('no') no: string, @Body(new ZodPipe(ReasonSchema)) b: z.infer<typeof ReasonSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.svc.giveBack(u, rideNo(no), b.reason, clientIp(req));
  }
}

/** Admin / supervisor (rides.verify): every ride, hand a waiting one to a rider, or cancel with a full refund. */
@Controller('admin/rides')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('rides.verify')
export class AdminRidesController {
  constructor(private readonly svc: RidesService) {}

  @Get()
  list(@Query(new ZodPipe(RidesListQuery)) q: z.infer<typeof RidesListQuery>): Promise<unknown> {
    return this.svc.adminList(q);
  }

  @Get(':no/riders')
  riders(@Param('no') no: string): Promise<unknown> {
    return this.svc.assignable(rideNo(no));
  }

  @Post(':no/assign')
  @HttpCode(200)
  async assign(@Param('no') no: string, @Body(new ZodPipe(AssignSchema)) b: z.infer<typeof AssignSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.svc.adminAssign(rideNo(no), b.riderId, u, clientIp(req));
    return { ok: true };
  }

  @Post(':no/cancel')
  @HttpCode(200)
  async cancel(@Param('no') no: string, @Body(new ZodPipe(ReasonSchema)) b: z.infer<typeof ReasonSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.svc.adminCancel(rideNo(no), b.reason, u, clientIp(req));
    return { ok: true };
  }
}

/** SOS list: customer care (support.manage) or rides.verify — whoever is on duty can act. */
@Controller('admin/ride-sos')
@Roles('ADMIN', 'SUPERVISOR')
export class AdminRideSosController {
  constructor(private readonly svc: RidesService) {}
  private allowed(u: AuthUser): void {
    if (!(u.isGlobalAdmin || u.permissions.has('rides.verify') || u.permissions.has('support.manage'))) throw new AppError('FORBIDDEN');
  }

  @Get()
  list(@Query(new ZodPipe(SosQuery)) q: z.infer<typeof SosQuery>, @CurrentUser() u: AuthUser): Promise<unknown> {
    this.allowed(u);
    return this.svc.sosList(q.open === '1');
  }

  @Post(':id/handle')
  @HttpCode(200)
  async handle(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(HandleSchema)) b: z.infer<typeof HandleSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    this.allowed(u);
    await this.svc.sosHandle(id, b.note, u, clientIp(req));
    return { ok: true };
  }
}

@Module({
  imports: [PaymentsModule, TrackingModule],
  controllers: [RiderVehiclesController, AdminRideVehiclesController, AdminRideLegalController, RideDocFileController, RidesPublicController, RidesCustomerController, RiderRidesController, AdminRidesController, AdminRideSosController],
  providers: [RideVehiclesService, RidesService],
  exports: [RideVehiclesService, RidesService],
})
export class RidesModule {}
