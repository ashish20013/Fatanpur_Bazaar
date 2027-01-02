/// <reference types="multer" />
import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Put, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { MED_FORMS, MED_RETURN_REASONS } from '@fb/shared-types';
import { FeedbackModule } from '../feedback/feedback.module';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { AppError, notFound } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { EscalationsModule } from '../escalations/escalations.module';
import { PaymentsModule } from '../payments/payments.module';
import { PrescriptionsService } from '../prescriptions/prescriptions.service';
import { RidesModule } from '../rides/rides.module';
import { TrackingModule } from '../tracking/tracking.module';
import { MedicalService } from './medical.service';
import { MedOrdersService } from './med-orders.service';
import { MedTripsService } from './med-trips.service';

const medNo = (v: string): string => {
  if (!/^MD-\d{8}-\d{4,6}$/.test(v)) throw notFound();
  return v;
};
const id = z.number().int().positive();
const month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const price = z.number().min(1).max(100_000).multipleOf(0.01);
const page = z.coerce.number().int().min(1).max(10_000).default(1);
const note = z.string().trim().max(300).optional();

const Find = z.object({ q: z.string().trim().max(60).optional(), store: z.coerce.number().int().positive().optional(), page });
const Place = z.object({ storeId: id, items: z.array(z.object({ itemId: id, quantity: z.number().int().min(1).max(50) }).strict()).min(1).max(30), addressId: id, rxId: id.optional(), note }).strict();
/** `consent` — he has been told that every verified store will see the photo until one takes it */
const Parchi = z.object({ rxId: id, addressId: id, note, consent: z.literal(true) }).strict();
const Pay = z.object({ method: z.enum(['WALLET', 'ONLINE']) }).strict();
const Client = z.object({ client: z.enum(['web', 'app']).default('web') });
const Reason = z.object({ reason: z.string().trim().min(3).max(255) }).strict();
const Return = z
  .object({ kind: z.enum(['RETURN', 'REPLACE']), reason: z.enum(MED_RETURN_REASONS), note, items: z.array(z.object({ id, quantity: z.number().int().min(1).max(50) }).strict()).min(1).max(30) })
  .strict();
const Item = z
  .object({
    name: z.string().trim().min(2).max(120),
    salt: z.string().trim().min(2).max(200),
    company: z.string().trim().min(2).max(100),
    form: z.enum(MED_FORMS),
    pack: z.string().trim().min(1).max(60),
    price,
    stockQty: z.number().int().min(0).max(100_000),
    rxRequired: z.boolean(),
    expiry: month,
    /** the store's word: genuine, in date, bought on a bill, not above the printed price */
    consent: z.literal(true),
  })
  .strict();
const Change = z.object({ do: z.enum(['ON', 'OFF', 'REMOVE']) }).strict();
const Store = z.object({ isOpen: z.boolean(), deliveryFee: z.number().int().min(0).max(500), deliveryMin: z.number().int().min(15).max(1440) }).strict();
const Bill = z
  .object({ lines: z.array(z.object({ itemId: id.optional(), name: z.string().trim().min(2).max(120), company: z.string().trim().max(100).optional(), pack: z.string().trim().min(1).max(60), quantity: z.number().int().min(1).max(200), price }).strict()).min(1).max(30) })
  .strict();
const PackLines = z.array(z.object({ id, batchNo: z.string().trim().toUpperCase().regex(/^[A-Z0-9/.\- ]{2,40}$/), expiry: month }).strict()).max(30);
const Out = z.object({ lines: PackLines.min(1), consent: z.literal(true) }).strict();
const Otp = z.object({ otp: z.string().regex(/^\d{4}$/) }).strict();
const Decide = z.object({ ok: z.boolean(), note: z.string().trim().min(3).max(255).optional() }).strict();
const AdminDecide = Decide.extend({ waive: z.boolean().optional() }).strict();
const AdminStore = z
  .object({ licenceNo: z.string().trim().toUpperCase().min(5).max(60), licenceTill: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/), pharmacist: z.string().trim().min(3).max(100), pharmacistReg: z.string().trim().toUpperCase().min(3).max(40), blockedReason: z.string().trim().min(3).max(255).nullable() })
  .strict();
const AdminItems = z.object({ status: z.enum(['LIVE', 'PENDING', 'REJECTED']).optional(), q: z.string().trim().max(60).optional(), page });
const ItemDecide = z.object({ ok: z.boolean(), reason: z.string().trim().min(3).max(255).nullable() }).strict();
const AdminOrders = z.object({ status: z.enum(['OPEN', 'TAKEN', 'UNPAID', 'PLACED', 'ACCEPTED', 'READY', 'OUT', 'DELIVERED', 'CANCELLED', 'RETURN']).optional(), page });

/** Public: verified stores and what they have. */
@Controller('med')
export class MedicalController {
  constructor(private readonly med: MedicalService) {}
  @Public()
  @Get('stores')
  stores(): Promise<unknown> {
    return this.med.stores();
  }
  @Public()
  @Get('items')
  @RateLimit({ bucket: 'med_search', by: 'ip', limit: 120, windowSec: 60 })
  items(@Query(new ZodPipe(Find)) q: z.infer<typeof Find>): Promise<unknown> {
    return this.med.items({ q: q.q, storeId: q.store, page: q.page });
  }
}

/** The customer (partners buy like anyone else). A stranger's order is a 404. */
@Controller('med')
export class MedOrdersController {
  constructor(
    private readonly med: MedicalService,
    private readonly orders: MedOrdersService,
    private readonly rx: PrescriptionsService,
  ) {}
  @Post('rx')
  @RateLimit({ bucket: 'upload', by: 'user', limit: 10, windowSec: 86400 })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  async upload(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File | undefined): Promise<{ rxId: number }> {
    await this.med.gate();
    if (!file) throw new AppError('VALIDATION_FAILED', {}, { field: 'file' });
    return { rxId: (await this.rx.upload(u, file.buffer, { forStores: true })).id };
  }
  @Get('orders')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.mine(u);
  }
  @Post('orders')
  @RateLimit({ bucket: 'med_order', by: 'user', limit: 20, windowSec: 3600 })
  place(@Body(new ZodPipe(Place)) b: z.infer<typeof Place>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.place(u, b);
  }
  @Post('parchi')
  @RateLimit({ bucket: 'med_order', by: 'user', limit: 20, windowSec: 3600 })
  parchi(@Body(new ZodPipe(Parchi)) b: z.infer<typeof Parchi>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.sendParchi(u, b);
  }
  @Get('orders/:no')
  one(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.one(u, medNo(no));
  }
  @Post('orders/:no/pay')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_pay', by: 'user', limit: 30, windowSec: 600 })
  pay(@Param('no') no: string, @Body(new ZodPipe(Pay)) b: z.infer<typeof Pay>, @Query(new ZodPipe(Client)) q: z.infer<typeof Client>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.pay(u, medNo(no), b.method, q.client);
  }
  @Post('orders/:no/check')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_pay', by: 'user', limit: 30, windowSec: 600 })
  check(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.check(u, medNo(no));
  }
  /** The customer, or the store that has it. */
  @Post('orders/:no/cancel')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  cancel(@Param('no') no: string, @Body(new ZodPipe(Reason)) b: z.infer<typeof Reason>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.orders.cancel(u, medNo(no), b.reason, clientIp(req));
  }
  @Post('orders/:no/return')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  return(@Param('no') no: string, @Body(new ZodPipe(Return)) b: z.infer<typeof Return>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.askReturn(u, medNo(no), b);
  }
}

/** The store's own panel. A shop that is not a medical store gets 404 everywhere here. */
@Controller('seller/med')
@Roles('SELLER')
export class MedStoreController {
  constructor(
    private readonly med: MedicalService,
    private readonly orders: MedOrdersService,
  ) {}
  @Get('store')
  store(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.med.mine(u);
  }
  @Put('store')
  @RateLimit({ bucket: 'med_store', by: 'user', limit: 200, windowSec: 3600 })
  save(@Body(new ZodPipe(Store)) b: z.infer<typeof Store>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.med.saveStore(u, b);
  }
  @Post('items')
  @RateLimit({ bucket: 'med_store', by: 'user', limit: 200, windowSec: 3600 })
  add(@Body(new ZodPipe(Item)) b: z.infer<typeof Item>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.med.saveItem(u, null, b, clientIp(req));
  }
  @Put('items/:id')
  @RateLimit({ bucket: 'med_store', by: 'user', limit: 200, windowSec: 3600 })
  edit(@Param('id', ParseIntPipe) itemId: number, @Body(new ZodPipe(Item)) b: z.infer<typeof Item>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.med.saveItem(u, itemId, b, clientIp(req));
  }
  @Post('items/:id/change')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_store', by: 'user', limit: 200, windowSec: 3600 })
  change(@Param('id', ParseIntPipe) itemId: number, @Body(new ZodPipe(Change)) b: z.infer<typeof Change>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.med.changeItem(u, itemId, b.do);
  }
  @Get('orders')
  list(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.forStore(u);
  }
  @Post('orders/:no/take')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  take(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.take(u, medNo(no));
  }
  @Post('orders/:no/pass')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  pass(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.pass(u, medNo(no));
  }
  @Post('orders/:no/bill')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  bill(@Param('no') no: string, @Body(new ZodPipe(Bill)) b: z.infer<typeof Bill>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.bill(u, medNo(no), b.lines);
  }
  @Post('orders/:no/accept')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  accept(@Param('no') no: string, @Body(new ZodPipe(z.object({ rxSeen: z.boolean().default(false) }).strict())) b: { rxSeen: boolean }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.accept(u, medNo(no), b.rxSeen);
  }
  @Post('orders/:no/out')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  out(@Param('no') no: string, @Body(new ZodPipe(Out)) b: z.infer<typeof Out>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.out(u, medNo(no), b.lines);
  }
  @Post('orders/:no/deliver')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_code', by: 'user', limit: 20, windowSec: 600 })
  deliver(@Param('no') no: string, @Body(new ZodPipe(Otp)) b: z.infer<typeof Otp>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.deliver(u, medNo(no), b.otp);
  }
  @Post('returns/:id/decide')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  async decide(@Param('id', ParseIntPipe) returnId: number, @Body(new ZodPipe(Decide)) b: z.infer<typeof Decide>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.orders.decideReturn(u, 'STORE', returnId, b, clientIp(req));
    return { ok: true };
  }
  @Post('returns/:id/done')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  async done(@Param('id', ParseIntPipe) returnId: number, @Body(new ZodPipe(z.object({ lines: PackLines.default([]) }).strict())) b: { lines: z.infer<typeof PackLines> }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.orders.finishReturn(u, 'STORE', returnId, b.lines, clientIp(req));
    return { ok: true };
  }
}

@Controller('admin/med')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('medstore.manage')
export class AdminMedicalController {
  constructor(
    private readonly med: MedicalService,
    private readonly orders: MedOrdersService,
    private readonly trips: MedTripsService,
  ) {}
  @Get('stores')
  stores(): Promise<unknown> {
    return this.med.adminStores();
  }
  @Put('stores/:id')
  async saveStore(@Param('id', ParseIntPipe) storeId: number, @Body(new ZodPipe(AdminStore)) b: z.infer<typeof AdminStore>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.med.adminSaveStore(storeId, b, u, clientIp(req));
    return { ok: true };
  }
  @Get('items')
  items(@Query(new ZodPipe(AdminItems)) q: z.infer<typeof AdminItems>): Promise<unknown> {
    return this.med.adminItems(q);
  }
  @Post('items/:id/decide')
  @HttpCode(200)
  async decideItem(@Param('id', ParseIntPipe) itemId: number, @Body(new ZodPipe(ItemDecide)) b: z.infer<typeof ItemDecide>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.med.decideItem(itemId, b.ok, b.reason, u, clientIp(req));
    return { ok: true };
  }
  @Get('orders')
  list(@Query(new ZodPipe(AdminOrders)) q: z.infer<typeof AdminOrders>): Promise<unknown> {
    return this.orders.adminList(q.status, q.page);
  }
  @Get('orders/:no')
  one(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.orders.adminOne(u, medNo(no));
  }
  @Post('orders/:no/cancel')
  @HttpCode(200)
  async cancel(@Param('no') no: string, @Body(new ZodPipe(Reason)) b: z.infer<typeof Reason>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.orders.adminCancel(medNo(no), b.reason, u, clientIp(req));
    return { ok: true };
  }
  /** C245 — riders he can give a parcel to, on duty first. */
  @Get('riders')
  riders(): Promise<unknown> {
    return this.trips.riders();
  }
  @Post('trips/:id/assign')
  @HttpCode(200)
  async assign(@Param('id', ParseIntPipe) tripId: number, @Body(new ZodPipe(z.object({ riderId: id }).strict())) b: { riderId: number }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.trips.assign(tripId, b.riderId, u, clientIp(req));
    return { ok: true };
  }
  @Post('orders/:no/store-brings')
  @HttpCode(200)
  async storeBrings(@Param('no') no: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.orders.storeBrings(medNo(no), u, clientIp(req));
    return { ok: true };
  }
  @Post('orders/:no/finish')
  @HttpCode(200)
  async finish(@Param('no') no: string, @Body(new ZodPipe(Reason)) b: z.infer<typeof Reason>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.orders.adminFinish(medNo(no), b.reason, u, clientIp(req));
    return { ok: true };
  }
  @Post('returns/:id/decide')
  @HttpCode(200)
  async decide(@Param('id', ParseIntPipe) returnId: number, @Body(new ZodPipe(AdminDecide)) b: z.infer<typeof AdminDecide>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.orders.decideReturn(u, 'ADMIN', returnId, b, clientIp(req));
    return { ok: true };
  }
}


/** C245 — our rider and the medicine parcels. A trip that is not his is a 404. */
@Controller('rider/med')
@Roles('DELIVERY_BOY')
export class MedTripsController {
  constructor(
    private readonly trips: MedTripsService,
    private readonly orders: MedOrdersService,
  ) {}
  @Get('trips')
  board(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.trips.board(u);
  }
  @Post('trips/:id/take')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_act', by: 'user', limit: 120, windowSec: 600 })
  take(@Param('id', ParseIntPipe) tripId: number, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.trips.take(u, tripId, clientIp(req));
  }
  @Post('trips/:id/decline')
  @HttpCode(200)
  decline(@Param('id', ParseIntPipe) tripId: number, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    return this.trips.decline(u, tripId);
  }
  @Post('trips/:id/give-back')
  @HttpCode(200)
  async giveBack(@Param('id', ParseIntPipe) tripId: number, @Body(new ZodPipe(Reason)) b: z.infer<typeof Reason>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.trips.giveBack(u, tripId, b.reason, clientIp(req));
    return { ok: true };
  }
  @Post('trips/:id/picked')
  @HttpCode(200)
  async picked(@Param('id', ParseIntPipe) tripId: number, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.orders.riderPicked(u, tripId, clientIp(req));
    return { ok: true };
  }
  @Post('trips/:id/deliver')
  @HttpCode(200)
  @RateLimit({ bucket: 'med_code', by: 'user', limit: 20, windowSec: 600 })
  async deliver(@Param('id', ParseIntPipe) tripId: number, @Body(new ZodPipe(Otp)) b: z.infer<typeof Otp>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.orders.riderDeliver(u, tripId, b.otp, clientIp(req));
    return { ok: true };
  }
}

@Module({ imports: [EscalationsModule, FeedbackModule, PaymentsModule, RidesModule, TrackingModule], controllers: [MedicalController, MedOrdersController, MedStoreController, AdminMedicalController, MedTripsController], providers: [MedicalService, MedOrdersService, MedTripsService], exports: [MedTripsService, MedicalService] })
export class MedicalModule {}
