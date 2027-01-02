import { ChatModule } from '../chat/chat.module';
import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Post, Put, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { WORK_GROUPS, WORK_UNITS } from '@fb/shared-types';
import { FeedbackModule } from '../feedback/feedback.module';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { PartnersModule } from '../partners/partners.module';
import { KycDocumentsService } from '../partners/kyc-documents.service';
import { WorkService } from './work.service';

const Page = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1) });
const Ad = z
  .object({
    typeId: z.number().int().positive(),
    title: z.string().trim().min(3).max(80),
    about: z.string().trim().max(300).optional(),
    priceMode: z.enum(['FIXED', 'TALK']),
    price: z.number().int().min(10).max(1_000_000).optional(),
    unit: z.enum(WORK_UNITS),
  })
  .strict();
const Change = z.object({ do: z.enum(['ON', 'OFF', 'REFRESH', 'REMOVE']) }).strict();
const Type = z
  .object({
    group: z.enum(WORK_GROUPS),
    name: z.string().trim().min(2).max(80),
    nameHi: z.string().trim().min(2).max(80),
    hint: z.string().trim().max(160).optional(),
    hintHi: z.string().trim().max(160).optional(),
    active: z.boolean(),
    sortOrder: z.number().int().min(0).max(9999),
  })
  .strict();
const Hide = z.object({ reason: z.string().trim().min(3).max(255).nullable() }).strict();

/** Public: kinds of work and who does them (first name and village only, never a number). */
@Controller('work')
export class WorkController {
  constructor(private readonly work: WorkService) {}
  @Public()
  @Get('types')
  types(): Promise<unknown> {
    return this.work.types();
  }
  @Public()
  @Get('types/:slug')
  listed(@Param('slug') slug: string, @Query(new ZodPipe(Page)) q: z.infer<typeof Page>): Promise<unknown> {
    return this.work.listed(slug, q.page);
  }
}

@Controller('worker/ads')
@Roles('WORKER')
export class WorkerAdsController {
  constructor(private readonly work: WorkService) {}
  @Get()
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.work.mine(u);
  }
  @Post()
  @HttpCode(201)
  @RateLimit({ bucket: 'work_ad', by: 'user', limit: 60, windowSec: 3600 })
  add(@Body(new ZodPipe(Ad)) b: z.infer<typeof Ad>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.work.save(u, null, b, clientIp(req));
  }
  @Put(':id')
  @RateLimit({ bucket: 'work_ad', by: 'user', limit: 60, windowSec: 3600 })
  edit(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Ad)) b: z.infer<typeof Ad>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.work.save(u, id, b, clientIp(req));
  }
  @Post(':id/change')
  @HttpCode(200)
  @RateLimit({ bucket: 'work_ad', by: 'user', limit: 60, windowSec: 3600 })
  change(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Change)) b: z.infer<typeof Change>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.work.change(u, id, b.do);
  }
}

@Controller('admin/work')
@Roles('ADMIN')
@RequirePermission('partners.review')
export class AdminWorkController {
  constructor(
    private readonly work: WorkService,
    private readonly docs: KycDocumentsService,
  ) {}
  @Get('types')
  types(): Promise<unknown> {
    return this.work.adminTypes();
  }
  @Post('types')
  @HttpCode(201)
  addType(@Body(new ZodPipe(Type)) b: z.infer<typeof Type>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.work.saveType(null, b, u, clientIp(req));
  }
  @Put('types/:id')
  saveType(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Type)) b: z.infer<typeof Type>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.work.saveType(id, b, u, clientIp(req));
  }
  @Get('workers')
  workers(@Query(new ZodPipe(Page)) q: z.infer<typeof Page>): Promise<unknown> {
    return this.work.adminWorkers(q.page);
  }
  @Get('workers/:id/documents')
  documents(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.docs.list({ userId: id }, u);
  }
  @Post('ads/:id/hide')
  @HttpCode(200)
  async hide(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Hide)) b: z.infer<typeof Hide>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.work.hide(id, b.reason, u, clientIp(req));
    return { ok: true };
  }
}

@Module({ imports: [PartnersModule, FeedbackModule, ChatModule], controllers: [WorkController, WorkerAdsController, AdminWorkController], providers: [WorkService], exports: [WorkService] })
export class WorkModule {}
