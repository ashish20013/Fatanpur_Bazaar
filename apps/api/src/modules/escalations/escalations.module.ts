import { Controller, Get, Global, Module, Query } from '@nestjs/common';
import { RequirePermission, Roles } from '../../common/decorators';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { pageArgs } from '../../common/types';
import { ESCALATION_KINDS, EscalationsService, type EscalationKind } from './escalations.service';
import { RingsService } from './rings.service';

/** v2 P9c (C155) — escalation record + chart for ops (admin, supervisor with orders.view). */
@Controller('admin/escalations')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('orders.view')
export class EscalationsController {
  constructor(private readonly esc: EscalationsService) {}

  @Get('stats')
  stats(@Query('days') days?: string): Promise<unknown> {
    const d = Math.min(90, Math.max(7, Number(days) || 14));
    return this.esc.stats(d);
  }

  @Get()
  async list(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const kind = ESCALATION_KINDS.includes(q.kind as EscalationKind) ? (q.kind as EscalationKind) : undefined;
    const r = await this.esc.list(q.open === '1', kind, page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }
}

@Global()
@Module({ controllers: [EscalationsController], providers: [EscalationsService, RingsService], exports: [EscalationsService, RingsService] })
export class EscalationsModule {}
