import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../common/errors';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { RawResponse } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { MAX_CHARS } from '../../domain/list-parser';
import { ListPhotosService } from './list-photos.service';

const ReplySchema = z.object({ text: z.string().trim().min(2).max(MAX_CHARS) }).strict();
const CloseSchema = z.object({ reason: z.string().trim().min(3).max(255) }).strict();
const ListQuery = z.object({ status: z.enum(['NEW', 'READY', 'CLOSED']).default('NEW') });

/** v2 P11e — the customer's own list photos. */
@Controller('list-photos')
export class ListPhotosController {
  constructor(private readonly photos: ListPhotosService) {}

  @Post()
  @RateLimit({ bucket: 'list_photo', by: 'user', limit: 10, windowSec: 86400 })
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  create(@CurrentUser() u: AuthUser, @UploadedFile() photo: Express.Multer.File | undefined, @Body() raw: Record<string, string>): Promise<unknown> {
    if (!photo) throw new AppError('VALIDATION_FAILED', {}, { field: 'photo' });
    return this.photos.create(u, photo.buffer, raw?.bulk === '1');
  }

  @Get('mine')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.photos.mine(u);
  }

  @Get(':id')
  one(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.photos.one(u, id);
  }
}

/** Customer care's queue (support.manage). */
@Controller('admin/list-photos')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('support.manage')
export class AdminListPhotosController {
  constructor(private readonly photos: ListPhotosService) {}

  @Get()
  list(@Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.photos.queue(u, q.status);
  }

  @Post(':id/reply')
  @HttpCode(200)
  reply(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(ReplySchema)) b: { text: string }, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.photos.reply(id, b.text, a, clientIp(req));
  }

  @Post(':id/close')
  @HttpCode(200)
  close(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(CloseSchema)) b: { reason: string }, @CurrentUser() a: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.photos.close(id, b.reason, a, clientIp(req));
  }
}

@Controller('files/lists')
export class ListPhotoFileController {
  constructor(private readonly photos: ListPhotosService) {}

  @Get(':token')
  async file(@Param('token') token: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response): Promise<RawResponse> {
    const f = await this.photos.serve(token, u, clientIp(req));
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new RawResponse(f.buf);
  }
}
