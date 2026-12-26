import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { LocationService } from './location.service';

// Numbers only, never strings; exact range/India checks are in the service (one message, §11.5).
const coord = z.number().finite();

const FixBody = z.object({
  lat: coord,
  lng: coord,
  accuracyM: z.number().finite().min(0).max(100000),
  capturedAt: z.number().int().positive(),
  platform: z.enum(['WEB', 'ANDROID', 'IOS']),
  purpose: z.enum(['ADDRESS', 'STORE', 'OTHER']).optional(),
});

/** DEVICE_FIX — any signed-in user, for their own pin. */
@Controller('location')
export class LocationController {
  constructor(private readonly loc: LocationService) {}

  @Post('fixes')
  @HttpCode(200)
  @RateLimit({ bucket: 'location_fix', by: 'user', limit: 60, windowSec: 3600 })
  fix(@CurrentUser() u: AuthUser, @Body(new ZodPipe(FixBody)) b: z.infer<typeof FixBody>): Promise<unknown> {
    return this.loc.recordFix(u, b);
  }

  /** C188 — a pasted Google Maps link → the point in it; no other link is accepted. */
  @Post('google-link')
  @HttpCode(200)
  @RateLimit({ bucket: 'google_link', by: 'user', limit: 30, windowSec: 3600 })
  link(@Body(new ZodPipe(z.object({ url: z.string().trim().min(1).max(2500) }).strict())) b: { url: string }): Promise<unknown> {
    return this.loc.fromGoogleLink(b.url);
  }
}

const PointBody = z.object({ lat: coord, lng: coord });
const ApproachBody = z.object({
  ownerType: z.enum(['ADDRESS', 'STORE']),
  ownerId: z.number().int().min(0),
  lat: coord,
  lng: coord,
  note: z.string().trim().max(300).nullable().optional(),
});
const ReviewBody = z.object({ status: z.enum(['VERIFIED', 'REJECTED']), note: z.string().trim().max(300).nullable().optional() });

@Controller('admin')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('service_area.manage')
export class AdminLocationController {
  constructor(private readonly loc: LocationService) {}

  @Get('store-location')
  store(): Promise<unknown> {
    return this.loc.storeLocation();
  }

  @Put('store-location')
  @RateLimit({ bucket: 'store_pin', by: 'user', limit: 30, windowSec: 3600 })
  saveStore(@Body(new ZodPipe(PointBody)) b: z.infer<typeof PointBody>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.loc.saveStoreLocation(b, u, clientIp(req));
  }

  @Get('approach-points')
  approach(@Query() q: { status?: string; ownerType?: string; ownerId?: string }): Promise<unknown> {
    const status = ['UNVERIFIED', 'VERIFIED', 'REJECTED'].includes(q.status ?? '') ? q.status : undefined;
    const ownerType = ['ADDRESS', 'STORE'].includes(q.ownerType ?? '') ? q.ownerType : undefined;
    const ownerId = Number.parseInt(q.ownerId ?? '', 10);
    return this.loc.approachPoints({ status, ownerType, ownerId: Number.isFinite(ownerId) ? ownerId : undefined });
  }

  @Post('approach-points')
  addApproach(@Body(new ZodPipe(ApproachBody)) b: z.infer<typeof ApproachBody>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.loc.addApproachPoint(b, u, clientIp(req));
  }

  @Patch('approach-points/:id')
  review(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(ReviewBody)) b: z.infer<typeof ReviewBody>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.loc.reviewApproachPoint(id, b.status, b.note ?? null, u, clientIp(req));
  }

  @Get('locations/review')
  async pins(@Query() q: { page?: string; perPage?: string }): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const r = await this.loc.pinReview(page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }
}
