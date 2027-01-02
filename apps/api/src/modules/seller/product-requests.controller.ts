import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RequirePermission, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { SellerCatalogService } from './seller-catalog.service';

const Decide = z.object({ productId: z.number().int().positive().optional(), reason: z.string().trim().max(300).optional() }).strict();

/** v2 P9b (C153) — shops' "add this product to the catalog" requests, next to the offer queue. */
@Controller('admin/product-requests')
@Roles('ADMIN', 'SUPERVISOR')
export class AdminProductRequestsController {
  constructor(private readonly listing: SellerCatalogService) {}

  @Get()
  @RequirePermission('products.view')
  async list(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const status = q.status === 'DONE' || q.status === 'REJECTED' ? q.status : 'NEW';
    const r = await this.listing.adminRequests(status, page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Post(':id/:action')
  @HttpCode(200)
  @RequirePermission('products.manage')
  decide(@Param('id', ParseIntPipe) id: number, @Param('action') action: string, @Body(new ZodPipe(Decide)) b: z.infer<typeof Decide>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    if (action !== 'done' && action !== 'reject') throw notFound();
    return this.listing.decideRequest(id, action, b, u, clientIp(req));
  }
}
