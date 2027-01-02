import { Body, Controller, Get, HttpCode, Inject, Injectable, Module, Param, Patch, Post, Req } from '@nestjs/common';
import type { Knex } from 'knex';
import { z } from 'zod';
import { doorOpen, type PartnerCard } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { fromApp } from '../../common/client';
import { CurrentUser, Public, Roles } from '../../common/decorators';
import { AppError, notFound } from '../../common/errors';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, isGlobalAdmin, type AppRequest, type AuthUser } from '../../common/types';
import { writesPhone } from '../../common/utils/phone';
import { AuditService } from '../audit/audit.service';
import { CareCentresModule } from '../care/care-centres.module';
import { CareService } from '../care/care.service';
import { ShopsService } from '../catalog/shops.service';
import { DoctorsModule } from '../doctors/doctors.module';
import { DoctorsService } from '../doctors/doctors.service';
import { MedicalModule } from '../medical/medical.module';
import { MedicalService } from '../medical/medical.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';
import { WorkModule } from '../work/work.module';
import { WorkService } from '../work/work.service';

/** What the owner may put right or take away for its seller: where it lives and what its columns are called. */
const LISTED = {
  MED_ITEM: { table: 'med_items', name: 'name', about: 'salt', owner: 'seller_id', gone: { status: 'REMOVED' }, panel: '/seller/dawa' },
  CARE_SERVICE: { table: 'care_services', name: 'name', about: 'detail', owner: 'seller_id', gone: { is_removed: 1 }, panel: '/seller/jaanch' },
  WORK_AD: { table: 'work_ads', name: 'title', about: 'about', owner: 'worker_id', gone: { archived_at: 'NOW' }, panel: '/worker' },
} as const;
const Of = z.object({ subject: z.enum(['MED_ITEM', 'CARE_SERVICE', 'WORK_AD']), id: z.coerce.number().int().positive() });
const Edit = z
  .object({ name: z.string().trim().min(2).max(120).optional(), about: z.string().trim().max(300).optional(), price: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/).refine((v) => Number(v) > 0).optional(), stockQty: z.number().int().min(0).max(100_000).optional(), rxRequired: z.boolean().optional() })
  .strict();
const Reason = z.object({ reason: z.string().trim().min(3).max(200) }).strict();
type Subject = z.infer<typeof Of>['subject'];

@Injectable()
export class DirectoryService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(CACHE) private readonly cache: ICacheProvider,
    private readonly settings: SettingsService,
    private readonly shops: ShopsService,
    private readonly medical: MedicalService,
    private readonly care: CareService,
    private readonly work: WorkService,
    private readonly doctors: DoctorsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
  ) {}

  /**
   * C313 — everybody who sells or works here, for the "our shops" line: each one from the list customers already see, so whoever
   * is stopped, unverified or behind a switched-off feature is not in it, and an accepted one is in it by itself.
   */
  partners(): Promise<PartnerCard[]> {
    const app = fromApp();
    return this.cache.wrap(`catalog:partners:${app ? 'app' : 'web'}`, 2 * 60_000, async () => {
      const on = await this.settings.publicSettings();
      const some = async (open: boolean, get: () => Promise<PartnerCard[]>): Promise<PartnerCard[]> => (open ? get().catch(() => []) : []);
      const plain = (kind: PartnerCard['kind'], name: string, href: string): PartnerCard => ({ kind, name, nameHi: null, href });
      const lists = await Promise.all([
        this.shops.publicList().then((l) => l.map((s): PartnerCard => ({ kind: 'SHOP', name: s.name, nameHi: s.nameHi, href: `/dukan/${s.slug}` }))),
        some(doorOpen('medstore', on, app), async () => (await this.medical.stores()).map((s) => plain('MEDICAL', s.name, `/medical?store=${s.id}`))),
        some(doorOpen('labs', on, app), async () => (await this.care.centres({ group: 'LAB' })).map((c) => plain('CARE', c.name, '/jaanch'))),
        some(doorOpen('hospital', on, app), async () => (await this.care.centres({ group: 'HOSPITAL' })).map((c) => plain('CARE', c.name, `/hospital/${c.id}`))),
        some(doorOpen('doctor', on, app), async () => ((await this.doctors.list(undefined)) as { id: number; name: string }[]).map((d) => plain('DOCTOR', d.name, `/doctors/${d.id}`))),
        some(doorOpen('work_booking', on, app), () => this.work.people()),
      ]);
      return lists.flat().slice(0, 120);
    });
  }

  private async find(subject: Subject, id: number): Promise<{ row: Record<string, unknown>; userId: number | null }> {
    const l = LISTED[subject];
    const row = (await this.db(l.table).where({ id }).first()) as Record<string, unknown> | undefined;
    if (!row || row.status === 'REMOVED' || Number(row.is_removed ?? 0) === 1 || row.archived_at) throw notFound();
    const userId = subject === 'WORK_AD' ? Number(row.worker_id) : (((await this.db('sellers').where({ id: row.seller_id }).first('user_id')) as { user_id: number | null } | undefined)?.user_id ?? null);
    return { row, userId };
  }

  /** C314 — the owner corrects somebody's medicine, test or job. Its seller hears what was changed. */
  async edit(subject: Subject, id: number, b: z.infer<typeof Edit>, actor: AuthUser, ip: string): Promise<void> {
    const l = LISTED[subject];
    const { row, userId } = await this.find(subject, id);
    const words = [b.name ?? '', b.about ?? ''];
    if (writesPhone(words.join(' '))) throw new AppError('BUSINESS_RULE', { reason: 'मोबाइल नंबर न लिखें', reasonEn: 'Do not write a phone number' });
    if (subject === 'MED_ITEM') await this.medical.assertAllowed(words.filter(Boolean));
    if (subject === 'CARE_SERVICE') await this.care.assertAllowed(words.join(' '));
    const patch: Record<string, unknown> = {};
    if (b.name !== undefined) patch[l.name] = b.name;
    if (b.about !== undefined && (b.about || subject !== 'MED_ITEM')) patch[l.about] = b.about || null;
    if (b.price !== undefined) Object.assign(patch, { price: b.price }, subject === 'WORK_AD' ? { price_mode: 'FIXED' } : {});
    if (subject === 'MED_ITEM' && b.stockQty !== undefined) patch.stock_qty = b.stockQty;
    if (subject !== 'WORK_AD' && b.rxRequired !== undefined) patch.rx_required = b.rxRequired ? 1 : 0;
    if (!Object.keys(patch).length) return;
    await this.db(l.table).where({ id }).update(patch);
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, row[k]]));
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'listed.edit', entityType: subject.toLowerCase(), entityId: id, before, after: patch, ip });
    await this.tell(userId, 'एडमिन ने आपकी सूची में बदलाव किया', `${String(patch[l.name] ?? row[l.name])}${b.price !== undefined && Number(b.price) !== Number(row.price) ? `: दाम ₹${b.price}` : ''}`, l.panel);
  }

  async remove(subject: Subject, id: number, reason: string, actor: AuthUser, ip: string): Promise<void> {
    const l = LISTED[subject];
    const { row, userId } = await this.find(subject, id);
    await this.db(l.table).where({ id }).update(subject === 'WORK_AD' ? { archived_at: this.db.fn.now() } : l.gone);
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'listed.remove', entityType: subject.toLowerCase(), entityId: id, before: { name: row[l.name], price: row.price }, reason, ip });
    await this.tell(userId, 'एडमिन ने इसे आपकी सूची से हटाया', `${String(row[l.name])}: ${reason}`, l.panel);
  }

  private async tell(userId: number | null, title: string, body: string, linkUrl: string): Promise<void> {
    if (userId) await this.notify.send({ userId: Number(userId), type: 'listed.changed', title, body, linkUrl, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
  }
}

@Controller()
export class DirectoryController {
  constructor(private readonly dir: DirectoryService) {}

  @Public()
  @Get('catalog/partners')
  partners(): Promise<PartnerCard[]> {
    return this.dir.partners();
  }

  /** The owner alone: a seller's list is his own, and what is asked of the staff is to approve or stop. */
  private static owner(u: AuthUser): void {
    if (!isGlobalAdmin(u)) throw new AppError('FORBIDDEN');
  }
  @Patch('admin/listed/:subject/:id')
  @Roles('ADMIN')
  async edit(@Param(new ZodPipe(Of)) p: z.infer<typeof Of>, @Body(new ZodPipe(Edit)) b: z.infer<typeof Edit>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    DirectoryController.owner(u);
    await this.dir.edit(p.subject, p.id, b, u, clientIp(req));
    return { ok: true };
  }
  @Post('admin/listed/:subject/:id/remove')
  @HttpCode(200)
  @Roles('ADMIN')
  async remove(@Param(new ZodPipe(Of)) p: z.infer<typeof Of>, @Body(new ZodPipe(Reason)) b: z.infer<typeof Reason>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    DirectoryController.owner(u);
    await this.dir.remove(p.subject, p.id, b.reason, u, clientIp(req));
    return { ok: true };
  }
}

@Module({ imports: [MedicalModule, CareCentresModule, WorkModule, DoctorsModule], controllers: [DirectoryController], providers: [DirectoryService] })
export class DirectoryModule {}
