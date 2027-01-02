import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, Roles } from '../../common/decorators';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { AppError } from '../../common/errors';
import { isGlobalAdmin, pageArgs, type AuthUser } from '../../common/types';
import { ActivityService, type ActivityFilter } from './activity.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ROLES = new Set(['GLOBAL_ADMIN', 'ADMIN', 'SUPERVISOR', 'DELIVERY_BOY', 'SELLER', 'WORKER', 'CUSTOMER']);
const METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Everyone's activity trail — the owner's (GLOBAL admin's) view only. Not a permission: ADMIN can't grant it. */
@Controller('admin/activity-logs')
@Roles('ADMIN')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  @Get()
  async list(@Query() q: Record<string, string>, @CurrentUser() u: AuthUser): Promise<PagedResult<unknown>> {
    if (!isGlobalAdmin(u)) throw new AppError('FORBIDDEN');
    const { page, perPage } = pageArgs(q, 50, 100);
    const r = await this.activity.search(parseFilter(q), page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }
}

export function parseFilter(q: Record<string, string | undefined>): ActivityFilter {
  const status = q.status === '2xx' || q.status === '4xx' || q.status === '5xx' ? q.status : undefined;
  const actorId = q.actorId && /^\d{1,12}$/.test(q.actorId) ? Number(q.actorId) : undefined;
  return {
    from: q.from && DATE.test(q.from) ? q.from : undefined,
    to: q.to && DATE.test(q.to) ? q.to : undefined,
    actorId,
    phone: q.phone?.replace(/\D/g, '').slice(-10) || undefined,
    role: q.role && ROLES.has(q.role) ? q.role : undefined,
    method: q.method && METHODS.has(q.method) ? q.method : undefined,
    route: q.route?.trim().slice(0, 80) || undefined,
    status,
  };
}
