import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import QRCode from 'qrcode';
import type { MfaSetup, MfaStatus, Role } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict } from '../../common/errors';
import { hmacSha256, sha256, signToken, verifyToken } from '../../common/utils/hash';
import { openSetting, sealSetting } from '../../common/utils/secretbox';
import { matchTotp, newTotpSecret } from '../../common/utils/totp';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { RateLimitService } from '../identity/rate-limit.service';
import { SettingsService } from '../settings/settings.service';

const PANEL_ROLES: readonly Role[] = ['ADMIN', 'SUPERVISOR'];
const TICKET_SEC = 600;
const BACKUP_CODES = 8;
/** no 0/O, 1/I/L: these are copied from paper */
const BACKUP_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

interface Ticket {
  uid: number;
  use: 'mfa';
  exp: number;
}
interface Row {
  user_id: number;
  secret_enc: string;
  enabled_at: string | null;
  last_step: number | string;
}

/** C268 — the panel's second lock: a code from an authenticator app after the OTP, and paper codes for a lost phone. */
@Injectable()
export class MfaService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimitService,
  ) {}

  /** After a correct OTP: does this person still owe a code, or have to set the lock up first? */
  async owed(user: { id: number; role: Role }): Promise<'CODE' | 'SETUP' | null> {
    if (!PANEL_ROLES.includes(user.role)) return null;
    if ((await this.row(user.id))?.enabled_at) return 'CODE';
    return (await this.compulsory(user.role)) ? 'SETUP' : null;
  }

  ticket(userId: number): { ticket: string; expiresIn: number } {
    const t: Ticket = { uid: userId, use: 'mfa', exp: Date.now() + TICKET_SEC * 1000 };
    return { ticket: signToken({ ...t }, this.ticketKey()), expiresIn: TICKET_SEC };
  }

  /** The person who passed the OTP step, from the ticket he was given then. */
  readTicket(ticket: string): number {
    const t = verifyToken<Ticket>(ticket, this.ticketKey());
    if (!t || t.use !== 'mfa' || t.exp < Date.now()) throw new AppError('MFA_TICKET_EXPIRED');
    return t.uid;
  }

  async status(u: AuthUser): Promise<MfaStatus> {
    const row = await this.row(u.id);
    const [{ n }] = (await this.db('staff_mfa_backup_codes').where({ user_id: u.id }).whereNull('used_at').count({ n: '*' })) as { n: number }[];
    return { available: PANEL_ROLES.includes(u.role), enabled: Boolean(row?.enabled_at), backupLeft: row?.enabled_at ? Number(n) : 0, compulsory: await this.compulsory(u.role) };
  }

  async start(userId: number): Promise<MfaSetup> {
    if ((await this.row(userId))?.enabled_at) throw conflict('दूसरा ताला पहले से चालू है', undefined, 'The second lock is already on');
    const user = (await this.db('users').where({ id: userId }).whereIn('role', [...PANEL_ROLES]).first('name')) as { name: string | null } | undefined;
    if (!user) throw new AppError('FORBIDDEN');
    const secret = newTotpSecret();
    const sealed = sealSetting(secret, this.env);
    await this.db('staff_mfa').insert({ user_id: userId, secret_enc: sealed }).onConflict('user_id').merge({ secret_enc: sealed, enabled_at: null, last_step: 0 });
    const uri = `otpauth://totp/${encodeURIComponent(`Fatanpur Bazaar:${user.name ?? `#${userId}`}`)}?secret=${secret}&issuer=${encodeURIComponent('Fatanpur Bazaar')}`;
    return { secret, uri, qrSvg: await QRCode.toString(uri, { type: 'svg', margin: 1 }) };
  }

  /** First code from the app proves the scan worked; from here on the lock is asked for. Returns the paper codes, once. */
  async enable(userId: number, code: string, ip: string): Promise<string[]> {
    const row = await this.row(userId);
    if (!row || row.enabled_at) throw conflict('पहले QR कोड बनाएँ', undefined, 'Start the setup first');
    await this.limiter.hit(`mfa:${userId}`, 5, 900);
    const step = this.match(row, code);
    if (step === null) throw new AppError('MFA_INVALID');
    await this.db('staff_mfa').where({ user_id: userId }).update({ enabled_at: this.db.fn.now(), last_step: step });
    const codes = await this.newBackupCodes(userId);
    await this.audit.log({ actorId: userId, action: 'mfa.on', entityType: 'user', entityId: userId, ip });
    return codes;
  }

  /** A code from the app, or one of the paper codes. Either works once. */
  async check(userId: number, code: string, ip: string): Promise<void> {
    await this.limiter.hit(`mfa:${userId}`, 5, 900);
    const row = await this.row(userId);
    if (!row?.enabled_at) throw new AppError('MFA_INVALID');
    if (await this.spend(row, code)) return;
    await this.audit.log({ actorId: userId, action: 'mfa.wrong', entityType: 'user', entityId: userId, ip });
    throw new AppError('MFA_INVALID');
  }

  async disable(u: AuthUser, code: string, ip: string): Promise<void> {
    if (await this.compulsory(u.role)) throw new AppError('BUSINESS_RULE', { reason: 'आपके पद के लिए दूसरा ताला ज़रूरी है', reasonEn: 'The second lock is compulsory for your role' });
    await this.check(u.id, code, ip);
    await this.clear(u.id);
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'mfa.off', entityType: 'user', entityId: u.id, ip });
  }

  async renewBackupCodes(u: AuthUser, code: string, ip: string): Promise<string[]> {
    await this.check(u.id, code, ip);
    const codes = await this.newBackupCodes(u.id);
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'mfa.new_codes', entityType: 'user', entityId: u.id, ip });
    return codes;
  }

  async clear(userId: number): Promise<void> {
    await this.db('staff_mfa_backup_codes').where({ user_id: userId }).delete();
    await this.db('staff_mfa').where({ user_id: userId }).delete();
  }

  private async compulsory(role: Role): Promise<boolean> {
    const rule = await this.settings.str('staff_mfa_required', 'OFF');
    return (rule === 'STAFF' && PANEL_ROLES.includes(role)) || (rule === 'ADMIN' && role === 'ADMIN');
  }

  private row(userId: number): Promise<Row | undefined> {
    return this.db('staff_mfa').where({ user_id: userId }).first() as Promise<Row | undefined>;
  }

  private match(row: Row, code: string): number | null {
    const secret = openSetting(row.secret_enc, this.env);
    return secret && /^\d{6}$/.test(code) ? matchTotp(secret, code, Number(row.last_step)) : null;
  }

  /** The WHERE clause is the lock: of two requests with the same code only one changes a row. */
  private async spend(row: Row, code: string): Promise<boolean> {
    const step = this.match(row, code);
    if (step !== null) return Boolean(await this.db('staff_mfa').where({ user_id: row.user_id }).where('last_step', '<', step).update({ last_step: step }));
    const paper = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (paper.length !== 10) return false;
    return Boolean(await this.db('staff_mfa_backup_codes').where({ user_id: row.user_id, code_hash: this.backupHash(row.user_id, paper) }).whereNull('used_at').update({ used_at: this.db.fn.now() }));
  }

  private async newBackupCodes(userId: number): Promise<string[]> {
    const codes = Array.from({ length: BACKUP_CODES }, () => Array.from({ length: 10 }, () => BACKUP_ALPHABET[randomInt(BACKUP_ALPHABET.length)]).join(''));
    await this.db.transaction(async (trx) => {
      await trx('staff_mfa_backup_codes').where({ user_id: userId }).delete();
      await trx('staff_mfa_backup_codes').insert(codes.map((c) => ({ user_id: userId, code_hash: this.backupHash(userId, c) })));
    });
    return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
  }

  private backupHash(userId: number, code: string): string {
    return sha256(hmacSha256(`mfa-backup:${userId}:${code}`, this.env.APP_SECRET));
  }

  private ticketKey(): string {
    return `${this.env.JWT_SECRET}:mfa-ticket`;
  }
}
