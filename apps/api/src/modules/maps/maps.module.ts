import { Body, Controller, Get, HttpCode, Injectable, Logger, Module, Post, Req, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import type { LiveRoute, MapAdminStatus, MapMode, MapOpen } from '@fb/shared-types';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { AppError } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, type AppRequest, type AuthUser } from '../../common/types';
import { inIndia } from '../../common/utils/india';
import { AuditService } from '../audit/audit.service';
import { DeliveryModule } from '../delivery/delivery.module';
import { RiderMapsService } from '../delivery/rider-maps.service';
import { CronService } from '../jobs/cron.service';
import { MapsService } from '../location/maps.service';
import { RoutingService } from '../location/routing.service';
import { MedicalModule } from '../medical/medical.module';
import { MedTripsService } from '../medical/med-trips.service';
import { NotificationService } from '../notifications/notification.service';
import { RidesModule } from '../rides/rides.module';
import { RidesService } from '../rides/rides.service';

const coord = z.number().finite();
const LiveSchema = z
  .object({
    kind: z.enum(['ORDER', 'RIDE', 'MED']),
    no: z.string().regex(/^[A-Z]{2,4}-\d{8}-\d{3,8}$/),
    /** the rider's own phone knows best where he is; ignored from anybody else */
    at: z.object({ lat: coord, lng: coord }).strict().optional(),
  })
  .strict();
const FailSchema = z.object({ what: z.enum(['KEY', 'LOAD']) }).strict();
const RaiseSchema = z.object({ sku: z.enum(['web_map', 'routes']), used: z.number().int().min(0).max(10_000_000) }).strict();

const WHY: Record<string, string> = {
  MONTH: 'इस महीने की मुफ़्त सीमा पूरी होने वाली थी',
  DAY: 'आज की सीमा पूरी हुई',
  GOOGLE_QUOTA: 'Google ने कहा: आज का quota पूरा',
  GOOGLE_DENIED: 'Google ने key नहीं मानी — key और उसकी पाबंदी जाँचें',
  GOOGLE_DOWN: 'Google जवाब नहीं दे रहा',
  SWITCH: 'गिनती सेवा (mapswitch) जवाब नहीं दे रही',
};

/** C253 — tells the owner in time; each thing once a day (or once a month), whatever the number of checks. */
@Injectable()
export class MapsWatch implements OnModuleInit {
  private silent = 0;
  constructor(
    private readonly maps: MapsService,
    private readonly notify: NotificationService,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'maps:watch', schedule: { fast: true }, run: () => this.watch() });
    this.cron.register({ name: 'maps:backup-tile', schedule: { dailyAt: '05:40' }, run: () => this.tile() });
  }

  async watch(): Promise<string> {
    const s = await this.maps.status();
    if (s.reason === 'OFF' || s.reason === 'KEYS') return 'off';
    this.silent = s.reason === 'SWITCH' ? this.silent + 1 : 0;
    const day = new Date().toISOString().slice(0, 10);
    // one unanswered question is not an alarm: the service may just have been restarted
    if (s.reason && s.reason !== 'SWITCH' ? true : this.silent >= 3) await this.tell(`off:${s.reason}:${s.reason === 'MONTH' ? s.monthEnds : day}`, 'नक्शा OpenStreetMap पर चला गया', `${WHY[s.reason!] ?? s.reason}। ग्राहक का काम चल रहा है, कोई बिल नहीं।`);
    for (const u of s.usage) {
      if (!s.reason && u.month >= u.free * 0.8) await this.tell(`80:${u.sku}:${s.monthEnds}`, 'Google Maps: 80% मुफ़्त सीमा इस्तेमाल', `${u.sku === 'web_map' ? 'वेबसाइट का नक्शा' : 'रास्ता'}: ${u.month} / ${u.free}। ${u.monthLimit} पर सब अपने-आप OpenStreetMap पर चला जाएगा।`);
    }
    return s.mode;
  }

  async tile(): Promise<string> {
    if (await this.maps.backupTileOk()) return 'ok';
    await this.tell(`tile:${new Date().toISOString().slice(0, 10)}`, 'दूसरा नक्शा (OpenStreetMap) नहीं खुला', 'आज की जाँच में तस्वीर नहीं आई। Google चालू है तो ग्राहक पर असर नहीं, पर इसे देख लें।');
    return 'FAILED';
  }

  /** A browser could not use the key: this only informs. A stranger must not be able to switch the map off for everybody. */
  async browserFailed(what: 'KEY' | 'LOAD'): Promise<void> {
    if (what === 'KEY' && (await this.maps.now()).mode === 'GOOGLE') await this.tell(`web-key:${new Date().toISOString().slice(0, 10)}`, 'वेबसाइट की Google Maps key नहीं चली', 'किसी ब्राउज़र में Google ने key नहीं मानी (वह OpenStreetMap पर चला गया)। Google Cloud में key का पता (website restriction) जाँचें।');
  }

  private async tell(key: string, title: string, body: string): Promise<void> {
    await this.notify.sendToOwner({ type: 'maps.alert', title, body, linkUrl: '/admin/maps', channels: ['IN_APP', 'PUSH'], dedupeKey: `map:${key}`.slice(0, 120) });
  }
}

@Controller('maps')
export class MapsController {
  constructor(
    private readonly maps: MapsService,
    private readonly routing: RoutingService,
    private readonly orders: RiderMapsService,
    private readonly rides: RidesService,
    private readonly trips: MedTripsService,
    private readonly watch: MapsWatch,
  ) {}

  /** Asked by every open map about once a minute: a cached answer, costs nothing. */
  @Public()
  @Get('state')
  async state(): Promise<{ mode: MapMode }> {
    return { mode: (await this.maps.now()).mode };
  }

  /** A whole village may share one address of its mobile network, hence the wide limit; the counter itself is the real one. */
  @Public()
  @Post('open')
  @HttpCode(200)
  @RateLimit({ bucket: 'map_open', by: 'ip', limit: 300, windowSec: 3600 })
  open(): Promise<MapOpen> {
    return this.maps.open();
  }

  @Public()
  @Post('fail')
  @HttpCode(200)
  @RateLimit({ bucket: 'map_fail', by: 'ip', limit: 10, windowSec: 3600 })
  async fail(@Body(new ZodPipe(FailSchema)) b: z.infer<typeof FailSchema>): Promise<{ ok: true }> {
    await this.watch.browserFailed(b.what);
    return { ok: true };
  }

  /** The road still ahead of the rider, for himself and for the one who waits; anybody else gets 404. Never stored. */
  @Post('live')
  @HttpCode(200)
  @RateLimit({ bucket: 'map_live', by: 'user', limit: 60, windowSec: 3600 })
  async live(@Body(new ZodPipe(LiveSchema)) b: z.infer<typeof LiveSchema>, @CurrentUser() u: AuthUser): Promise<LiveRoute | null> {
    const leg = await (b.kind === 'ORDER' ? this.orders : b.kind === 'RIDE' ? this.rides : this.trips).leg(u, b.no);
    const from = leg.rider && b.at && inIndia(b.at) ? { lat: String(b.at.lat), lng: String(b.at.lng) } : leg.at;
    if (!from || !leg.to || !leg.target) return null;
    return { to: leg.to, route: await this.routing.route(from, leg.target) };
  }
}

@Controller('admin/maps')
@Roles('ADMIN')
@RequirePermission('settings.manage')
export class AdminMapsController {
  private readonly log = new Logger('Maps');
  constructor(
    private readonly maps: MapsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  status(): Promise<MapAdminStatus> {
    return this.maps.status();
  }

  /** Asks Google one counted question with the server's key. */
  @Post('test')
  @HttpCode(200)
  @RateLimit({ bucket: 'map_test', by: 'user', limit: 20, windowSec: 3600 })
  test(@CurrentUser() u: AuthUser): Promise<unknown> {
    this.owner(u);
    return this.maps.test();
  }

  /** After a key was corrected or a limit raised: do not wait, ask Google again now. */
  @Post('resume')
  @HttpCode(200)
  async resume(@CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<MapAdminStatus> {
    this.owner(u);
    await this.maps.resume();
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'maps.resume', entityType: 'settings', entityId: 'maps', ip: clientIp(req) });
    return this.maps.status();
  }

  /** Google's own console shows more than we counted (another site on the same account): our count can only go up. */
  @Post('raise')
  @HttpCode(200)
  async raise(@Body(new ZodPipe(RaiseSchema)) b: z.infer<typeof RaiseSchema>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<MapAdminStatus> {
    this.owner(u);
    await this.maps.raise(b.sku, b.used);
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'maps.raise', entityType: 'settings', entityId: 'maps', after: b, ip: clientIp(req) });
    return this.maps.status();
  }

  private owner(u: AuthUser): void {
    if (!u.isGlobalAdmin) {
      this.log.warn('map control refused: not the owner');
      throw new AppError('FORBIDDEN');
    }
  }
}

@Module({ imports: [DeliveryModule, RidesModule, MedicalModule], controllers: [MapsController, AdminMapsController], providers: [MapsWatch] })
export class MapsModule {}
