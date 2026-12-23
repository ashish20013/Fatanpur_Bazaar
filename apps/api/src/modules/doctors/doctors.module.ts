import { Body, Controller, Get, Module, Param, ParseIntPipe, Put, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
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
    reason: z.string().trim().min(3).max(255),
  })
  .strict();
const ListQuery = z.object({ speciality: z.string().trim().max(80).optional() });

/** v2 P9d-1 — public doctor list (flag `doctor`), no phone numbers. */
@Controller('doctors')
export class DoctorsPublicController {
  constructor(private readonly doctors: DoctorsService) {}

  @Public()
  @Get()
  list(@Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>): Promise<unknown> {
    return this.doctors.list(q.speciality);
  }

  @Public()
  @Get(':id')
  one(@Param('id', ParseIntPipe) id: number): Promise<unknown> {
    return this.doctors.one(id);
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

/** Admin: every doctor, change fee / listing / name with a reason (doctors.verify). */
@Controller('admin/doctors')
@RequirePermission('doctors.verify')
export class AdminDoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Get()
  list(): Promise<unknown> {
    return this.doctors.adminList();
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

@Module({ controllers: [DoctorsPublicController, DoctorController, AdminDoctorsController], providers: [DoctorsService], exports: [DoctorsService] })
export class DoctorsModule {}
