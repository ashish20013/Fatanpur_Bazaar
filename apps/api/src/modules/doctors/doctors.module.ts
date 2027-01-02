import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseIntPipe, Post, Put, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { FeedbackModule } from '../feedback/feedback.module';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { CallDevice } from '../chat/call.controller';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { notFound } from '../../common/errors';
import { PaymentsModule } from '../payments/payments.module';
import { ChatModule } from '../chat/chat.module';
import { ConsultationsService } from './consultations.service';
import { DoctorsService } from './doctors.service';

const MineSchema = z
  .object({
    fee: z.number().int().min(0).max(20000).optional(),
    about: z.string().trim().max(1000).nullable().optional(),
    languages: z.string().trim().max(120).nullable().optional(),
    available: z.boolean().optional(),
    reason: z.string().trim().max(255).optional(),
  })
  .strict();
const AdminSchema = z
  .object({
    fee: z.number().int().min(0).max(20000).optional(),
    listed: z.boolean().optional(),
    displayName: z.string().trim().min(2).max(100).optional(),
    qualification: z.string().trim().min(2).max(120).optional(),
    speciality: z.string().trim().min(2).max(80).optional(),
    deptIds: z.array(z.number().int().positive()).min(1).max(5).optional(),
    reason: z.string().trim().min(3).max(255),
  })
  .strict();
const ListQuery = z.object({ speciality: z.string().trim().max(80).optional(), dept: z.string().regex(/^[a-z0-9-]{2,60}$/).optional() });
const DeptSchema = z
  .object({ parentId: z.number().int().positive().nullable(), name: z.string().trim().min(2).max(80), nameHi: z.string().trim().min(2).max(80), hint: z.string().trim().max(160).optional(), hintHi: z.string().trim().max(160).optional(), active: z.boolean(), sortOrder: z.number().int().min(0).max(9999) })
  .strict();
const NO = /^DC-\d{8}-\d{4,6}$/;
const consultNo = (no: string): string => {
  if (!NO.test(no)) throw notFound();
  return no;
};
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const SlotsSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), from: time, to: time }).strict();
const BookSchema = z
  .object({
    doctorId: z.number().int().positive(),
    slotId: z.number().int().positive(),
    patientName: z.string().trim().min(2).max(100),
    patientAge: z.number().int().min(0).max(120),
    patientGender: z.enum(['F', 'M', 'O']),
    problem: z.string().trim().min(5).max(1000),
    consent: z.literal(true),
    payMethod: z.enum(['WALLET', 'ONLINE']),
  })
  .strict();
const RxSchema = z
  .object({
    diagnosis: z.string().trim().min(2).max(500),
    medicines: z
      .array(z.object({ name: z.string().trim().min(2).max(80), dose: z.string().trim().max(40), when: z.string().trim().max(60), days: z.number().int().min(0).max(90), note: z.string().trim().max(120).optional() }).strict())
      .max(15),
    investigations: z.string().trim().max(500).optional(),
    advice: z.string().trim().max(1000).optional(),
    followUpDays: z.number().int().min(1).max(90).optional(),
    noRestrictedDrugs: z.literal(true),
  })
  .strict();
const ReasonSchema = z.object({ reason: z.string().trim().min(3).max(255) }).strict();
const ClientQuery = z.object({ client: z.enum(['web', 'app']).default('web') });
const AdminListQuery = z.object({ status: z.enum(['PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'EXPIRED']).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1) });

/** v2 P9d-1 — public doctor list (flag `doctor`), no phone numbers. */
@Controller('doctors')
export class DoctorsPublicController {
  constructor(private readonly doctors: DoctorsService) {}

  @Public()
  @Get()
  list(@Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>): Promise<unknown> {
    return this.doctors.list(q.speciality, q.dept);
  }

  @Public()
  @Get('depts')
  depts(): Promise<unknown> {
    return this.doctors.depts();
  }

  @Public()
  @Get(':id')
  one(@Param('id', ParseIntPipe) id: number): Promise<unknown> {
    return this.doctors.one(id);
  }
}

/** v2 P9d-2 — the open slots of one doctor (public) and the patient's consultations. */
@Controller()
export class ConsultationsController {
  constructor(private readonly consults: ConsultationsService) {}

  @Public()
  @Get('doctors/:id/slots')
  slots(@Param('id', ParseIntPipe) id: number): Promise<unknown> {
    return this.consults.openSlots(id);
  }

  @Post('consultations')
  @RateLimit({ bucket: 'consult_book', by: 'user', limit: 10, windowSec: 600 })
  book(@Body(new ZodPipe(BookSchema)) b: z.infer<typeof BookSchema>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.book(u, b);
  }

  @Get('consultations/mine')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.mine(u);
  }

  @Get('consultations/:no')
  one(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.one(u, consultNo(no));
  }

  @Post('consultations/:no/pay')
  @HttpCode(200)
  @RateLimit({ bucket: 'consult_pay', by: 'user', limit: 20, windowSec: 600 })
  pay(@Param('no') no: string, @Query(new ZodPipe(ClientQuery)) q: z.infer<typeof ClientQuery>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.pay(u, consultNo(no), q.client);
  }

  @Post('consultations/:no/check')
  @HttpCode(200)
  check(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.check(u, consultNo(no));
  }

  @Post('consultations/:no/cancel')
  @HttpCode(200)
  cancel(@Param('no') no: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.consults.cancelByPatient(u, consultNo(no), clientIp(req));
  }

  // v2 P9d-3 — the video room and the prescription (patient or doctor of this consultation; others 404)
  @Get('consultations/:no/room')
  room(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.room(u, consultNo(no));
  }

  @Post('consultations/:no/call')
  @HttpCode(200)
  @RateLimit({ bucket: 'call_start', by: 'user', limit: 10, windowSec: 600 })
  call(@Param('no') no: string, @Body(new ZodPipe(z.object({ device: CallDevice }).nullish())) b: { device?: string } | null | undefined, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.call(u, consultNo(no), b?.device ?? null);
  }

  @Get('consultations/:no/prescription')
  rx(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.readRx(u, consultNo(no));
  }
}

/** The doctor's own profile: fee (audited, history), about, languages, "available today". */
@Controller('doctor')
@Roles('DOCTOR')
export class DoctorController {
  constructor(private readonly doctors: DoctorsService) {}

  @Get('me')
  me(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.doctors.me(u);
  }

  @Put('me')
  @RateLimit({ bucket: 'doctor_edit', by: 'user', limit: 30, windowSec: 600 })
  edit(@Body(new ZodPipe(MineSchema)) b: z.infer<typeof MineSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.doctors.editMine(u, b, clientIp(req));
  }
}

/** v2 P9d-2 — the doctor's slots and consultations (only his own; 404 otherwise). */
@Controller('doctor')
@Roles('DOCTOR')
export class DoctorConsultsController {
  constructor(private readonly consults: ConsultationsService) {}

  @Get('slots')
  slots(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.mySlots(u);
  }

  @Post('slots')
  @RateLimit({ bucket: 'doctor_slots', by: 'user', limit: 30, windowSec: 600 })
  add(@Body(new ZodPipe(SlotsSchema)) b: z.infer<typeof SlotsSchema>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.addSlots(u, b);
  }

  @Delete('slots/:id')
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.removeSlot(u, id);
  }

  @Get('consultations')
  list(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.consults.doctorList(u);
  }

  @Post('consultations/:no/complete')
  @HttpCode(200)
  complete(@Param('no') no: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.consults.complete(u, consultNo(no), clientIp(req));
  }

  @Post('consultations/:no/cancel')
  @HttpCode(200)
  cancel(@Param('no') no: string, @Body(new ZodPipe(ReasonSchema)) b: z.infer<typeof ReasonSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.consults.cancelByDoctor(u, consultNo(no), b.reason, clientIp(req));
  }

  @Put('consultations/:no/prescription')
  @RateLimit({ bucket: 'rx_write', by: 'user', limit: 30, windowSec: 600 })
  writeRx(@Param('no') no: string, @Body(new ZodPipe(RxSchema)) b: z.infer<typeof RxSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.consults.writeRx(u, consultNo(no), b, clientIp(req));
  }
}

/** v2 P9d-2 — admin: every consultation (no problem text), cancel with full refund. */
@Controller('admin/consultations')
@RequirePermission('doctors.verify')
export class AdminConsultsController {
  constructor(private readonly consults: ConsultationsService) {}

  @Get()
  list(@Query(new ZodPipe(AdminListQuery)) q: z.infer<typeof AdminListQuery>): Promise<unknown> {
    return this.consults.adminList(q);
  }

  @Post(':no/cancel')
  @HttpCode(200)
  async cancel(@Param('no') no: string, @Body(new ZodPipe(ReasonSchema)) b: z.infer<typeof ReasonSchema>, @CurrentUser() actor: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.consults.adminCancel(consultNo(no), b.reason, actor, clientIp(req));
    return { ok: true };
  }
}

/** Admin: every doctor, change fee / listing / name with a reason (doctors.verify). */
@Controller('admin/doctors')
@RequirePermission('doctors.verify')
export class AdminDoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Get()
  list(): Promise<unknown> {
    return this.doctors.adminList();
  }

  @Get('depts')
  depts(): Promise<unknown> {
    return this.doctors.depts(true);
  }
  @Post('depts')
  addDept(@Body(new ZodPipe(DeptSchema)) b: z.infer<typeof DeptSchema>, @CurrentUser() actor: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.doctors.saveDept(null, b, actor, clientIp(req));
  }
  @Put('depts/:id')
  saveDept(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(DeptSchema)) b: z.infer<typeof DeptSchema>, @CurrentUser() actor: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.doctors.saveDept(id, b, actor, clientIp(req));
  }

  @Get(':id/fee-history')
  history(@Param('id', ParseIntPipe) id: number): Promise<unknown> {
    return this.doctors.history(id);
  }

  @Put(':id')
  edit(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(AdminSchema)) b: z.infer<typeof AdminSchema>, @CurrentUser() actor: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.doctors.adminEdit(id, b, actor, clientIp(req));
  }
}

@Module({ imports: [PaymentsModule, ChatModule, FeedbackModule], controllers: [DoctorsPublicController, ConsultationsController, DoctorController, DoctorConsultsController, AdminDoctorsController, AdminConsultsController], providers: [DoctorsService, ConsultationsService], exports: [DoctorsService, ConsultationsService] })
export class DoctorsModule {}
