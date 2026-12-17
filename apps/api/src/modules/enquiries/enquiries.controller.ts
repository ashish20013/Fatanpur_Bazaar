import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { EnquiriesService } from './enquiries.service';

const EnquirySchema = z.object({
  productId: z.number().int().positive().nullable().optional(),
  name: z.string().trim().max(80).nullable().optional(),
  village: z.string().trim().max(80).nullable().optional(),
  message: z.string().trim().min(3).max(500),
});
const EnquiryPatchSchema = z.object({ status: z.enum(['NEW', 'IN_PROGRESS', 'DONE']).optional(), staffNote: z.string().trim().max(500).nullable().optional() });

@Controller()
export class EnquiriesController {
  constructor(private readonly enquiries: EnquiriesService) {}

  /** Logged-in only: the number comes from the account, never from the form. */
  @Post('enquiries')
  @RateLimit({ bucket: 'enquiry', by: 'user', limit: 5, windowSec: 3600 })
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(EnquirySchema)) b: z.infer<typeof EnquirySchema>, @Req() req: AppRequest): Promise<unknown> {
    return this.enquiries.create(u, b, clientIp(req));
  }

  @Get('admin/enquiries')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('customers.view')
  async list(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const r = await this.enquiries.list({ status: q.status, page, perPage });
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Patch('admin/enquiries/:id')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('customers.view')
  update(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(EnquiryPatchSchema)) b: z.infer<typeof EnquiryPatchSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.enquiries.update(id, b, u, clientIp(req));
  }
}
