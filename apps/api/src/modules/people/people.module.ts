import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import type { AccountActionResult, BlockedNumber, PersonRow, Role } from '@fb/shared-types';
import { CurrentUser, RateLimit, RequireAnyPermission, RequirePermission, Roles } from '../../common/decorators';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { AuthModule } from '../auth/auth.module';
import { DeliveryModule } from '../delivery/delivery.module';
import { MedicalModule } from '../medical/medical.module';
import { RidesModule } from '../rides/rides.module';
import { TrackingModule } from '../tracking/tracking.module';
import { UsersModule } from '../users/users.module';
import { WorkersModule } from '../workers/workers.module';
import { emailField } from '../mail/mail.controller';
import { PeopleService } from './people.service';

const ROLES = ['CUSTOMER', 'ADMIN', 'SUPERVISOR', 'DELIVERY_BOY', 'SELLER', 'WORKER', 'DOCTOR'] as const satisfies readonly Role[];
const reason = z.string().trim().min(3, 'वजह लिखें').max(255);
const BlockSchema = z.object({ reason });
const RemoveSchema = z.object({ reason, blockNumber: z.boolean().default(false), confirm: z.literal('REMOVE') });
const EmailSchema = z.object({ email: emailField });
const ListSchema = z.object({ q: z.string().trim().max(160).optional(), role: z.enum(ROLES).optional(), status: z.enum(['ACTIVE', 'DISABLED']).optional() });

/** C267 — everybody with an account, in one list. Which of them this admin may touch is decided per person in the service. */
@Controller('admin/people')
@Roles('ADMIN', 'SUPERVISOR')
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get()
  @RequireAnyPermission('customers.view', 'staff.view')
  async list(@Query() q: Record<string, string>, @CurrentUser() u: AuthUser): Promise<PagedResult<PersonRow>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const f = new ZodPipe(ListSchema).transform({ q: q.q || undefined, role: q.role || undefined, status: q.status || undefined });
    const r = await this.people.list({ ...f, page, perPage }, u);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Get('blocked-numbers')
  @RequirePermission('accounts.remove')
  numbers(): Promise<BlockedNumber[]> {
    return this.people.blockedNumbers();
  }

  @Delete('blocked-numbers/:id')
  @RequirePermission('accounts.remove')
  async free(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.people.freeNumber(id, u, clientIp(req));
    return { ok: true };
  }

  @Post(':id/block')
  @HttpCode(200)
  @RequireAnyPermission('customers.manage', 'staff.manage', 'staff.manage_riders')
  block(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(BlockSchema)) b: z.infer<typeof BlockSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<AccountActionResult> {
    return this.people.block(id, b.reason, u, clientIp(req));
  }

  @Post(':id/unblock')
  @HttpCode(200)
  @RequireAnyPermission('customers.manage', 'staff.manage', 'staff.manage_riders')
  unblock(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<AccountActionResult> {
    return this.people.unblock(id, u, clientIp(req));
  }

  @Post(':id/email')
  @HttpCode(200)
  @RequirePermission('accounts.link_email')
  @RateLimit({ bucket: 'account-email', by: 'user', limit: 60, windowSec: 3600 })
  async email(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(EmailSchema)) b: z.infer<typeof EmailSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.people.setEmail(id, b.email, u, clientIp(req));
    return { ok: true };
  }

  @Delete(':id/email')
  @RequirePermission('accounts.link_email')
  async noEmail(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.people.setEmail(id, null, u, clientIp(req));
    return { ok: true };
  }

  @Post(':id/remove')
  @HttpCode(200)
  @RequirePermission('accounts.remove')
  @RateLimit({ bucket: 'account-remove', by: 'user', limit: 30, windowSec: 3600 })
  remove(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(RemoveSchema)) b: z.infer<typeof RemoveSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<AccountActionResult> {
    return this.people.remove(id, b, u, clientIp(req));
  }
}

@Module({
  imports: [AuthModule, DeliveryModule, MedicalModule, RidesModule, TrackingModule, UsersModule, WorkersModule],
  controllers: [PeopleController],
  providers: [PeopleService],
  exports: [PeopleService],
})
export class PeopleModule {}
