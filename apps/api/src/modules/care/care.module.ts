/// <reference types="multer" />
import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Put, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { CARE_TYPES } from '@fb/shared-types';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { AppError, notFound } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { RawResponse } from '../../common/interceptors/transform.interceptor';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { EscalationsModule } from '../escalations/escalations.module';
import { PaymentsModule } from '../payments/payments.module';
import { PrescriptionsService } from '../prescriptions/prescriptions.service';
import { RidesModule } from '../rides/rides.module';
import { TrackingModule } from '../tracking/tracking.module';
import { CareBookingsService } from './care-bookings.service';
import { CareCentresModule } from './care-centres.module';
import { CareService } from './care.service';

const careNo = (v: string): string => {
  if (!/^CB-\d{8}-\d{4,6}$/.test(v)) throw notFound();
  return v;
};
const id = z.number().int().positive();
const date = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const page = z.coerce.number().int().min(1).max(10_000).default(1);
const fee = z.number().int().min(0).max(5000);
const ambulance = z.number().int().min(0).max(20_000).default(0);
const group = z.enum(['LAB', 'HOSPITAL']).default('LAB');
const type = z.enum(CARE_TYPES);
const FILE = { limits: { fileSize: 5 * 1024 * 1024, files: 1 } };

const Centres = z.object({ kind: group, dept: z.string().trim().regex(/^[a-z0-9-]{2,60}$/).optional(), q: z.string().trim().max(60).optional() });
const Find = z.object({ kind: group, q: z.string().trim().max(60).optional(), type: type.optional(), centre: z.coerce.number().int().positive().optional(), page });
const Day = z.object({ date });
const Book = z
  .object({
    centreId: id,
    serviceIds: z.array(id).min(1).max(20),
    how: z.enum(['HOME', 'VISIT', 'RIDE', 'AMBULANCE']),
    /** beds, ICU, ventilator: how many days */
    days: z.number().int().min(1).max(30).default(1),
    date,
    time,
    /** hospital: send the vehicle at once; date and time are then not used */
    now: z.boolean().default(false),
    patient: z.object({ name: z.string().trim().min(2).max(100), age: z.number().int().min(0).max(120), sex: z.enum(['M', 'F', 'O']) }).strict(),
    addressId: id.optional(),
    rxId: id.optional(),
    wantPaper: z.boolean().default(false),
    note: z.string().trim().max(300).optional(),
    /** ultrasound: he will not ask the sex of the child (PC-PNDT Act) */
    noSexTest: z.literal(true).optional(),
  })
  .strict();
const Pay = z.object({ method: z.enum(['WALLET', 'ONLINE']) }).strict();
const Client = z.object({ client: z.enum(['web', 'app']).default('web') });
const Reason = z.object({ reason: z.string().trim().min(3).max(255) }).strict();
const Code = z.object({ code: z.string().regex(/^\d{4}$/) }).strict();
const Service = z
  .object({ type, name: z.string().trim().min(2).max(120), detail: z.string().trim().max(300).optional(), prep: z.string().trim().max(200).optional(), price: z.number().min(1).max(100_000).multipleOf(0.01), reportHours: z.number().int().min(0).max(720), rxRequired: z.boolean(), atHome: z.boolean(), doctor: z.string().trim().max(100).optional(), freeNow: z.number().int().min(0).max(5000).nullable().optional() })
  .strict();
const Change = z.object({ do: z.enum(['ON', 'OFF', 'REMOVE']) }).strict();
const Centre = z
  .object({
    isOpen: z.boolean(), openFrom: time, openTo: time, offDays: z.array(z.number().int().min(0).max(6)).max(6), slotMin: z.union([z.literal(15), z.literal(30), z.literal(60)]), slotCap: z.number().int().min(1).max(50),
    homeOn: z.boolean(), homeFee: fee, rideOn: z.boolean(), rideFee: fee, paperOn: z.boolean(), paperFee: fee,
    ambulanceOn: z.boolean().default(false), ambulanceFee: ambulance, emergency: z.boolean().default(false), about: z.string().trim().max(400).optional(), deptIds: z.array(id).max(30).optional(),
  })
  .strict();
const AdminCentre = z
  .object({ regNo: z.string().trim().toUpperCase().min(4).max(60), regTill: date, doctor: z.string().trim().min(3).max(100), doctorReg: z.string().trim().toUpperCase().min(3).max(40), types: z.array(type).min(1).max(12), blockedReason: z.string().trim().min(3).max(255).nullable(), homeFee: fee, rideFee: fee, paperFee: fee, ambulanceFee: ambulance })
  .strict();
const Stop = z.object({ reason: z.string().trim().min(3).max(255).nullable() }).strict();
const AdminFind = z.object({ q: z.string().trim().max(60).optional(), page });
const AdminList = z.object({ status: z.enum(['UNPAID', 'BOOKED', 'ACCEPTED', 'COMING', 'DONE', 'REPORTED', 'CANCELLED', 'LATE']).optional(), page });

@Controller('care')
export class CareController {
  constructor(private readonly care: CareService) {}
  @Public()
  @Get('centres')
  centres(@Query(new ZodPipe(Centres)) q: z.infer<typeof Centres>): Promise<unknown> {
    return this.care.centres({ group: q.kind, dept: q.dept, q: q.q });
  }
  @Public()
  @Get('depts')
  depts(): Promise<unknown> {
    return this.care.depts();
  }
  @Public()
  @Get('centres/:id')
  @RateLimit({ bucket: 'med_search', by: 'ip', limit: 120, windowSec: 60 })
  centre(@Param('id', ParseIntPipe) centreId: number): Promise<unknown> {
    return this.care.centre(centreId);
  }
  @Public()
  @Get('services')
  @RateLimit({ bucket: 'med_search', by: 'ip', limit: 120, windowSec: 60 })
  services(@Query(new ZodPipe(Find)) q: z.infer<typeof Find>): Promise<unknown> {
    return this.care.services({ group: q.kind, q: q.q, type: q.type, centreId: q.centre, page: q.page });
  }
  @Public()
  @Get('centres/:id/slots')
  @RateLimit({ bucket: 'med_search', by: 'ip', limit: 120, windowSec: 60 })
  slots(@Param('id', ParseIntPipe) centreId: number, @Query(new ZodPipe(Day)) q: z.infer<typeof Day>): Promise<unknown> {
    return this.care.slots(centreId, q.date);
  }
}

/** The customer (partners book like anyone else). A stranger's booking is a 404. */
@Controller('care')
export class CareBookingsController {
  constructor(
    private readonly care: CareService,
    private readonly bookings: CareBookingsService,
    private readonly rx: PrescriptionsService,
  ) {}
  @Post('rx')
  @RateLimit({ bucket: 'upload', by: 'user', limit: 10, windowSec: 86400 })
  @UseInterceptors(FileInterceptor('file', FILE))
  async upload(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File | undefined): Promise<{ rxId: number }> {
    await this.care.gateAny();
    if (!file) throw new AppError('VALIDATION_FAILED', {}, { field: 'file' });
    return { rxId: (await this.rx.upload(u, file.buffer, { forStores: true })).id };
  }
  @Get('bookings')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.mine(u);
  }
  @Post('bookings')
  @RateLimit({ bucket: 'care_book', by: 'user', limit: 20, windowSec: 3600 })
  book(@Body(new ZodPipe(Book)) b: z.infer<typeof Book>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.book(u, b);
  }
  @Get('bookings/:no')
  one(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.one(u, careNo(no));
  }
  @Post('bookings/:no/pay')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_pay', by: 'user', limit: 30, windowSec: 600 })
  pay(@Param('no') no: string, @Body(new ZodPipe(Pay)) b: z.infer<typeof Pay>, @Query(new ZodPipe(Client)) q: z.infer<typeof Client>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.pay(u, careNo(no), b.method, q.client);
  }
  @Post('bookings/:no/check')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_pay', by: 'user', limit: 30, windowSec: 600 })
  check(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.check(u, careNo(no));
  }
  /** The customer, or the centre. */
  @Post('bookings/:no/cancel')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_act', by: 'user', limit: 120, windowSec: 600 })
  cancel(@Param('no') no: string, @Body(new ZodPipe(Reason)) b: z.infer<typeof Reason>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.bookings.cancel(u, careNo(no), b.reason, clientIp(req));
  }
}

/** Always an attachment, never inline; never cached; never sniffed as HTML. */
@Controller('files')
export class CareFilesController {
  constructor(private readonly bookings: CareBookingsService) {}
  @Get('care-report/:token')
  async file(@Param('token') token: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response): Promise<RawResponse> {
    const f = await this.bookings.serve(token, u, clientIp(req));
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new RawResponse(f.buf);
  }
}

/** The centre's own panel. A shop that is not a test centre gets 404 everywhere here. */
@Controller('seller/care')
@Roles('SELLER')
export class CareDeskController {
  constructor(
    private readonly care: CareService,
    private readonly bookings: CareBookingsService,
  ) {}
  @Get('centre')
  centre(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.care.mine(u);
  }
  @Put('centre')
  @RateLimit({ bucket: 'care_desk', by: 'user', limit: 200, windowSec: 3600 })
  save(@Body(new ZodPipe(Centre)) b: z.infer<typeof Centre>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.care.saveCentre(u, b);
  }
  @Post('services')
  @RateLimit({ bucket: 'care_desk', by: 'user', limit: 200, windowSec: 3600 })
  add(@Body(new ZodPipe(Service)) b: z.infer<typeof Service>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.care.saveService(u, null, b, clientIp(req));
  }
  @Put('services/:id')
  @RateLimit({ bucket: 'care_desk', by: 'user', limit: 200, windowSec: 3600 })
  edit(@Param('id', ParseIntPipe) sid: number, @Body(new ZodPipe(Service)) b: z.infer<typeof Service>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.care.saveService(u, sid, b, clientIp(req));
  }
  @Post('services/:id/change')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_desk', by: 'user', limit: 200, windowSec: 3600 })
  change(@Param('id', ParseIntPipe) sid: number, @Body(new ZodPipe(Change)) b: z.infer<typeof Change>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.care.changeService(u, sid, b.do);
  }
  @Get('bookings')
  list(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.forCentre(u);
  }
  @Post('bookings/:no/accept')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_act', by: 'user', limit: 120, windowSec: 600 })
  accept(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.accept(u, careNo(no));
  }
  @Post('bookings/:no/go')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_act', by: 'user', limit: 120, windowSec: 600 })
  go(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.go(u, careNo(no));
  }
  @Post('bookings/:no/done')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_code', by: 'user', limit: 20, windowSec: 600 })
  done(@Param('no') no: string, @Body(new ZodPipe(Code)) b: z.infer<typeof Code>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.doneWith(u, careNo(no), b.code);
  }
  @Post('bookings/:no/report')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_report', by: 'user', limit: 200, windowSec: 3600 })
  @UseInterceptors(FileInterceptor('file', FILE))
  report(@Param('no') no: string, @UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!file) throw new AppError('VALIDATION_FAILED', {}, { field: 'file' });
    return this.bookings.addReport(u, careNo(no), file.buffer);
  }
  @Post('bookings/:no/reported')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_act', by: 'user', limit: 120, windowSec: 600 })
  reported(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.reported(u, careNo(no));
  }
  @Post('bookings/:no/paper')
  @HttpCode(200)
  @RateLimit({ bucket: 'care_act', by: 'user', limit: 120, windowSec: 600 })
  paper(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.paperGiven(u, careNo(no));
  }
}

@Controller('admin/care')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('care.manage')
export class AdminCareController {
  constructor(
    private readonly care: CareService,
    private readonly bookings: CareBookingsService,
  ) {}
  @Get('centres')
  centres(): Promise<unknown> {
    return this.care.adminCentres();
  }
  @Put('centres/:id')
  async save(@Param('id', ParseIntPipe) centreId: number, @Body(new ZodPipe(AdminCentre)) b: z.infer<typeof AdminCentre>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.care.adminSaveCentre(centreId, b, u, clientIp(req));
    return { ok: true };
  }
  @Get('services')
  services(@Query(new ZodPipe(AdminFind)) q: z.infer<typeof AdminFind>): Promise<unknown> {
    return this.care.adminServices(q);
  }
  @Post('services/:id/stop')
  @HttpCode(200)
  async stop(@Param('id', ParseIntPipe) sid: number, @Body(new ZodPipe(Stop)) b: z.infer<typeof Stop>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.care.stopService(sid, b.reason, u, clientIp(req));
    return { ok: true };
  }
  @Get('bookings')
  list(@Query(new ZodPipe(AdminList)) q: z.infer<typeof AdminList>): Promise<unknown> {
    return this.bookings.adminList(q.status, q.page);
  }
  @Get('bookings/:no')
  one(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.bookings.adminOne(u, careNo(no));
  }
  @Post('bookings/:no/cancel')
  @HttpCode(200)
  async cancel(@Param('no') no: string, @Body(new ZodPipe(Reason)) b: z.infer<typeof Reason>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.bookings.adminCancel(careNo(no), b.reason, u, clientIp(req));
    return { ok: true };
  }
  /** The hospital did not send its vehicle: the admin has arranged one. */
  @Post('bookings/:no/send')
  @HttpCode(200)
  async send(@Param('no') no: string, @Body(new ZodPipe(Reason)) b: z.infer<typeof Reason>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.bookings.adminSend(careNo(no), b.reason, u, clientIp(req));
    return { ok: true };
  }
  @Post('bookings/:no/finish')
  @HttpCode(200)
  async finish(@Param('no') no: string, @Body(new ZodPipe(Reason)) b: z.infer<typeof Reason>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.bookings.adminFinish(careNo(no), b.reason, u, clientIp(req));
    return { ok: true };
  }
}

@Module({ imports: [CareCentresModule, EscalationsModule, PaymentsModule, RidesModule, TrackingModule], controllers: [CareController, CareBookingsController, CareFilesController, CareDeskController, AdminCareController], providers: [CareBookingsService] })
export class CareModule {}
