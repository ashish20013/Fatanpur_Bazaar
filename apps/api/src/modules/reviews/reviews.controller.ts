import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { pageArgs } from '../../common/types';
import { z } from 'zod';
import { CurrentUser, Public, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import type { AuthUser } from '../../common/types';
import { ReviewsService } from './reviews.service';

const ReviewSchema = z.object({ targetType: z.enum(['ORDER', 'PRODUCT', 'RIDER']), targetId: z.number().int().positive().optional(), rating: z.number().int().min(1).max(5), comment: z.string().max(1000).optional() });

@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post('orders/:orderNumber/review')
  create(@Param('orderNumber') no: string, @CurrentUser() u: AuthUser, @Body(new ZodPipe(ReviewSchema)) b: z.infer<typeof ReviewSchema>): Promise<unknown> {
    return this.reviews.create(u.id, no, b);
  }

  @Public()
  @Get('catalog/products/:id/reviews')
  async list(@Param('id', ParseIntPipe) id: number, @Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 10, 50);
    const r = await this.reviews.forProduct(id, page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Public()
  @Get('catalog/products/:id/reviews/summary')
  summary(@Param('id', ParseIntPipe) id: number): Promise<unknown> {
    return this.reviews.summary(id);
  }

  @Get('admin/reviews/flagged')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('content.manage')
  flagged(): Promise<unknown> {
    return this.reviews.flaggedList();
  }

  @Patch('admin/reviews/:id')
  @HttpCode(200)
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('content.manage')
  async moderate(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(z.object({ approve: z.boolean() }))) b: { approve: boolean }): Promise<{ ok: true }> {
    await this.reviews.moderate(id, b.approve);
    return { ok: true };
  }
}
