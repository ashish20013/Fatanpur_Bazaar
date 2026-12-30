import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { ENV, type Env } from '../../config/config.module';
import { AppError } from '../../common/errors';
import { Log } from '../../common/logger';
import { clientIp, isGlobalAdmin, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { istDate } from '../../common/utils/time';
import { SettingError, SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { AdminService } from './admin.service';
import { AnalyticsService, BREAKDOWNS, toCsv, type Breakdown } from './analytics.service';
import { MapsService } from '../location/maps.service';
import { PeopleService } from '../people/people.service';
import { NotificationService } from '../notifications/notification.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

@Controller('admin')
@Roles('ADMIN', 'SUPERVISOR')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly analytics: AnalyticsService,
    private readonly audit: AuditService,
    private readonly people: PeopleService,
  ) {}

  /** P4b — from/to (IST dates), default last 30 days, at most 366 days. */
  private range(from?: string, to?: string): { from: string; to: string } {
    const f = from ?? istDate(new Date(Date.now() - 30 * 86400_000));
    const t = to ?? istDate();
    if (!DATE.test(f) || !DATE.test(t) || f > t || (Date.parse(t) - Date.parse(f)) / 86400_000 > 366) throw new BadRequestException();
    return { from: f, to: t };
  }
  private allowed(u: AuthUser, perm: string): boolean {
    return isGlobalAdmin(u) || u.permissions.has(perm as never);
  }

  /** P4b — sales by product / seller / village / rider / customer / hour / day. */
  @Get('reports/breakdown')
  @RequirePermission('reports.view')
  breakdown(@Query('by') by: string, @Query('from') from: string | undefined, @Query('to') to: string | undefined, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!BREAKDOWNS.includes(by as Breakdown)) throw new BadRequestException();
    if (by === 'customer' && !this.allowed(u, 'customers.view')) throw new AppError('FORBIDDEN');
    const r = this.range(from, to);
    return this.analytics.breakdown(by as Breakdown, r.from, r.to);
  }

  /** P4b — finance dashboard (money in / back / waiting). */
  @Get('reports/finance')
  @RequirePermission('payments.view')
  finance(@Query('from') from: string | undefined, @Query('to') to: string | undefined): Promise<unknown> {
    const r = this.range(from, to);
    return this.analytics.finance(r.from, r.to);
  }

  /** P4b — CSV export (Excel opens it in Hindi). Every export is in the activity log. */
  @Get('reports/export')
  @RequirePermission('reports.view')
  @RateLimit({ bucket: 'report_export', by: 'user', limit: 60, windowSec: 3600 })
  async export(
    @Query('kind') kind: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @CurrentUser() u: AuthUser,
    @Req() req: AppRequest,
    @Res() res: Response,
  ): Promise<void> {
    const r = this.range(from, to);
    let csv: string;
    const by = kind?.startsWith('sales-') ? (kind.slice(6) as Breakdown) : null;
    if (by && BREAKDOWNS.includes(by)) {
      if (by === 'customer' && !this.allowed(u, 'customers.view')) throw new AppError('FORBIDDEN');
      const b = await this.analytics.breakdown(by, r.from, r.to);
      const extra = by === 'rider' ? ['rider_earning', 'cod_collected'] : by === 'customer' ? ['phone_last4'] : [];
      csv = toCsv(
        [by, 'orders', 'qty', 'amount', ...extra],
        b.rows.map((x) => [x.label, x.orders, x.qty, x.amount, ...(by === 'rider' ? [x.extra?.earning ?? null, x.extra?.cod ?? null] : by === 'customer' ? [x.extra?.last4 ?? null] : [])] as (string | number | null)[]),
      );
    } else if (kind === 'finance-daily') {
      if (!this.allowed(u, 'payments.view')) throw new AppError('FORBIDDEN');
      const f = await this.analytics.finance(r.from, r.to);
      csv = toCsv(['date', 'cod', 'online_gateway', 'upi_direct', 'refunds'], f.byDay.map((d) => [d.date, d.COD, d.GATEWAY, d.UPI, d.refunds]));
    } else {
      throw new BadRequestException();
    }
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'report.export', entityType: 'report', entityId: kind, after: r, ip: clientIp(req) });
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="fatanpur-${kind}-${r.from}-${r.to}.csv"`);
    res.setHeader('cache-control', 'private, no-store');
    res.status(200).end(csv);
  }

  @Get('dashboard')
  @RequirePermission('reports.view')
  dashboard(): Promise<unknown> {
    return this.admin.dashboard();
  }

  @Get('reports/sales')
  @RequirePermission('reports.view')
  sales(
    @Query('from') from = istDate(new Date(Date.now() - 30 * 86400_000)),
    @Query('to') to = istDate(),
  ): Promise<unknown> {
    if (!DATE.test(from) || !DATE.test(to)) throw new BadRequestException();
    return this.admin.salesReport(from, to);
  }

  @Get('customers')
  @RequirePermission('customers.view')
  async customers(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const r = await this.admin.customers(q.q?.slice(0, 40), page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Patch('customers/:id/status')
  @HttpCode(200)
  @RequirePermission('customers.manage')
  async customerStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body(
      new ZodPipe(
        z.object({ status: z.enum(['ACTIVE', 'DISABLED']), reason: z.string().max(255).optional() }),
      ),
    )
    b: { status: 'ACTIVE' | 'DISABLED'; reason?: string },
    @CurrentUser() u: AuthUser,
    @Req() req: AppRequest,
  ): Promise<{ ok: true }> {
    if (b.status === 'DISABLED') await this.people.block(id, b.reason?.trim() || 'बंद किया गया', u, clientIp(req));
    else await this.people.unblock(id, u, clientIp(req));
    return { ok: true };
  }

  @Get('audit-logs')
  @RequirePermission('audit.view')
  async auditLogs(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 50, 100);
    const r = await this.admin.auditLogs(
      {
        action: q.action?.slice(0, 60),
        entity: q.entity?.slice(0, 40),
        entityId: q.entityId?.slice(0, 40),
        actorId: q.actorId && /^\d{1,12}$/.test(q.actorId) ? Number(q.actorId) : undefined,
        from: q.from && DATE.test(q.from) ? q.from : undefined,
        to: q.to && DATE.test(q.to) ? q.to : undefined,
        phone: q.phone?.replace(/\D/g, '').slice(-10) || undefined,
        role: q.role && /^[A-Z_]{4,20}$/.test(q.role) ? q.role : undefined,
      },
      page,
      perPage,
    );
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Get('areas/flagged')
  @RequirePermission('service_area.view')
  flagged(): Promise<unknown> {
    return this.admin.flaggedAreas();
  }
  @Post('areas/flagged/:addressId/reviewed')
  @HttpCode(200)
  @RequirePermission('villages.manage')
  async reviewed(
    @Param('addressId', ParseIntPipe) id: number,
    @CurrentUser() u: AuthUser,
  ): Promise<{ ok: true }> {
    await this.admin.reviewFlag(id, u.id);
    return { ok: true };
  }
}

/**
 * Settings are ADMIN-only at the ROLE layer: even a SUPERVISOR who somehow holds settings.manage
 * gets 403 (RBAC-07) — and resolvePermissions strips admin-only codes anyway.
 */
@Controller('admin/settings')
@Roles('ADMIN')
@RequirePermission('settings.manage')
export class AdminSettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly maps: MapsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * v2 P2.6 (MASTER §5.2) — integrations at a glance: is it set, where from (panel / .env), in use yet.
   * Never a value, never a part of a key — only set / not set.
   */
  @Get('integrations')
  async integrations(): Promise<unknown> {
    const s = this.settings;
    const push = await this.notify.pushConfig();
    const tile = await s.str('map_tile_url', '');
    const map = await this.maps.now();
    const host = (() => {
      try {
        return new URL(tile.replace(/\{[xyz]\}/g, '0')).host;
      } catch {
        return '';
      }
    })();
    const otpDriver = this.env.SMS_DRIVER; // what login really uses; the settings row is locked and never read
    return [
      { key: 'otp', status: otpDriver !== 'null' ? 'ON' : 'OFF', source: 'env', detail: otpDriver !== 'null' ? otpDriver : '', editable: false },
      {
        key: 'cashfree',
        status: (await s.hasSecret('cashfree_secret_key')) && (await s.str('cashfree_app_id', '')) ? ((await s.bool('gateway_enabled')) ? 'ON' : 'SET') : 'NOT_SET',
        source: 'panel',
        detail: await s.str('cashfree_mode', 'TEST'),
        editable: true,
      },
      { key: 'fcm', status: push.fcm ? 'SET' : 'NOT_SET', source: push.source.fcm, detail: null, editable: true },
      { key: 'webpush', status: push.vapidPublic && push.vapidPrivate ? 'SET' : 'NOT_SET', source: push.source.webpush, detail: null, editable: true },
      { key: 'maps', status: map.mode === 'GOOGLE' ? 'ON' : tile ? 'SET' : 'NOT_SET', source: 'panel', detail: map.mode === 'GOOGLE' ? 'Google' : host || null, editable: true },
      { key: 'smtp', status: (await s.str('smtp_host', '')) && (await s.hasSecret('smtp_password')) ? 'SET' : 'NOT_SET', source: 'panel', detail: null, editable: true },
      { key: 'turn', status: (await s.str('turn_url', '')) && (await s.hasSecret('turn_secret')) ? 'SET' : 'NOT_SET', source: 'panel', detail: null, editable: true },
      { key: 'settings_key', status: process.env.SETTINGS_ENC_KEY ? 'SET' : 'NOT_SET', source: 'env', detail: process.env.SETTINGS_ENC_KEY ? 'v2' : 'v1 (APP_SECRET)', editable: false },
    ];
  }

  @Get()
  async all(): Promise<unknown> {
    // `locked` and `secret` travel with each row so the panel can render a read-only field or a
    // write-only one instead of offering a control whose save will be refused. Both refusals live
    // in the service — these flags only let the screen tell the truth about what can be changed.
    // Secret values are already replaced with dots by the time they get here.
    return this.settings.adminRows();
  }

  @Put()
  async update(
    // `confirm: true` = the person said "yes" to the risky keys in this save (v2 P2.6; checked in the service)
    @Body(new ZodPipe(z.object({ changes: z.record(z.string().max(80), z.string().max(20000)), confirm: z.boolean().optional() })))
    b: { changes: Record<string, string>; confirm?: boolean },
    @CurrentUser() u: AuthUser,
    @Req() req: AppRequest,
  ): Promise<unknown> {
    try {
      const r = await this.settings.update(b.changes, u.id, isGlobalAdmin(u), b.confirm === true);
      if (!Object.keys(r.after).length) return { ok: true, changed: [] };
      await this.audit.log({
        actorId: u.id,
        actorRole: u.role,
        action: 'settings.change',
        entityType: 'settings',
        entityId: Object.keys(b.changes).join(',').slice(0, 40),
        before: r.before,
        after: r.after,
        ip: clientIp(req),
      });
      return { ok: true, changed: Object.keys(r.after) };
    } catch (e) {
      /*
       * Our own validation messages are written for the shopkeeper and go back to him. Anything
       * else — a driver error, a dropped connection — is logged and answered generically, because
       * `ER_DATA_TOO_LONG for column 'value'` tells him nothing he can act on and a connection
       * failure's text carries the database host and port into an HTTP response.
       */
      if (e instanceof AppError) throw e; // already a user-facing answer (e.g. 403 global-admin-only)
      if (e instanceof SettingError) throw new AppError('BUSINESS_RULE', { reason: `सेटिंग सही नहीं: ${e.message}` });
      Log.error('settings.update_failed', { err: String(e), keys: Object.keys(b.changes).join(',') });
      throw new AppError('BUSINESS_RULE', { reason: 'सेटिंग सहेजी नहीं जा सकी — थोड़ी देर बाद दोबारा कोशिश करें', reasonEn: 'The setting could not be saved — please try again' });
    }
  }
}
