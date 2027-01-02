import { Body, Controller, Get, HttpCode, Module, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { LISTING_KINDS } from '@fb/shared-types';
import { z } from 'zod';
import { FeedbackModule } from '../feedback/feedback.module';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { ListingsService } from './listings.service';

const txt = (min: number, max: number) => z.string().trim().min(min).max(max);
const opt = (max: number) => z.string().trim().max(max).nullable().optional();
const ListingSchema = z
  .object({
    kind: z.enum(LISTING_KINDS),
    name: txt(3, 150),
    villageId: z.number().int().positive().nullable().optional(),
    villageText: txt(2, 120),
    address: txt(5, 300),
    classes: txt(1, 120),
    medium: opt(60),
    feesText: opt(120),
    timings: opt(120),
    about: opt(1000),
  })
  .strict();
const KIND = (v?: string) => LISTING_KINDS.find((k) => k === v);
const SLUG = /^[a-z0-9-]{2,160}$/;

/** v2 P9b-2 (C154) — public school / coaching list (feature `schools`), and "अपना स्कूल जोड़ें" for signed-in users. */
@Controller('listings')
export class ListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Get()
  @Public()
  async list(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 24, 48);
    const village = q.villageId && /^\d{1,9}$/.test(q.villageId) ? Number(q.villageId) : undefined;
    const r = await this.listings.list(KIND(q.kind), village, page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Get('mine')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.listings.mine(u);
  }

  @Get(':slug')
  @Public()
  one(@Param('slug') slug: string): Promise<unknown> {
    if (!SLUG.test(slug)) throw notFound();
    return this.listings.one(slug);
  }

  @Post()
  @RateLimit({ bucket: 'listing_submit', by: 'user', limit: 10, windowSec: 86400 })
  submit(@Body(new ZodPipe(ListingSchema)) b: z.infer<typeof ListingSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.listings.submit(u, b, clientIp(req));
  }
}

@Controller('admin/listings')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('content.manage')
export class AdminListingsController {
  constructor(private readonly listings: ListingsService) {}

  @Get()
  async list(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const status = ['APPROVED', 'REJECTED', 'ARCHIVED'].includes(q.status ?? '') ? q.status! : 'PENDING';
    const r = await this.listings.adminList(status, page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Patch(':id')
  edit(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(ListingSchema.partial())) b: Partial<z.infer<typeof ListingSchema>>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.listings.edit(id, b, u, clientIp(req));
  }

  @Post(':id/:action')
  @HttpCode(200)
  decide(
    @Param('id', ParseIntPipe) id: number,
    @Param('action') action: string,
    @Body(new ZodPipe(z.object({ reason: z.string().trim().max(300).optional() }).strict())) b: { reason?: string },
    @CurrentUser() u: AuthUser,
    @Req() req: AppRequest,
  ): Promise<unknown> {
    if (action !== 'approve' && action !== 'reject' && action !== 'archive') throw notFound();
    return this.listings.decide(id, action, b.reason, u, clientIp(req));
  }
}

/** v2 P9b-2 (C154) — school / coaching listings. */
@Module({ imports: [FeedbackModule], controllers: [ListingsController, AdminListingsController], providers: [ListingsService] })
export class ListingsModule {}
