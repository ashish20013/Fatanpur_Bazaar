import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cleanPaperNumber, kycNumberError, type KycDocKind, type KycDocument } from '@fb/shared-types';
import { holdsRole, notOwn } from '../../common/held-role';
import { deskShop } from '../../common/shop-kind';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { openPhoto } from '../../common/utils/image';
import { isImage, sniffMime } from '../../common/utils/filetype';
import { signToken, verifyToken } from '../../common/utils/hash';
import { uuid } from '../../common/utils/ids';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';

const TOKEN_TTL_SEC = 600; // MASTER §12: signed URL, 10 min
const MAX_DOCS = 12;
export const KYC_KINDS: readonly KycDocKind[] = ['SHOP_PHOTO', 'GST', 'FSSAI', 'BANK_PROOF', 'PAN', 'LICENCE', 'OTHER', 'AADHAAR', 'REGISTRATION', 'DEGREE', 'DRUG_LICENCE', 'PHARMACIST', 'CLINIC_REG', 'PCPNDT', 'AERB', 'FIRE_NOC', 'BMW', 'AMBULANCE', 'CSC_ID', 'BAR_ID'];

/** C273 — what whoever looks after the notice board may open; a shopkeeper's bank proof is not his business. */
export const BOARD_PAPERS: readonly KycDocKind[] = ['CSC_ID', 'BAR_ID', 'AADHAAR'];

/**
 * v2 P7c-2 (A41, C148) — a partner's KYC papers. Same safety as prescriptions (A21): the real type from the bytes,
 * images re-encoded (EXIF/GPS and anything smuggled after the image gone), server-made file names, private folder,
 * reads only through a 10-minute link bound to the viewer and re-authorised against the DB, every view audited.
 * Every paper comes with its number (C190); of Aadhaar only the last 4 digits and a photo of the masked card.
 */
@Injectable()
export class KycDocumentsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
  ) {}

  /** The uploader is an applicant (pending application), a shop's own login, or a worker. */
  async upload(user: AuthUser, kind: KycDocKind, docNo: string, buf: Buffer): Promise<KycDocument> {
    const app = await this.db('partner_applications').where({ user_id: user.id, status: 'PENDING' }).orderBy('id', 'desc').first('id');
    const shop = await deskShop(this.db, user.id);
    // C273 — a CSC centre or a lawyer who asked to be on the notice board
    const board = (await this.db('board_posters').where({ user_id: user.id }).whereIn('status', ['PENDING', 'APPROVED']).first('id')) ?? (await this.db('board_posts').where({ created_by: user.id, kind: 'LAWYER' }).first('id'));
    if (!app && !shop && !board && !user.roles.includes('WORKER')) throw conflict('दस्तावेज़ आवेदन या अपनी दुकान के लिए ही डाले जा सकते हैं', undefined, 'Documents go with an application or your own shop');
    const no = cleanPaperNumber(docNo);
    const wrong = kycNumberError(kind, no);
    if (wrong) throw new AppError('BUSINESS_RULE', { reason: wrong.hi, reasonEn: wrong.en }, { field: 'docNo' });
    const [{ n }] = (await this.db('kyc_documents').where({ user_id: user.id }).count({ n: '*' })) as { n: number }[];
    if (Number(n) >= MAX_DOCS) throw conflict('दस्तावेज़ों की सीमा पूरी — कस्टमर केयर से बात करें', undefined, 'Document limit reached — talk to customer care');
    const mime = sniffMime(buf);
    if (!mime) throw new AppError('UNSUPPORTED_FILE');
    let out = buf;
    let ext = 'pdf';
    if (isImage(mime)) {
      out = await openPhoto(buf).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
      ext = 'jpg';
    } else if (!buf.subarray(0, 1024).toString('latin1').startsWith('%PDF-')) {
      throw new AppError('UNSUPPORTED_FILE');
    }
    await mkdir(join(this.env.STORAGE_PATH, 'private', 'kyc', String(user.id)), { recursive: true, mode: 0o700 });
    const rel = `private/kyc/${user.id}/${uuid()}.${ext}`;
    await writeFile(join(this.env.STORAGE_PATH, rel), out, { mode: 0o600 });
    const [id] = await this.db('kyc_documents').insert({ user_id: user.id, application_id: app?.id ?? null, seller_id: shop?.id ?? null, kind, doc_no: no || null, file_path: rel, file_mime: ext === 'jpg' ? 'image/jpeg' : 'application/pdf', file_size: out.length });
    if (!app && user.roles.includes('WORKER')) await this.notify.sendToPermission('partners.review', { type: 'kyc.uploaded', title: 'मिस्त्री का काग़ज़', body: 'एक काग़ज़ जाँचना है', linkUrl: '/admin/work', channels: ['IN_APP'], dedupeKey: `kyc:w:${user.id}:${new Date().toISOString().slice(0, 13)}` }).catch(() => undefined);
    if (!app && board) await this.notify.sendToPermission('board.manage', { type: 'kyc.uploaded', title: 'नया काग़ज़', body: 'CSC केंद्र या वकील का एक काग़ज़ जाँचना है', linkUrl: '/admin/board', channels: ['IN_APP'], dedupeKey: `kyc:b:${user.id}:${new Date().toISOString().slice(0, 13)}` }).catch(() => undefined);
    if (app) await this.notify.sendToPermission('partners.review', { type: 'kyc.uploaded', title: 'नया KYC दस्तावेज़', body: 'एक आवेदन में दस्तावेज़ जोड़ा गया', linkUrl: '/admin/partners', channels: ['IN_APP'], dedupeKey: `kyc:${app.id}:${new Date().toISOString().slice(0, 13)}` });
    return (await this.list({ id: Number(id) }, user))[0]!;
  }

  /** Has he asked to be a poster, or to be listed as a lawyer? Then his papers are the board's business too (C273). */
  async onBoard(userId: number): Promise<boolean> {
    return Boolean((await this.db('board_posters').where({ user_id: userId }).first('id')) ?? (await this.db('board_posts').where({ created_by: userId, kind: 'LAWYER' }).first('id')));
  }

  /** Documents with a fresh signed link for THIS viewer. */
  async list(f: { id?: number; userId?: number; kinds?: readonly KycDocKind[]; applicationIds?: number[]; sellerId?: number }, viewer: AuthUser): Promise<KycDocument[]> {
    const q = this.db('kyc_documents').orderBy('id', 'desc').limit(100).select('id', 'user_id', 'application_id', 'seller_id', 'kind', 'doc_no', 'file_mime', 'file_size', 'status', 'review_note', 'created_at');
    if (f.id) q.where({ id: f.id });
    if (f.userId) q.where({ user_id: f.userId });
    if (f.kinds) q.whereIn('kind', [...f.kinds]);
    if (f.applicationIds) q.whereIn('application_id', f.applicationIds.length ? f.applicationIds : [0]);
    if (f.sellerId) q.where({ seller_id: f.sellerId });
    const rows = (await q) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id),
      applicationId: r.application_id === null ? null : Number(r.application_id),
      kind: r.kind as KycDocKind,
      docNo: (r.doc_no as string | null) ?? null,
      mime: String(r.file_mime),
      size: Number(r.file_size),
      status: r.status as KycDocument['status'],
      reviewNote: (r.review_note as string | null) ?? null,
      createdAt: new Date(r.created_at as string).toISOString(),
      fileUrl: `/v1/files/kyc/${signToken({ docId: Number(r.id), uid: viewer.id, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC }, this.env.APP_SECRET)}`,
    }));
  }

  async review(id: number, status: 'ACCEPTED' | 'REJECTED', note: string | undefined, actor: AuthUser, ip: string): Promise<void> {
    const d = await this.db('kyc_documents').where({ id }).first('id', 'user_id', 'status', 'kind');
    if (!d) throw notFound();
    notOwn(actor, d.user_id as number);
    const worker = await this.db('users').where({ id: d.user_id }).where(holdsRole('users', 'WORKER')).first('id');
    if (status === 'REJECTED' && (note ?? '').trim().length < 3) throw new AppError('VALIDATION_FAILED', {}, { field: 'note' });
    await this.db('kyc_documents').where({ id }).update({ status, review_note: note?.trim().slice(0, 255) || null, reviewed_by: actor.id, reviewed_at: this.db.fn.now() });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: `kyc.${status.toLowerCase()}`, entityType: 'kyc_document', entityId: id, before: { status: d.status }, after: { status }, reason: note, ip });
    if (status === 'REJECTED') await this.notify.send({ userId: Number(d.user_id), type: 'kyc.rejected', title: 'एक दस्तावेज़ दोबारा डालें', body: note!.trim().slice(0, 200), linkUrl: d.kind === 'BAR_ID' ? '/mera/posts' : d.kind === 'CSC_ID' ? '/mera/csc' : worker ? '/worker' : (await this.onBoard(Number(d.user_id))) ? '/mera/csc' : '/mera/partner', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
  }

  /** GET /files/kyc/:token — signature + expiry, bound to the viewer, then re-authorised (owner or reviewer). */
  async serve(token: string, viewer: AuthUser | undefined, ip: string): Promise<{ buf: Buffer; mime: string; name: string }> {
    const data = verifyToken<{ docId: number; uid: number; exp: number }>(token, this.env.APP_SECRET);
    if (!data || typeof data.docId !== 'number' || typeof data.exp !== 'number' || data.exp < Math.floor(Date.now() / 1000)) throw new AppError('FORBIDDEN');
    if (!viewer || viewer.id !== data.uid) throw new AppError('FORBIDDEN');
    const d = await this.db('kyc_documents').where({ id: data.docId }).first('id', 'user_id', 'file_path', 'file_mime', 'kind');
    if (!d) throw notFound();
    const allowed = Number(d.user_id) === viewer.id || isGlobalAdmin(viewer) || viewer.permissions.has('partners.review') || (viewer.permissions.has('board.manage') && BOARD_PAPERS.includes(d.kind as KycDocKind) && (await this.onBoard(Number(d.user_id))));
    if (!allowed) throw new AppError('FORBIDDEN');
    const buf = await readFile(join(this.env.STORAGE_PATH, d.file_path));
    await this.audit.log({ actorId: viewer.id, actorRole: viewer.role, action: 'kyc.view', entityType: 'kyc_document', entityId: d.id, ip });
    return { buf, mime: d.file_mime, name: `kyc-${d.id}-${String(d.kind).toLowerCase()}.${d.file_mime === 'application/pdf' ? 'pdf' : 'jpg'}` };
  }
}
