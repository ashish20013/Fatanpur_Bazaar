import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import type { KycDocKind } from '@fb/shared-types';
import { AppError } from '../../common/errors';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { RawResponse } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { KYC_KINDS, KycDocumentsService } from './kyc-documents.service';

const KindSchema = z.object({ kind: z.enum(KYC_KINDS as unknown as [KycDocKind, ...KycDocKind[]]), docNo: z.string().trim().max(40).default('') });
const ReviewSchema = z.object({ status: z.enum(['ACCEPTED', 'REJECTED']), note: z.string().trim().max(255).optional() }).strict();

/** v2 P7c-2 — a person's own KYC papers (C148). Any login: a rider may be a lawyer too (C273); the service refuses who has no reason to send one. */
@Controller('partners/documents')
export class KycDocumentsController {
  constructor(private readonly docs: KycDocumentsService) {}

  @Post()
  @HttpCode(201)
  @RateLimit({ bucket: 'kyc_upload', by: 'user', limit: 20, windowSec: 86400 })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  upload(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File | undefined, @Body() raw: Record<string, string>): Promise<unknown> {
    if (!file) throw new AppError('VALIDATION_FAILED', {}, { field: 'file' });
    const { kind, docNo } = new ZodPipe(KindSchema).transform(raw) as z.infer<typeof KindSchema>;
    return this.docs.upload(u, kind, docNo, file.buffer);
  }

  @Get()
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.docs.list({ userId: u.id }, u);
  }
}

/** Reviewers: an application's or a shop's papers, and accept / reject one. */
@Controller('admin')
@Roles('ADMIN')
@RequirePermission('partners.review')
export class KycAdminController {
  constructor(private readonly docs: KycDocumentsService) {}

  @Get('partners/:id/documents')
  forApplication(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.docs.list({ applicationIds: [id] }, u);
  }

  @Get('sellers/:id/documents')
  forShop(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.docs.list({ sellerId: id }, u);
  }

  @Post('kyc-documents/:id/review')
  @HttpCode(200)
  async review(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(ReviewSchema)) b: z.infer<typeof ReviewSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.docs.review(id, b.status, b.note, u, clientIp(req));
    return { ok: true };
  }
}

/** The file itself: always an attachment, never cached, never sniffed. Auth + link + DB re-check in the service. */
@Controller('files/kyc')
export class KycFileController {
  constructor(private readonly docs: KycDocumentsService) {}

  @Get(':token')
  async file(@Param('token') token: string, @CurrentUser() u: AuthUser, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response): Promise<RawResponse> {
    const f = await this.docs.serve(token, u, clientIp(req));
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new RawResponse(f.buf);
  }
}
