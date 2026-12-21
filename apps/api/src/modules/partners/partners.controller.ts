import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { PartnersService } from './partners.service';
import { ApplySchema, DecisionSchema, ListQuerySchema, OwnerSchema, RejectSchema, type ApplyDto } from './partners.schemas';

/**
 * Customer side — apply, see, withdraw. CUSTOMER only: a seller/worker/rider/staff has nothing to
 * apply for, and the service says so in words rather than a bare 403.
 */
@Controller('partners/applications')
@Roles('CUSTOMER')
export class PartnerApplyController {
  constructor(private readonly partners: PartnersService) {}

  @Post()
  @RateLimit({ bucket: 'partner:apply', by: 'user', limit: 5, windowSec: 86_400 })
  apply(@Body(new ZodPipe(ApplySchema)) dto: ApplyDto, @CurrentUser() user: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.partners.apply(user, dto, clientIp(req));
  }

  @Get('mine')
  mine(@CurrentUser() user: AuthUser): Promise<unknown> {
    return this.partners.mine(user);
  }

  @Patch(':id/withdraw')
  async withdraw(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser): Promise<{ ok: true }> {
    await this.partners.withdraw(user, id);
    return { ok: true };
  }
}

/** Admin side. ADMIN role (global admin, or a scoped admin the owner gave `partners.review`). */
@Controller('admin/partners')
@Roles('ADMIN')
export class PartnerAdminController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  @RequirePermission('partners.review')
  list(@Query(new ZodPipe(ListQuerySchema)) q: z.infer<typeof ListQuerySchema>): Promise<unknown> {
    return this.partners.list(q.status, q.page);
  }

  @Post(':id/approve')
  @RequirePermission('partners.review')
  async approve(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(DecisionSchema)) b: z.infer<typeof DecisionSchema>, @CurrentUser() actor: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.partners.approve(id, actor, b.note, clientIp(req), b.sellerId);
    return { ok: true };
  }

  @Post(':id/reject')
  @RequirePermission('partners.review')
  async reject(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(RejectSchema)) b: z.infer<typeof RejectSchema>, @CurrentUser() actor: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.partners.reject(id, actor, b.note, clientIp(req));
    return { ok: true };
  }
}

/** v2 P7c — which login runs a shop. A role change, so the same permission as approving an application. */
@Controller('admin/sellers')
@Roles('ADMIN')
@RequirePermission('partners.review')
export class SellerOwnerController {
  constructor(private readonly partners: PartnersService) {}

  @Put(':id/owner')
  @HttpCode(200)
  link(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(OwnerSchema)) b: z.infer<typeof OwnerSchema>, @CurrentUser() actor: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.partners.linkOwner(id, b.phone, actor, clientIp(req));
  }

  @Delete(':id/owner')
  async unlink(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.partners.unlinkOwner(id, actor, clientIp(req));
    return { ok: true };
  }
}
