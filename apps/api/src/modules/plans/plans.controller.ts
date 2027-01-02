import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { notFound } from '../../common/errors';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { PlanChangesService } from './plan-changes.service';
import { PlansService } from './plans.service';

const SubNo = z.string().regex(/^SUB-\d{8}-\d{4,}$/);
const PlanSchema = z.object({
  nameHi: z.string().trim().min(2).max(120),
  nameEn: z.string().trim().max(120).nullable().optional(),
  descriptionHi: z.string().trim().max(500).nullable().optional(),
  descriptionEn: z.string().trim().max(500).nullable().optional(),
  period: z.enum(['WEEKLY', 'MONTHLY']),
  days: z.number().int().min(1).max(62),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  items: z.array(z.object({ productId: z.number().int().positive(), quantity: z.number().int().min(1).max(50) })).max(40),
});
const ChangeNo = z.string().regex(/^PC-\d{8}-\d{4,}$/);
/** the customer's own list: each item once, 1–50 of it */
const OwnItems = z
  .array(z.object({ productId: z.number().int().positive(), quantity: z.number().int().min(1).max(50) }).strict())
  .min(1)
  .max(40)
  .refine((x) => new Set(x.map((i) => i.productId)).size === x.length, 'each item once');
const ChangeSchema = z.object({ items: OwnItems, settle: z.enum(['NONE', 'WALLET', 'ONLINE', 'FEWER']), extra: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/) }).strict();
const SubscribeSchema = z.object({
  addressId: z.number().int().positive(),
  slot: z.enum(['MORNING', 'EVENING']),
  everyDays: z.number().int().min(1).max(7),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  items: OwnItems.optional(),
});
const CancelSchema = z.object({ reason: z.string().trim().min(2).max(255) });
const RefundSchema = z.object({ method: z.enum(['WALLET', 'MANUAL']), reference: z.string().trim().max(120).optional() });

const no = (v: string): string => {
  if (!SubNo.safeParse(v).success) throw notFound();
  return v;
};

/** v2 P5d — weekly / monthly plans: public list, the customer's own plans, admin plans + refunds. */
@Controller()
export class PlansController {
  constructor(
    private readonly plans: PlansService,
    private readonly changes: PlanChangesService,
  ) {}

  @Public()
  @Get('plans')
  list(): Promise<unknown> {
    return this.plans.publicPlans();
  }

  /** C180 — what can be added to a plan (search) */
  @Public()
  @Get('plans/goods')
  @RateLimit({ bucket: 'plan_goods', by: 'ip', limit: 120, windowSec: 60 })
  goods(@Query('q') q?: string): Promise<unknown> {
    return this.plans.publicGoods(String(q ?? '').slice(0, 60));
  }

  @Post('plans/:id/subscribe')
  @RateLimit({ bucket: 'plan_subscribe', by: 'user', limit: 10, windowSec: 3600 })
  subscribe(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(SubscribeSchema)) b: z.infer<typeof SubscribeSchema>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.plans.subscribe(u.id, id, b);
  }

  @Get('users/me/plans')
  mine(@CurrentUser() u: AuthUser): Promise<unknown> {
    return this.plans.mine(u.id);
  }

  @Get('users/me/plans/:subNo')
  detail(@Param('subNo') s: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.plans.detail(u.id, no(s));
  }

  @Post('users/me/plans/:subNo/pay')
  @HttpCode(200)
  @RateLimit({ bucket: 'gateway_session', by: 'user', limit: 20, windowSec: 3600 })
  pay(@Param('subNo') s: string, @CurrentUser() u: AuthUser, @Query('client') client?: string): Promise<unknown> {
    return this.plans.pay(u.id, no(s), client === 'app' ? 'app' : 'web');
  }

  @Post('users/me/plans/:subNo/check')
  @HttpCode(200)
  @RateLimit({ bucket: 'gateway_check', by: 'user', limit: 30, windowSec: 600 })
  async check(@Param('subNo') s: string, @CurrentUser() u: AuthUser): Promise<unknown> {
    await this.changes.check(u.id, no(s));
    return this.plans.check(u.id, no(s));
  }

  @Post('users/me/plans/:subNo/items/quote')
  @HttpCode(200)
  @RateLimit({ bucket: 'plan_quote', by: 'user', limit: 120, windowSec: 60 })
  quote(@Param('subNo') s: string, @Body(new ZodPipe(z.object({ items: OwnItems }).strict())) b: { items: z.infer<typeof OwnItems> }, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.changes.quote(u.id, no(s), b.items);
  }

  @Post('users/me/plans/:subNo/items')
  @HttpCode(200)
  @RateLimit({ bucket: 'plan_change', by: 'user', limit: 30, windowSec: 3600 })
  change(@Param('subNo') s: string, @Body(new ZodPipe(ChangeSchema)) b: z.infer<typeof ChangeSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.changes.change(u, no(s), b, clientIp(req));
  }

  @Post('users/me/plan-changes/:number/pay')
  @HttpCode(200)
  @RateLimit({ bucket: 'gateway_session', by: 'user', limit: 20, windowSec: 3600 })
  payChange(@Param('number') n: string, @CurrentUser() u: AuthUser, @Query('client') client?: string): Promise<unknown> {
    if (!ChangeNo.safeParse(n).success) throw notFound();
    return this.changes.pay(u.id, n, client === 'app' ? 'app' : 'web');
  }

  @Post('users/me/plans/:subNo/cancel')
  @HttpCode(200)
  cancelMine(@Param('subNo') s: string, @Body(new ZodPipe(CancelSchema)) b: { reason: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.plans.cancel(no(s), b.reason, u, clientIp(req), true);
  }

  // ── admin ──
  @Get('admin/plans')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('products.manage')
  adminPlans(): Promise<unknown> {
    return this.plans.listPlans(false);
  }

  @Post('admin/plans')
  @Roles('ADMIN')
  @RequirePermission('products.manage')
  create(@Body(new ZodPipe(PlanSchema)) b: z.infer<typeof PlanSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.plans.savePlan(null, b, u, clientIp(req));
  }

  @Patch('admin/plans/:id')
  @Roles('ADMIN')
  @RequirePermission('products.manage')
  update(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(PlanSchema)) b: z.infer<typeof PlanSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.plans.savePlan(id, b, u, clientIp(req));
  }

  @Get('admin/subscriptions')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('orders.view_all')
  async subs(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const status = ['PENDING_PAYMENT', 'ACTIVE', 'CANCELLED', 'COMPLETED', 'EXPIRED'].includes(q.status ?? '') ? q.status : undefined;
    const r = await this.plans.adminList({ status, refund: q.refund === '1', page, perPage });
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Get('admin/subscriptions/:subNo')
  @Roles('ADMIN', 'SUPERVISOR')
  @RequirePermission('orders.view_all')
  adminDetail(@Param('subNo') s: string): Promise<unknown> {
    return this.plans.adminDetail(no(s));
  }

  @Post('admin/subscriptions/:subNo/cancel')
  @HttpCode(200)
  @Roles('ADMIN')
  @RequirePermission('orders.cancel')
  adminCancel(@Param('subNo') s: string, @Body(new ZodPipe(CancelSchema)) b: { reason: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.plans.cancel(no(s), b.reason, u, clientIp(req), false);
  }

  @Post('admin/subscriptions/:subNo/refund')
  @HttpCode(200)
  @Roles('ADMIN')
  @RequirePermission('payments.refund')
  refund(@Param('subNo') s: string, @Body(new ZodPipe(RefundSchema)) b: z.infer<typeof RefundSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.plans.refund(no(s), b, u, clientIp(req));
  }
}
