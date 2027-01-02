import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { TrackingModule } from '../tracking/tracking.module';
import { WorkersService } from './workers.service';

const NO = /^[A-Z]{2}-\d{8}-\d{4,6}$/;
const check = (no: string): string => {
  if (!NO.test(no)) throw notFound();
  return no;
};

/** v2 P9c-2 (C156) — the worker's own panel. */
@Controller('worker')
@Roles('WORKER')
export class WorkerController {
  constructor(private readonly workers: WorkersService) {}

  @Get('home')
  home(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.workers.home(u);
  }

  @Post('available')
  @HttpCode(200)
  available(@Body(new ZodPipe(z.object({ on: z.boolean() }).strict())) b: { on: boolean }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.workers.setAvailable(u, b.on);
  }

  @Put('skills')
  skills(@Body(new ZodPipe(z.object({ categoryIds: z.array(z.number().int().positive()).max(20) }).strict())) b: { categoryIds: number[] }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.workers.setSkills(u.id, b.categoryIds, u, clientIp(req));
  }

  @Get('offers')
  offers(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.workers.offers(u);
  }

  @Post('offers/:orderNumber/accept')
  @HttpCode(200)
  @RateLimit({ bucket: 'worker_accept', by: 'user', limit: 60, windowSec: 600 })
  accept(@Param('orderNumber') no: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.workers.accept(u, check(no), clientIp(req));
  }

  @Get('jobs')
  jobs(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.workers.jobs(u);
  }

  @Post('jobs/:orderNumber/start')
  @HttpCode(200)
  start(@Param('orderNumber') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.workers.start(u, check(no));
  }

  @Post('jobs/:orderNumber/complete')
  @HttpCode(200)
  @RateLimit({ bucket: 'worker_complete', by: 'user', limit: 30, windowSec: 600 })
  complete(@Param('orderNumber') no: string, @Body(new ZodPipe(z.object({ otp: z.string().regex(/^\d{4}$/) }).strict())) b: { otp: string }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.workers.complete(u, check(no), b.otp);
  }

  @Post('jobs/:orderNumber/give-back')
  @HttpCode(200)
  giveBack(@Param('orderNumber') no: string, @Body(new ZodPipe(z.object({ reason: z.string().trim().min(3).max(200) }).strict())) b: { reason: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.workers.giveBack(u, check(no), b.reason, clientIp(req));
  }
}

@Controller('admin/workers')
@Roles('ADMIN', 'SUPERVISOR')
export class AdminWorkersController {
  constructor(private readonly workers: WorkersService) {}

  @Get()
  @RequirePermission('staff.view')
  list(): Promise<unknown> {
    return this.workers.list();
  }

  @Put(':id/skills')
  @RequirePermission('partners.review')
  skills(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(z.object({ categoryIds: z.array(z.number().int().positive()).max(20) }).strict())) b: { categoryIds: number[] }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.workers.setSkills(id, b.categoryIds, u, clientIp(req));
  }
}

/** v2 P9c-2 (C156) — worker booking. Exported for the quote (COD off on worker items). */
@Module({ imports: [TrackingModule], controllers: [WorkerController, AdminWorkersController], providers: [WorkersService], exports: [WorkersService] })
export class WorkersModule {}
