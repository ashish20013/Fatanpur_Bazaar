import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { RIDE_DOC_KINDS, RIDE_VEHICLE_KINDS } from '@fb/shared-types';
import { AppError } from '../../common/errors';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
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
    seats: z.number().int().min(1).max(8),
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

@Module({ controllers: [RiderVehiclesController, AdminRideVehiclesController, AdminRideLegalController, RideDocFileController], providers: [RideVehiclesService], exports: [RideVehiclesService] })
export class RidesModule {}
