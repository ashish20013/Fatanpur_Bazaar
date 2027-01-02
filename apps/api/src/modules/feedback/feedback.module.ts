import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseIntPipe, Post, Put, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PHOTO_SUBJECTS, REVIEW_SUBJECTS, type ServicePhoto, type ServiceVideo } from '@fb/shared-types';
import { z } from 'zod';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { AppError, notFound } from '../../common/errors';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { CatalogModule } from '../catalog/catalog.module';
import { FeedbackService } from './feedback.service';

const Ref = z.string().regex(/^(?:(?:DL|RD|DC|CB|MD)-\d{8}-\d{3,6}|SL-\d{1,18})$/);
const Create = z.object({ ref: Ref, rating: z.number().int().min(1).max(5), comment: z.string().max(1000).optional() }).strict();
const Subject = z.object({ subject: z.enum(REVIEW_SUBJECTS), id: z.coerce.number().int().positive() });
const PhotoOf = z.object({ subject: z.enum(PHOTO_SUBJECTS), id: z.coerce.number().int().positive() });
const Queue = z.object({ what: z.enum(['PHOTOS', 'VIDEOS', 'REVIEWS']).default('PHOTOS'), waiting: z.enum(['0', '1']).default('1'), page: z.coerce.number().int().min(1).max(500).default(1) });

@Controller()
export class FeedbackController {
  constructor(private readonly fb: FeedbackService) {}

  @Get('feedback/:subject/:id')
  @Public()
  list(@Param(new ZodPipe(Subject)) p: z.infer<typeof Subject>, @Query() q: Record<string, string>): Promise<unknown> {
    const { page, perPage } = pageArgs(q, 10, 30);
    return this.fb.list(p.subject, p.id, page, perPage);
  }
  @Get('feedback-state/:ref')
  state(@Param('ref') ref: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!Ref.safeParse(ref).success) throw notFound();
    return this.fb.state(u, ref);
  }
  @Post('feedback')
  @RateLimit({ bucket: 'feedback', by: 'user', limit: 20, windowSec: 3600 })
  create(@Body(new ZodPipe(Create)) b: z.infer<typeof Create>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.fb.create(u, b.ref, b.rating, b.comment);
  }

  @Get('service-photos')
  mine(@CurrentUser() u: AuthUser): Promise<ServicePhoto[]> {
    return this.fb.mine(u);
  }
  @Post('service-photos/:subject/:id')
  @RateLimit({ bucket: 'service_photo', by: 'user', limit: 40, windowSec: 3600 })
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  upload(@Param(new ZodPipe(PhotoOf)) p: z.infer<typeof PhotoOf>, @UploadedFile() photo: Express.Multer.File | undefined, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<ServicePhoto> {
    if (!photo) throw new AppError('VALIDATION_FAILED', {}, { field: 'photo' });
    return this.fb.upload(u, p.subject, p.id, photo.buffer, clientIp(req));
  }
  @Delete('service-photos/:subject/:id')
  @HttpCode(200)
  async remove(@Param(new ZodPipe(PhotoOf)) p: z.infer<typeof PhotoOf>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.fb.remove(u, p.subject, p.id, clientIp(req));
    return { ok: true };
  }
  @Get('service-videos')
  videos(@CurrentUser() u: AuthUser): Promise<ServiceVideo[]> {
    return this.fb.myVideos(u);
  }
  @Put('service-videos/:subject/:id')
  @RateLimit({ bucket: 'service_photo', by: 'user', limit: 40, windowSec: 3600 })
  async video(@Param(new ZodPipe(PhotoOf)) p: z.infer<typeof PhotoOf>, @Body(new ZodPipe(z.object({ link: z.string().trim().max(300).nullable() }).strict())) b: { link: string | null }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ video: ServiceVideo | null }> {
    return { video: await this.fb.setVideo(u, p.subject, p.id, b.link || null, clientIp(req)) };
  }
}

/** Photos to look at and reviews that wait (a link, a number, a school), products' too. */
@Controller('admin/feedback')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('content.manage')
export class AdminFeedbackController {
  constructor(private readonly fb: FeedbackService) {}
  @Get()
  async queue(@Query(new ZodPipe(Queue)) q: z.infer<typeof Queue>): Promise<PagedResult<unknown>> {
    const r = await this.fb.queue(q.what, q.waiting === '1', q.page);
    return new PagedResult(r.items, q.page, 24, r.total);
  }
  @Post('photos/:id')
  @HttpCode(200)
  async photo(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(z.object({ ok: z.boolean(), reason: z.string().trim().min(3).max(200).optional() }).strict())) b: { ok: boolean; reason?: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.fb.decidePhoto(id, b.ok, b.reason ?? null, u, clientIp(req));
    return { ok: true };
  }
  @Post('videos/:id')
  @HttpCode(200)
  async videoOk(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(z.object({ ok: z.boolean(), reason: z.string().trim().min(3).max(200).optional() }).strict())) b: { ok: boolean; reason?: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.fb.decideVideo(id, b.ok, b.reason ?? null, u, clientIp(req));
    return { ok: true };
  }
  @Post('reviews/:id')
  @HttpCode(200)
  async review(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(z.object({ show: z.boolean() }).strict())) b: { show: boolean }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.fb.decideReview(id, b.show, u, clientIp(req));
    return { ok: true };
  }
}

@Module({ imports: [CatalogModule], controllers: [FeedbackController, AdminFeedbackController], providers: [FeedbackService], exports: [FeedbackService] })
export class FeedbackModule {}
