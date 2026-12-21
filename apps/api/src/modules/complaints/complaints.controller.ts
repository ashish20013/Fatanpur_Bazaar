import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { AppError } from '../../common/errors';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { RawResponse } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { ComplaintsService } from './complaints.service';

const NO = /^[A-Z0-9-]{4,32}$/;
const CreateSchema = z.object({
  reason: z.enum(['DAMAGED', 'WRONG_ITEM', 'MISSING', 'QUALITY', 'OTHER']),
  note: z.string().trim().max(500).optional(),
  items: z.array(z.object({ orderItemId: z.number().int().positive(), quantity: z.number().int().positive() }).strict()).min(1).max(50),
});
const ResolveSchema = z.object({ action: z.enum(['REFUND', 'REJECT']), amount: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/).optional(), note: z.string().trim().max(255).optional() }).strict();

/** v2 P8a — the customer's side: is the window open, and complain (multipart: photo + JSON `data`). */
@Controller('orders')
export class ComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get(':no/complaint')
  window(@Param('no') no: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!NO.test(no)) throw new AppError('NOT_FOUND');
    return this.complaints.window(u, no);
  }

  @Post(':no/complaint')
  @HttpCode(201)
  @RateLimit({ bucket: 'complaint', by: 'user', limit: 10, windowSec: 86400 })
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  create(@Param('no') no: string, @CurrentUser() u: AuthUser, @UploadedFile() photo: Express.Multer.File | undefined, @Body() raw: Record<string, string>): Promise<unknown> {
    if (!NO.test(no)) throw new AppError('NOT_FOUND');
    if (!photo) throw new AppError('VALIDATION_FAILED', {}, { field: 'photo' });
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(raw.data ?? '').slice(0, 10_000));
    } catch {
      throw new AppError('VALIDATION_FAILED', {}, { field: 'data' });
    }
    const input = new ZodPipe(CreateSchema).transform(parsed) as z.infer<typeof CreateSchema>;
    return this.complaints.create(u, no, input, photo.buffer);
  }
}

/** Customer care's queue (support.manage). */
@Controller('admin/complaints')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('support.manage')
export class AdminComplaintsController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get()
  list(@Query('status') status: string | undefined, @Query('page') page: string | undefined, @CurrentUser() u: AuthUser): Promise<unknown> {
    const s = status && ['OPEN', 'REFUNDED', 'REJECTED'].includes(status) ? status : status === 'ALL' ? undefined : 'OPEN';
    return this.complaints.views({ status: s, page: Math.max(1, Math.min(200, Number(page) || 1)) }, u, true);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @RateLimit({ bucket: 'complaint_resolve', by: 'user', limit: 120, windowSec: 3600 })
  resolve(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(ResolveSchema)) b: z.infer<typeof ResolveSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.complaints.resolve(id, b.action, b.amount, b.note, u, clientIp(req));
  }
}

@Controller('files/complaints')
export class ComplaintPhotoController {
  constructor(private readonly complaints: ComplaintsService) {}

  @Get(':token')
  async file(@Param('token') token: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response): Promise<RawResponse> {
    const f = await this.complaints.serve(token, u, clientIp(req));
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new RawResponse(f.buf);
  }
}
