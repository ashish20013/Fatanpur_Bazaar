import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ListPhotoView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { openPhoto } from '../../common/utils/image';
import { Log } from '../../common/logger';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
import { isImage, sniffMime } from '../../common/utils/filetype';
import { signToken, verifyToken } from '../../common/utils/hash';
import { uuid } from '../../common/utils/ids';
import { AuditService } from '../audit/audit.service';
import { CronService } from '../jobs/cron.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';

type Row = { id: number; user_id: number; photo_path: string | null; for_bulk: number; status: ListPhotoView['status']; reply_text: string | null; close_reason: string | null; created_at: Date | string; user_name?: string | null };
const TOKEN_TTL_SEC = 600;
const MAX_WAITING = 3;
const NOT_A_PHOTO = (): AppError => new AppError('BUSINESS_RULE', { reason: 'यह फ़ोटो नहीं खुल रही — JPG या PNG फ़ोटो भेजें', reasonEn: 'This photo does not open — send a JPG or PNG photo' });

/**
 * v2 P11e (C170, A46) — a photo of a written list that a phone could not read. Re-encoded (no EXIF, no place), private,
 * opened only by its owner and customer care through a ten-minute link, and deleted after `list_photo_days`. Customer care
 * write the list as text; the customer checks it on the same screen as a typed list — nobody else fills his cart.
 */
@Injectable()
export class ListPhotosService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'list-photos:late', schedule: { everyMinutes: 5 }, run: async () => `${await this.late()} alerts` });
    this.cron.register({ name: 'list-photos:purge', schedule: { dailyAt: '02:45' }, run: async () => `${await this.purge()} deleted` });
  }

  async create(u: AuthUser, photo: Buffer, bulk: boolean): Promise<ListPhotoView> {
    if (!(await this.settings.feature('list_photo')) || !(await this.settings.feature(bulk ? 'bulk_order' : 'list_shopping'))) throw notFound();
    const mime = sniffMime(photo);
    if (!mime || !isImage(mime)) throw NOT_A_PHOTO();
    const out = await openPhoto(photo)
      .rotate()
      .resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 78 })
      .toBuffer()
      .catch(() => {
        throw NOT_A_PHOTO();
      });
    const rel = `private/lists/${u.id}/${uuid()}.jpg`;
    await mkdir(join(this.env.STORAGE_PATH, 'private', 'lists', String(u.id)), { recursive: true, mode: 0o700 });
    await writeFile(join(this.env.STORAGE_PATH, rel), out, { mode: 0o600 });
    let id: number;
    try {
      id = await this.db.transaction(async (trx) => {
        await trx('users').where({ id: u.id }).forUpdate().first('id'); // two taps cannot both pass the count
        const [{ n }] = (await trx('list_photos').where({ user_id: u.id, status: 'NEW' }).count({ n: '*' })) as { n: number }[];
        if (Number(n) >= MAX_WAITING) throw new AppError('BUSINESS_RULE', { reason: 'आपकी 3 फ़ोटो पहले से हमारे पास हैं — उनका जवाब आने दें', reasonEn: 'We already have 3 photos of yours — please wait for the answer' });
        const [x] = await trx('list_photos').insert({ user_id: u.id, photo_path: rel, for_bulk: bulk ? 1 : 0 });
        return Number(x);
      });
    } catch (e) {
      await unlink(join(this.env.STORAGE_PATH, rel)).catch(() => undefined);
      throw e;
    }
    await this.notify
      .sendToPermission('support.manage', { type: 'list_photo.new', title: 'पर्ची की फ़ोटो आई', body: 'ग्राहक की लिस्ट पढ़कर लिख दें', linkUrl: '/admin/list-photos', channels: ['IN_APP', 'PUSH'], dedupeKey: `list_photo:${id}` })
      .catch((e) => Log.warn('list_photo.notify_failed', { err: String(e) }));
    return this.view(await this.row(id), u);
  }

  async mine(u: AuthUser): Promise<ListPhotoView[]> {
    const rows = (await this.db('list_photos').where({ user_id: u.id }).whereRaw('created_at > NOW() - INTERVAL 7 DAY').orderBy('id', 'desc').limit(5)) as Row[];
    return rows.map((r) => this.view(r, u));
  }

  async one(u: AuthUser, id: number): Promise<ListPhotoView> {
    const r = (await this.db('list_photos').where({ id, user_id: u.id }).first()) as Row | undefined;
    if (!r) throw notFound();
    return this.view(r, u);
  }

  // ── customer care (support.manage) ──
  async queue(u: AuthUser, status: ListPhotoView['status']): Promise<ListPhotoView[]> {
    const rows = (await this.db('list_photos as p').join('users as u', 'u.id', 'p.user_id').where('p.status', status).orderBy('p.id', status === 'NEW' ? 'asc' : 'desc').limit(50).select('p.*', 'u.name as user_name')) as Row[];
    return rows.map((r) => ({ ...this.view(r, u), userId: Number(r.user_id), userName: r.user_name ?? null }));
  }

  async reply(id: number, text: string, actor: AuthUser, ip: string): Promise<{ ok: true }> {
    const r = await this.finish(id, { status: 'READY', reply_text: text }, actor, ip);
    await this.tell(r, 'आपकी लिस्ट तैयार है', 'हमने आपकी पर्ची पढ़ ली — सामान देखकर पक्का करें', `${r.for_bulk ? '/bada-order' : '/list'}?photo=${id}`);
    return { ok: true };
  }

  async close(id: number, reason: string, actor: AuthUser, ip: string): Promise<{ ok: true }> {
    const r = await this.finish(id, { status: 'CLOSED', close_reason: reason }, actor, ip);
    await this.tell(r, 'पर्ची नहीं पढ़ी जा सकी', reason, r.for_bulk ? '/bada-order' : '/list');
    return { ok: true };
  }

  private async finish(id: number, patch: Record<string, unknown>, actor: AuthUser, ip: string): Promise<Row> {
    const n = await this.db('list_photos').where({ id, status: 'NEW' }).update({ ...patch, handled_by: actor.id, handled_at: this.db.fn.now() });
    const r = await this.row(id);
    if (!n) throw conflict('इस फ़ोटो का जवाब दिया जा चुका है', undefined, 'This photo has already been answered');
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: patch.status === 'READY' ? 'list_photo.reply' : 'list_photo.close', entityType: 'list_photo', entityId: id, ip });
    return r;
  }

  private async tell(r: Row, title: string, body: string, linkUrl: string): Promise<void> {
    await this.notify.send({ userId: Number(r.user_id), type: 'list_photo.answer', title, body, linkUrl, channels: ['IN_APP', 'PUSH'] }).catch((e) => Log.warn('list_photo.notify_failed', { err: String(e) }));
  }

  async serve(token: string, viewer: AuthUser, ip: string): Promise<{ buf: Buffer; name: string }> {
    const d = verifyToken<{ lid: number; uid: number; exp: number }>(token, this.env.APP_SECRET);
    if (!d || typeof d.lid !== 'number' || typeof d.exp !== 'number' || d.exp < Math.floor(Date.now() / 1000) || viewer.id !== d.uid) throw new AppError('FORBIDDEN');
    const r = await this.row(d.lid);
    const own = Number(r.user_id) === viewer.id;
    if (!own && !isGlobalAdmin(viewer) && !viewer.permissions.has('support.manage')) throw new AppError('FORBIDDEN');
    if (!r.photo_path) throw notFound();
    const buf = await readFile(join(this.env.STORAGE_PATH, r.photo_path)).catch(() => {
      throw notFound();
    });
    if (!own) await this.audit.log({ actorId: viewer.id, actorRole: viewer.role, action: 'list_photo.view', entityType: 'list_photo', entityId: r.id, ip });
    return { buf, name: `list-${r.id}.jpg` };
  }

  /** Nobody has answered for `list_photo_minutes` → one alert. */
  async late(): Promise<number> {
    const min = await this.settings.int('list_photo_minutes', 30);
    const n = await this.db('list_photos').where({ status: 'NEW' }).whereNull('late_alert_at').where('created_at', '<', this.db.raw('NOW() - INTERVAL ? MINUTE', [min])).update({ late_alert_at: this.db.fn.now() });
    if (n) await this.notify.sendToPermission('support.manage', { type: 'list_photo.late', title: '⚠️ पर्ची की फ़ोटो पड़ी है', body: `${n} ग्राहक ${min} मिनट से जवाब का इंतज़ार कर रहे हैं`, linkUrl: '/admin/list-photos', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    return n;
  }

  /** The picture goes; the row stays only as a count. A closed account's pictures go the same night, whatever their age. */
  async purge(): Promise<number> {
    const days = await this.settings.int('list_photo_days', 30);
    let n = 0;
    for (;;) {
      const rows = (await this.db('list_photos as p')
        .join('users as u', 'u.id', 'p.user_id')
        .whereNotNull('p.photo_path')
        .where((w) => void w.where('p.created_at', '<', this.db.raw('NOW() - INTERVAL ? DAY', [days])).orWhere('u.status', 'DELETED'))
        .limit(200)
        .select('p.id', 'p.photo_path')) as { id: number; photo_path: string }[];
      if (!rows.length) return n;
      for (const r of rows) await unlink(join(this.env.STORAGE_PATH, r.photo_path)).catch((e: NodeJS.ErrnoException) => e.code !== 'ENOENT' && Log.warn('list_photo.unlink_failed', { id: r.id, err: String(e.code) }));
      await this.db('list_photos').whereIn('id', rows.map((r) => r.id)).update({ photo_path: null, reply_text: null, status: this.db.raw("IF(status='NEW','CLOSED',status)") });
      n += rows.length;
    }
  }

  private async row(id: number): Promise<Row> {
    const r = (await this.db('list_photos').where({ id }).first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }

  private view(r: Row, viewer: AuthUser): ListPhotoView {
    return {
      id: Number(r.id),
      status: r.status,
      bulk: Number(r.for_bulk) === 1,
      text: r.reply_text,
      reason: r.close_reason,
      createdAt: new Date(r.created_at).toISOString(),
      photoUrl: r.photo_path ? `/v1/files/lists/${signToken({ lid: Number(r.id), uid: viewer.id, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC }, this.env.APP_SECRET)}` : null,
    };
  }
}
