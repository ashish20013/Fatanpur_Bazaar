import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { ROLE_HOME, type ContactAsk, type MeResponse, type MfaChallenge, type Role } from '@fb/shared-types';
import { heldRoles } from '../../common/held-role';
import type { AuthUser } from '../../common/types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, isDuplicateKey } from '../../common/errors';
import { Log } from '../../common/logger';
import { hasPhone, localPhone, maskPhone, noPhoneMark } from '../../common/utils/phone';
import { loginOtp, referralCode as newReferralCode } from '../../common/utils/ids';
import { hmacSha256 } from '../../common/utils/hash';
import { SettingsService } from '../settings/settings.service';
import { AuditService } from '../audit/audit.service';
import { RateLimitService } from '../identity/rate-limit.service';
import { IdentityService } from '../identity/identity.service';
import { NotificationService } from '../notifications/notification.service';
import { Fast2SmsProvider, Msg91Provider, NullSmsProvider, type ISmsProvider } from './sms.provider';
import { isNumberBlocked } from '../people/blocked-number';
import { MfaService } from './mfa.service';
import { MailCodeService } from './mail-code.service';
import { MiniMothProvider } from './minimoth.provider';
import { REFRESH_RACE_GRACE_SEC, TokenService, type DeviceInfo } from './token.service';
import type { MailVerifyDto, OtpSendDto, OtpVerifyDto } from './auth.schemas';

const BCRYPT_COST = 8; // ~15 ms on a shared core; OTPs are short-lived and attempt-limited
/** Pre-computed hash so "no OTP row" costs the same time as a real compare (enumeration). */
const DUMMY_HASH = bcrypt.hashSync('000000', BCRYPT_COST);

interface OtpRow {
  id: number;
  code_hash: string;
  purpose: 'LOGIN' | 'STAFF_LOGIN' | 'PHONE_CHANGE';
  attempts: number;
  expires_at: Date;
  /** Set only when an outside service owns the code (MiniMoth). NULL → we own it. */
  provider_ref: string | null;
}
interface UserRow {
  id: number;
  phone: string;
  name: string | null;
  role: Role;
  status: string;
  phone_verified: number;
  referral_code: string | null;
}

type SessionUser = Pick<UserRow, 'id' | 'name' | 'phone' | 'role'>;

export interface VerifyResult {
  user: { id: number; name: string | null; phone: string; role: Role; roles: Role[] };
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  redirect: string;
  isNewUser: boolean;
  ask: ContactAsk | null;
}
/** What a new customer proved to get in: a number, or an email address and no number. */
interface NewCustomer {
  phone: string;
  phoneProved: boolean;
  mail: { key: string; shown: string } | null;
  name?: string;
  referral?: string;
  referralSource?: 'LINK' | 'CODE' | 'INSTALL';
  ip: string | null;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimitService,
    private readonly mfa: MfaService,
    private readonly mailCodes: MailCodeService,
    private readonly identity: IdentityService,
    private readonly notify: NotificationService,
  ) {}

  // ───────────────────────── A2: send ─────────────────────────
  async sendOtp(dto: OtpSendDto, ip: string): Promise<{ sent: true; expiresIn: number; resendAfter: number }> {
    const phone = `91${dto.phone}`;
    await this.limiter.hit(`otp:send:${phone}`, 3, 900);
    // C175 (owner 24 Dec): 10 → 30. A whole village on one mobile tower shares one address; one number still gets only 3.
    await this.limiter.hit(`otp:send:ip:${ip}`, 30, 900);

    const resendSec = await this.settings.int('otp_resend_cooldown_sec', 60);
    const ttlSec = await this.settings.int('otp_ttl_seconds', 300);
    const recent = await this.db('otp_requests')
      .where({ phone })
      .where('created_at', '>', this.db.raw('NOW() - INTERVAL ? SECOND', [resendSec]))
      .first('id');
    if (recent) throw new AppError('OTP_COOLDOWN', {}, { headers: { 'Retry-After': String(resendSec) } });

    if (dto.purpose === 'STAFF_LOGIN') {
      // ⚠️ Staff login never CREATES an account (matrix §1). Unknown/customer phone → 401.
      const u = await this.db('users').where({ phone }).first('role', 'status');
      if (!u || u.role === 'CUSTOMER') {
        await bcrypt.compare('000000', DUMMY_HASH); // keep timing flat
        await this.audit.log({ actorId: null, action: 'login.staff_denied', entityType: 'phone', entityId: maskPhone(phone), ip });
        throw new AppError('STAFF_NOT_FOUND');
      }
    }

    /*
     * The login driver comes from .env and nowhere else.
     *
     * It used to fall back to a settings row, so the shopkeeper could switch it from the admin
     * panel. He asked for that to stop, and he is right: this one setting decides how every person
     * gets into the shop. A wrong value here does not degrade anything gracefully — it locks out
     * every customer at once, and the person who could fix it is the one who just changed it.
     *
     * It is also enforced at the other end: `otp_driver` is in the settings service's LOCKED list,
     * so the API refuses to change it at all. Neither half is decorative — this line means the DB
     * value is ignored even if a row somehow holds one, and the lock means no row can be written.
     */
    /*
     * Google Play review access (see config/env.ts for why it lives in .env).
     *
     * ⚠️ Read what this does NOT do. It does not skip the OTP, does not accept any code, does not
     * mark the session as special and does not touch the branch below for any other phone. It
     * substitutes ONE value — the six-to-eight digits we would otherwise have drawn at random —
     * for ONE configured number, and then falls through into exactly the same insert, the same
     * bcrypt hash, the same expiry, the same attempt counter and the same single-use consume as
     * every customer in the district. A reviewer still has to present the code; the only thing
     * that changed is that the code is one Google already has instead of one in an SMS they will
     * never receive.
     *
     * It also forces the courier path (`minimoth = null`), because MiniMoth owns its own codes: on
     * that driver our fixed code would be checked against MiniMoth's, which has never heard of it.
     */
    const fixed = this.fixedCode(phone, dto.purpose);
    const reviewCode = fixed?.code ?? null;
    const driverName = this.env.SMS_DRIVER;
    const minimoth = reviewCode ? null : driverName === 'minimoth' ? this.minimothProvider() : null;

    /*
     * Two shapes of OTP, one table.
     *
     * With a courier (Fast2SMS, MSG91, or the dev log) we mint the code ourselves and store its
     * bcrypt hash. With MiniMoth the code never exists on this server: it generates, delivers and
     * checks it, and all we keep is its reference.
     *
     * ⚠️ In that case `code_hash` is a hash of random bytes nobody holds. It is not a placeholder
     * for tidiness — the column is NOT NULL, and if it held something guessable then a bug that
     * took the local path for a MiniMoth row could let a guessed code through. This way that
     * compare can only ever fail.
     */
    const otp = minimoth ? null : (reviewCode ?? loginOtp()); // crypto.randomInt
    const codeHash = await bcrypt.hash(otp ?? randomBytes(24).toString('hex'), BCRYPT_COST);
    const [otpId] = await this.db('otp_requests').insert({
      phone,
      code_hash: codeHash,
      purpose: dto.purpose,
      // The row records how the code ACTUALLY went out, not what was asked for: a MiniMoth
      // request that fell back to the courier path is an SMS (or a dev log), and a row that
      // claims WHATSAPP when nothing reached WhatsApp is a lie to whoever debugs this later.
      channel: minimoth ? 'WHATSAPP' : driverName === 'null' || !this.courierConfigured(driverName) ? 'DEV' : 'SMS',
      expires_at: this.db.raw('DATE_ADD(NOW(), INTERVAL ? SECOND)', [ttlSec]),
      ip_address: ip,
    });
    try {
      if (reviewCode) {
        /*
         * Nothing is sent. Google already has this code, and the number in .env is a placeholder
         * that may well belong to a stranger — texting them our login code (and paying the
         * courier for it) would be both a leak and a bill.
         */
        await this.audit.log({ actorId: null, action: fixed?.kind === 'test' ? 'login.staging_test_otp' : 'login.play_review_otp', entityType: 'phone', entityId: maskPhone(phone), ip });
      } else if (minimoth) {
        const challenge = await minimoth.send(localPhone(phone));
        await this.db('otp_requests').where({ id: otpId }).update({ provider_ref: challenge.ref });
      } else {
        await this.smsProvider(driverName).sendOtp(localPhone(phone), otp as string);
      }
    } catch (e) {
      await this.db('otp_requests').where({ id: otpId }).update({ consumed_at: this.db.fn.now() });
      Log.error('otp.send_failed', { driver: driverName, phone: maskPhone(phone), err: String(e) });
      throw new AppError('OTP_SEND_FAILED');
    }
    // ⚠️ Identical response for registered and unregistered phones (enumeration).
    return { sent: true, expiresIn: ttlSec, resendAfter: resendSec };
  }

  /**
   * A MiniMoth row whose key has since been removed, or MiniMoth being unreachable, must not be
   * read as "wrong OTP" — that would tell someone who typed the right code that they typed it
   * wrong, and burn one of their three attempts doing it.
   */
  private async verifyWithMiniMoth(phone10: string, otp: string): Promise<boolean> {
    const provider = this.minimothProvider();
    // OTP_CHECK_FAILED, not OTP_SEND_FAILED: nothing was being sent here, and its message ("OTP
    // नहीं भेज पाए") sends someone to ask for a new code when the one in their hand is fine.
    if (!provider) throw new AppError('OTP_CHECK_FAILED');
    try {
      return await provider.verify(phone10, otp);
    } catch {
      // The throw reaches here BEFORE the attempt counter is touched, which is deliberate: a fault
      // at our end must not spend one of the customer's three tries.
      throw new AppError('OTP_CHECK_FAILED');
    }
  }

  /**
   * The fixed code for the Google Play review number, or null for everybody else.
   *
   * Every gate that makes this safe is in this one function, so there is a single place to read
   * and a single place to break:
   *  • both values must be configured (boot refuses half of it, and refuses a guessable code);
   *  • the phone must match the configured one EXACTLY — no prefix, no range, no wildcard;
   *  • purpose must be LOGIN. STAFF_LOGIN never gets the fixed code, so the review account can
   *    never be the way someone walks into the admin panel;
   *  • PLAY_REVIEW_UNTIL, once past, turns it off without a deploy.
   * Null from here means the ordinary random code, which is what every other number gets.
   */
  private playReviewCode(phone: string, purpose: string): string | null {
    const configured = this.env.PLAY_REVIEW_PHONE;
    const code = this.env.PLAY_REVIEW_OTP;
    if (!configured || !code) return null;
    if (purpose !== 'LOGIN') return null;
    if (phone !== `91${configured}`) return null;
    const until = this.env.PLAY_REVIEW_UNTIL;
    if (until && Date.now() > new Date(`${until}T23:59:59+05:30`).getTime()) {
      Log.warn('auth.play_review_expired', { until });
      return null;
    }
    return code;
  }

  /**
   * The fixed code for this number, or null (= the ordinary random code). Play review first; then
   * the staging test numbers. Env validation already guarantees the test list can only exist on a
   * staging/local deployment, so this does not re-check the host.
   *
   * Unlike Play review, a staging test number may use STAFF_LOGIN: the point is to test the admin,
   * rider and seller panels. The account still has to exist with that role — a fixed code never
   * creates staff (the STAFF_LOGIN gate above runs before this, unchanged).
   */
  private fixedCode(phone: string, purpose: string): { code: string; kind: 'review' | 'test' } | null {
    const review = this.playReviewCode(phone, purpose);
    if (review) return { code: review, kind: 'review' };
    const code = this.env.TEST_LOGIN_OTP;
    const until = this.env.TEST_LOGIN_UNTIL;
    if (!code || !until || (purpose !== 'LOGIN' && purpose !== 'STAFF_LOGIN')) return null;
    if (!this.env.TEST_LOGIN_PHONES.includes(localPhone(phone))) return null;
    if (Date.now() > new Date(`${until}T23:59:59+05:30`).getTime()) {
      Log.warn('auth.test_login_expired', { until });
      return null;
    }
    return { code, kind: 'test' };
  }

  /** Null when no key is configured — the caller then falls back to the courier path. */
  private minimothProvider(): MiniMothProvider | null {
    if (!this.env.MINIMOTH_API_KEY) {
      Log.warn('otp.minimoth.no_key', { hint: 'otp_driver is minimoth but MINIMOTH_API_KEY is unset — falling back' });
      return null;
    }
    return new MiniMothProvider(this.env.MINIMOTH_API_KEY);
  }

  /** True when the named courier has the credentials it needs; false means NullSmsProvider. */
  private courierConfigured(driver: string): boolean {
    if (driver === 'fast2sms') return Boolean(this.env.SMS_API_KEY);
    if (driver === 'msg91') return Boolean(this.env.SMS_API_KEY && this.env.SMS_TEMPLATE_ID);
    return false;
  }

  private smsProvider(driver: string): ISmsProvider {
    if (driver === 'fast2sms' && this.env.SMS_API_KEY) return new Fast2SmsProvider(this.env.SMS_API_KEY, this.env.SMS_SENDER_ID, this.env.SMS_TEMPLATE_ID);
    if (driver === 'msg91' && this.env.SMS_API_KEY && this.env.SMS_TEMPLATE_ID) return new Msg91Provider(this.env.SMS_API_KEY, this.env.SMS_TEMPLATE_ID);
    return new NullSmsProvider(this.env.STORAGE_PATH, this.env.NODE_ENV === 'production');
  }

  /** Is this the code we sent to this number? Throws when not; a right code is used up here. */
  async proveNumber(dto: { phone: string; otp: string }): Promise<{ phone: string; purpose: OtpRow['purpose'] }> {
    const phone = `91${dto.phone}`;
    await this.limiter.hit(`otp:verify:${phone}`, 5, 900);
    const maxAttempts = await this.settings.int('otp_max_attempts', 3);

    const row = (await this.db('otp_requests').where({ phone }).whereNull('consumed_at').orderBy('id', 'desc').first('id', 'code_hash', 'purpose', 'attempts', 'expires_at', 'provider_ref')) as OtpRow | undefined;
    if (!row) {
      await bcrypt.compare(dto.otp, DUMMY_HASH);
      throw new AppError('OTP_INVALID', { n: 0 });
    }
    if (new Date(row.expires_at).getTime() < Date.now()) throw new AppError('OTP_EXPIRED');
    if (row.attempts >= maxAttempts) {
      await this.db('otp_requests').where({ id: row.id }).update({ consumed_at: this.db.fn.now() });
      throw new AppError('OTP_TOO_MANY');
    }
    /*
     * Who checks the code depends on who made it. The consequences of it being wrong — the attempt
     * counter, consuming the row on the last try, the Hindi message with the attempts left — are
     * identical either way, so those rules live here and not in the driver.
     */
    const ok = row.provider_ref
      ? await this.verifyWithMiniMoth(localPhone(phone), dto.otp)
      : await bcrypt.compare(dto.otp, row.code_hash);
    if (!ok) {
      await this.db('otp_requests').where({ id: row.id }).increment('attempts', 1);
      const left = Math.max(0, maxAttempts - row.attempts - 1);
      if (left === 0) await this.db('otp_requests').where({ id: row.id }).update({ consumed_at: this.db.fn.now() });
      throw new AppError('OTP_INVALID', { n: left });
    }
    // Replay protection: consume BEFORE creating the session.
    const consumed = await this.db('otp_requests').where({ id: row.id }).whereNull('consumed_at').update({ consumed_at: this.db.fn.now() });
    if (!consumed) throw new AppError('OTP_INVALID', { n: 0 });
    return { phone, purpose: row.purpose };
  }

  // ───────────────────────── A3: verify + register ─────────────────────────
  async verifyOtp(dto: OtpVerifyDto, device: DeviceInfo): Promise<VerifyResult | MfaChallenge> {
    const { phone, purpose } = await this.proveNumber(dto);
    const { user, isNewUser } = await this.db.transaction(async (trx) => {
      const existing = (await trx('users').where({ phone }).forUpdate().first('id', 'phone', 'name', 'role', 'status', 'phone_verified', 'referral_code')) as UserRow | undefined;
      if (!existing && (await isNumberBlocked(trx, phone, this.env))) throw new AppError('ACCOUNT_DISABLED');
      if (!existing) {
        return { user: await this.createCustomer(trx, { phone, phoneProved: true, mail: null, name: dto.name, referral: dto.referralCode, referralSource: dto.referralSource, ip: device.ip ?? null }), isNewUser: true };
      }
      if (existing.status !== 'ACTIVE') throw new AppError('ACCOUNT_DISABLED');
      if (purpose === 'STAFF_LOGIN' && existing.role === 'CUSTOMER') throw new AppError('STAFF_NOT_FOUND');
      await trx('users')
        .where({ id: existing.id })
        .update({ last_login_at: trx.fn.now(), phone_verified: 1, ...(dto.name && !existing.name ? { name: dto.name } : {}) });
      return { user: { ...existing, name: existing.name ?? dto.name ?? null }, isNewUser: false };
    });

    const mfa = await this.mfa.owed(user);
    if (mfa) return { mfa, ...this.mfa.ticket(user.id) };
    return this.openSession(user, device, isNewUser, dto.canAsk);
  }

  /** C305 — the same door with an email address. An address nobody has opens a customer account without a number. */
  async verifyMail(dto: MailVerifyDto, device: DeviceInfo): Promise<VerifyResult | MfaChallenge> {
    const key = await this.mailCodes.prove(dto.email, dto.otp, null);
    const { user, isNewUser } = await this.db.transaction(async (trx) => {
      const existing = (await trx('users').where({ login_email: key }).forUpdate().first('id', 'phone', 'name', 'role', 'status', 'phone_verified', 'referral_code', 'login_email_at')) as (UserRow & { login_email_at: string | null }) | undefined;
      if (!existing) {
        if (await isNumberBlocked(trx, key, this.env)) throw new AppError('ACCOUNT_DISABLED');
        return { user: await this.createCustomer(trx, { phone: noPhoneMark(), phoneProved: false, mail: { key, shown: dto.email }, name: dto.name, referral: dto.referralCode, referralSource: dto.referralSource, ip: device.ip ?? null }), isNewUser: true };
      }
      if (existing.status !== 'ACTIVE') throw new AppError('ACCOUNT_DISABLED');
      await trx('users')
        .where({ id: existing.id })
        .update({ last_login_at: trx.fn.now(), email: dto.email, login_email_at: existing.login_email_at ?? trx.fn.now() });
      return { user: existing, isNewUser: false };
    });
    // Whoever can read our own "Sent" folder can read these codes, so for the panel a letter alone is never enough.
    const mfa = await this.mfa.owed(user);
    if (mfa !== 'CODE' && (await heldRoles(this.db, user.id)).some((r) => r === 'ADMIN' || r === 'SUPERVISOR')) {
      await this.audit.log({ actorId: user.id, actorRole: user.role, action: 'login.mail_no_lock', entityType: 'user', entityId: user.id, ip: device.ip });
      throw new AppError('MAIL_STAFF_LOCK');
    }
    if (mfa) return { mfa, ...this.mfa.ticket(user.id) };
    return this.openSession(user, device, isNewUser, dto.canAsk);
  }

  /** Second step for staff with the lock on: the ticket from the OTP step and the authenticator's code. */
  async verifyMfa(ticket: string, code: string, device: DeviceInfo): Promise<VerifyResult> {
    const user = await this.ticketUser(ticket);
    await this.mfa.check(user.id, code, device.ip ?? '');
    return this.openSession(user, device, false);
  }

  /** The lock is compulsory and not set up yet: the first code both turns it on and logs him in. */
  async enableMfa(ticket: string, code: string, device: DeviceInfo): Promise<VerifyResult & { backupCodes: string[] }> {
    const user = await this.ticketUser(ticket);
    const backupCodes = await this.mfa.enable(user.id, code, device.ip ?? '');
    return { ...(await this.openSession(user, device, false)), backupCodes };
  }

  private async ticketUser(ticket: string): Promise<SessionUser> {
    const user = (await this.db('users').where({ id: this.mfa.readTicket(ticket) }).first('id', 'name', 'phone', 'role', 'status')) as (SessionUser & { status: string }) | undefined;
    if (!user || user.status !== 'ACTIVE') throw new AppError('ACCOUNT_DISABLED');
    return user;
  }

  async openSession(user: SessionUser, device: DeviceInfo, isNewUser: boolean, canAsk = false): Promise<VerifyResult> {
    const issued = await this.tokens.issue({ id: user.id, role: user.role }, device);
    if (user.role !== 'CUSTOMER') await this.audit.log({ actorId: user.id, actorRole: user.role, action: 'login.staff', entityType: 'user', entityId: user.id, ip: device.ip });
    return {
      user: { id: user.id, name: user.name, phone: localPhone(user.phone), role: user.role, roles: await heldRoles(this.db, user.id) },
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
      expiresIn: issued.expiresIn,
      redirect: ROLE_HOME[user.role],
      isNewUser,
      ask: canAsk ? await this.missingContact(user) : null,
    };
  }

  /** A customer is asked for the missing number or email once, right after a login. After that it is in his profile, and we stay quiet. */
  private async missingContact(user: SessionUser): Promise<ContactAsk | null> {
    if (user.role !== 'CUSTOMER' || !(await this.settings.feature('mail_login'))) return null;
    const u = (await this.db('users').where({ id: user.id }).first('phone', 'login_email', 'contact_asked_at')) as { phone: string; login_email: string | null; contact_asked_at: string | null };
    const missing: ContactAsk | null = !hasPhone(u.phone) ? 'PHONE' : u.login_email ? null : 'EMAIL';
    if (!missing || u.contact_asked_at) return null;
    await this.db('users').where({ id: user.id }).update({ contact_asked_at: this.db.fn.now() });
    return missing;
  }

  /**
   * THE ONLY public account-creation path. `role` is the literal CUSTOMER — never a variable,
   * parameter or spread (ROLE_PERMISSION_MATRIX §0 layer 3).
   *
   * `npm run check:no-spread` is file me spread ka pattern dhoondhta hai aur mile to CI fail
   * kar deta hai — isliye yahan us pattern ko comment me likhna bhi mana hai, warna check
   * apne hi comment par atak jaata hai.
   */
  private async createCustomer(trx: Knex.Transaction, c: NewCustomer): Promise<UserRow> {
    const { phone, name, referral, referralSource, ip } = c;
    let userId = 0;
    let code = '';
    for (let attempt = 0; attempt < 5 && !userId; attempt++) {
      code = newReferralCode();
      try {
        [userId] = await trx('users').insert({
          phone,
          name: name ?? null,
          role: 'CUSTOMER',
          status: 'ACTIVE',
          phone_verified: c.phoneProved ? 1 : 0,
          email: c.mail?.shown ?? null,
          login_email: c.mail?.key ?? null,
          login_email_at: c.mail ? trx.fn.now() : null,
          referral_code: code,
          last_login_at: trx.fn.now(),
        });
      } catch (e) {
        if (!isDuplicateKey(e) || /uq_users_(phone|login_email)/.test(String(e))) throw e;
      }
    }
    if (!userId) throw new Error('Could not allocate a unique referral code');
    await trx('wallets').insert({ user_id: userId, balance: 0 });
    // v2 P2.2 — with Refer & earn switched off, a code in the signup link is simply not recorded.
    if (referral && (await this.settings.feature('referral'))) {
      const referrer = await trx('users').where({ referral_code: referral, status: 'ACTIVE' }).first('id');
      // Reward is NOT paid here — only after the first genuine delivered order (A22).
      if (referrer && referrer.id !== userId) {
        await trx('referrals').insert({ referrer_id: referrer.id, referred_id: userId, signup_ip: ip, source: referralSource ?? 'CODE' });
        // v2 P8b (A43) — the funnel's SIGNUP step; the address only as a keyed hash
        await trx('referral_events').insert({ code: referral, referrer_id: referrer.id, referred_id: userId, event: 'SIGNUP', source: referralSource ?? 'CODE', ip_hash: ip ? hmacSha256(ip, this.env.APP_SECRET) : null });
      }
    }
    return { id: userId, phone, name: name ?? null, role: 'CUSTOMER', status: 'ACTIVE', phone_verified: c.phoneProved ? 1 : 0, referral_code: code };
  }

  // ───────────────────────── A4: refresh rotation ─────────────────────────
  async refresh(token: string, device: DeviceInfo): Promise<{ accessToken: string; refreshToken: string; expiresIn: number; user: { id: number; role: Role } }> {
    const hash = this.tokens.hashRefresh(token);
    const s = await this.db('auth_sessions').where({ refresh_token_hash: hash }).first('id', 'user_id', 'revoked_at', 'revoke_reason', 'expires_at', 'device_id');
    if (!s) throw new AppError('UNAUTHENTICATED');
    if (s.revoked_at) {
      const ageSec = (Date.now() - new Date(s.revoked_at).getTime()) / 1000;
      if (s.revoke_reason === 'rotated' && ageSec <= REFRESH_RACE_GRACE_SEC) throw new AppError('REFRESH_RACE');
      // ⚠️ REUSE DETECTED — a rotated/revoked token came back: assume theft, kill every session.
      const n = await this.tokens.revokeAll(s.user_id, 'reuse_detected');
      this.identity.invalidate(s.user_id);
      await this.audit.log({ actorId: s.user_id, action: 'auth.refresh_reuse', entityType: 'user', entityId: s.user_id, after: { revokedSessions: n }, ip: device.ip });
      await this.notify.sendToRole('ADMIN', { type: 'security.refresh_reuse', title: 'सुरक्षा चेतावनी', body: `एक खाते (#${s.user_id}) का पुराना लॉगिन टोकन दोबारा इस्तेमाल हुआ — सभी डिवाइस लॉगआउट कर दिए गए।`, channels: ['IN_APP', 'PUSH'] });
      throw new AppError('UNAUTHENTICATED');
    }
    if (new Date(s.expires_at).getTime() < Date.now()) throw new AppError('UNAUTHENTICATED');
    const user = await this.db('users').where({ id: s.user_id }).first('id', 'role', 'status');
    if (!user || user.status !== 'ACTIVE') {
      await this.tokens.revokeSession(s.id, s.user_id, 'user_inactive');
      throw new AppError('ACCOUNT_DISABLED');
    }
    return this.db.transaction(async (trx) => {
      const revoked = await trx('auth_sessions').where({ id: s.id }).whereNull('revoked_at').update({ revoked_at: trx.fn.now(), revoke_reason: 'rotated', last_used_at: trx.fn.now() });
      if (!revoked) throw new AppError('REFRESH_RACE'); // lost a race with a parallel refresh — NOT an invalid login
      const issued = await this.tokens.issue({ id: user.id, role: user.role }, { ...device, deviceId: device.deviceId ?? s.device_id }, trx);
      return { accessToken: issued.accessToken, refreshToken: issued.refreshToken, expiresIn: issued.expiresIn, user: { id: user.id, role: user.role } };
    });
  }

  async logout(userId: number, sessionId: number | undefined, refreshToken?: string): Promise<void> {
    if (sessionId) await this.tokens.revokeSession(sessionId, userId, 'logout');
    if (refreshToken) await this.db('auth_sessions').where({ refresh_token_hash: this.tokens.hashRefresh(refreshToken), user_id: userId }).whereNull('revoked_at').update({ revoked_at: this.db.fn.now(), revoke_reason: 'logout' });
  }

  async logoutAll(userId: number): Promise<number> {
    return this.tokens.revokeAll(userId, 'logout_all');
  }

  async me(auth: AuthUser): Promise<MeResponse> {
    const u = await this.db('users').where({ id: auth.id }).first('id', 'name', 'phone', 'referral_code', 'phone_verified', 'email', 'login_email');
    return {
      id: u.id,
      name: u.name,
      phone: localPhone(u.phone),
      role: auth.role,
      roles: auth.roles,
      permissions: [...auth.permissions],
      referralCode: u.referral_code,
      phoneVerified: Boolean(u.phone_verified),
      email: u.login_email ? (u.email ?? u.login_email) : null,
      isGlobalAdmin: auth.isGlobalAdmin,
    };
  }

  async sessions(userId: number): Promise<unknown[]> {
    return this.db('auth_sessions')
      .where({ user_id: userId })
      .whereNull('revoked_at')
      .where('expires_at', '>', this.db.fn.now())
      .orderBy('id', 'desc')
      .select('id', 'platform', 'user_agent as userAgent', 'created_at as createdAt', 'last_used_at as lastUsedAt');
  }
}
