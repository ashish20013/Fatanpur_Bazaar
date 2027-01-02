import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { emailKey, maskEmail, type MailConfirm, type MfaChallenge, type Role } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, isDuplicateKey } from '../../common/errors';
import { Log } from '../../common/logger';
import type { AuthUser } from '../../common/types';
import { hasPhone, localPhone, maskPhone } from '../../common/utils/phone';
import { AuditService } from '../audit/audit.service';
import { IdentityService } from '../identity/identity.service';
import { MailService } from '../mail/mail.service';
import { NotificationService } from '../notifications/notification.service';
import { isNumberBlocked } from '../people/blocked-number';
import { AuthService, type VerifyResult } from './auth.service';
import { MailCodeService } from './mail-code.service';
import type { MailVerifyDto } from './auth.schemas';
import { signToken, verifyToken } from '../../common/utils/hash';
import { TokenService, type DeviceInfo } from './token.service';

interface Account {
  id: number;
  phone: string;
  name: string | null;
  role: Role;
  status: string;
  email: string | null;
  login_email: string | null;
}

/** Anything here means the account has been used, and two used accounts are never joined by a machine. */
const USED: readonly (readonly [table: string, column: string])[] = [
  ['orders', 'customer_id'],
  ['rides', 'customer_id'],
  ['med_orders', 'customer_id'],
  ['care_bookings', 'customer_id'],
  ['consultations', 'patient_id'],
  ['subscriptions', 'user_id'],
  ['bulk_requests', 'customer_id'],
  ['deals', 'customer_id'],
  ['conversations', 'user_id'],
  ['support_threads', 'user_id'],
  ['list_photos', 'user_id'],
  ['prescriptions', 'user_id'],
  ['reviews', 'user_id'],
  ['service_reviews', 'user_id'],
  ['partner_applications', 'user_id'],
  ['kyc_documents', 'user_id'],
  ['sellers', 'user_id'],
  ['board_posters', 'user_id'],
  ['board_posts', 'created_by'],
  ['user_roles', 'user_id'],
  ['wallet_withdrawals', 'user_id'],
  ['referrals', 'referrer_id'],
];

/**
 * C305 — one person, one account, whichever way he comes in. The number and the email are each proved by a code before they
 * open an account. When the other one already has an account of its own, the empty one of the two is given up: that is the
 * old customer who tried "log in with email" before he had ever added one.
 */
@Injectable()
export class ContactService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly auth: AuthService,
    private readonly codes: MailCodeService,
    private readonly tokens: TokenService,
    private readonly identity: IdentityService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly mail: MailService,
  ) {}

  // ───────────── C315: login with an email ─────────────

  private static readonly TICKET_SEC = 600;

  async mailLogin(b: MailVerifyDto, device: DeviceInfo): Promise<VerifyResult | MfaChallenge | MailConfirm> {
    const key = await this.codes.prove(b.email, b.otp, null);
    if (!b.canConfirm) return this.auth.openMail(key, b, device);
    const typed = await this.typedIn(key, b.email);
    if (typed) return this.askNumber('LINK', typed, key, b.email, device);
    try {
      return await this.auth.openMail(key, b, device);
    } catch (e) {
      if (!(e instanceof AppError) || e.code !== 'MAIL_STAFF_LOCK') throw e;
      const staff = (await this.db('users').where({ login_email: key }).first('id', 'phone')) as { id: number; phone: string };
      if (!hasPhone(staff.phone)) throw e;
      return this.askNumber('STAFF', staff, key, b.email, device);
    }
  }

  /**
   * Before C305 the profile took an email as plain text. Somebody who wrote his there believes it opens his account, and got a new
   * empty one instead. That text proves nothing (anybody could have typed this address), so the number is asked as well.
   */
  private async typedIn(key: string, email: string): Promise<{ id: number; phone: string } | null> {
    const own = (await this.db('users').where({ login_email: key }).first('id', 'phone', 'name', 'role', 'status', 'email', 'login_email')) as Account | undefined;
    if (own && (hasPhone(own.phone) || (await this.used(this.db, own)))) return null;
    const rows = (await this.db('users').whereNull('login_email').where({ status: 'ACTIVE' }).whereIn('email', [...new Set([email, key])]).orderBy('last_login_at', 'desc').limit(5).select('id', 'phone')) as { id: number; phone: string }[];
    return rows.find((r) => hasPhone(r.phone)) ?? null;
  }

  private async askNumber(confirm: MailConfirm['confirm'], to: { id: number; phone: string }, key: string, email: string, device: DeviceInfo): Promise<MailConfirm> {
    try {
      await this.auth.sendOtp({ phone: localPhone(to.phone), purpose: 'LOGIN' }, device.ip ?? '');
    } catch (e) {
      // one that went out a moment ago is as good
      if (!(e instanceof AppError) || e.code !== 'OTP_COOLDOWN') throw e;
    }
    const ticket = signToken({ uid: to.id, key, email, confirm, use: 'mail', exp: Date.now() + ContactService.TICKET_SEC * 1000 }, this.ticketKey());
    return { confirm, ticket, expiresIn: ContactService.TICKET_SEC, phone: `••••••${localPhone(to.phone).slice(-4)}` };
  }
  private ticketKey(): string {
    return `mail:${this.env.JWT_SECRET}`;
  }

  async confirmMailLogin(b: { ticket: string; otp?: string; fresh?: true; name?: string; referralCode?: string; referralSource?: MailVerifyDto['referralSource'] }, device: DeviceInfo): Promise<VerifyResult | MfaChallenge> {
    const t = verifyToken<{ uid: number; key: string; email: string; confirm: MailConfirm['confirm']; use: string; exp: number }>(b.ticket, this.ticketKey());
    if (!t || t.use !== 'mail' || t.exp < Date.now()) throw new AppError('MFA_TICKET_EXPIRED');
    const ip = device.ip ?? '';
    if (b.fresh) {
      if (t.confirm !== 'LINK') throw new AppError('FORBIDDEN');
      // the mailbox is his, so the other account never had a right to this address
      await this.db('users').where({ id: t.uid }).whereNull('login_email').update({ email: null });
      await this.audit.log({ actorId: t.uid, action: 'account.email_untyped', entityType: 'user', entityId: t.uid, before: { email: maskEmail(t.email) }, ip });
      return this.auth.openMail(t.key, { email: t.email, name: b.name, referralCode: b.referralCode, referralSource: b.referralSource }, device);
    }
    const target = (await this.db('users').where({ id: t.uid, status: 'ACTIVE' }).first('phone')) as { phone: string } | undefined;
    if (!target || !hasPhone(target.phone)) throw new AppError('ACCOUNT_DISABLED');
    await this.auth.proveNumber({ phone: localPhone(target.phone), otp: b.otp! });
    if (t.confirm === 'LINK') {
      await this.unique(() =>
        this.db.transaction(async (trx) => {
          const me = (await this.lock(trx, { id: t.uid }))!;
          const stray = await this.lock(trx, { login_email: t.key });
          if (stray && stray.id !== me.id) {
            if (hasPhone(stray.phone) || (await this.used(trx, stray))) throw conflict('यह ईमेल एक दूसरे खाते में जुड़ चुकी है। कस्टमर केयर से कहें, वे देखकर जोड़ देंगे।', undefined, 'This email already belongs to another account. Ask customer care, they will check and join them.');
            await this.giveUp(trx, stray, me);
          }
          await trx('users').where({ id: me.id }).update({ email: t.email, login_email: t.key, login_email_at: trx.fn.now(), phone_verified: 1 });
          await this.audit.log({ actorId: me.id, actorRole: me.role, action: 'account.email_add', entityType: 'user', entityId: me.id, after: { email: maskEmail(t.email), joined: stray && stray.id !== me.id ? stray.id : null }, ip }, trx);
        }),
      );
      this.identity.invalidate(t.uid);
    }
    await this.db('users').where({ id: t.uid }).update({ last_login_at: this.db.fn.now() });
    return this.auth.openProved(t.uid, device);
  }

  /** `sid`: the login he is doing this from. It stays; when an address stops opening the account, every other one ends. */
  async addMail(user: AuthUser, email: string, otp: string, sid: number | undefined, ip: string): Promise<{ email: string }> {
    const key = await this.codes.prove(email, otp, user.id);
    const old = await this.unique(() =>
      this.db.transaction(async (trx) => {
        const me = await this.lock(trx, { id: user.id });
        const other = await this.lock(trx, { login_email: key });
        if (other && other.id !== me!.id) {
          if (hasPhone(other.phone) || (await this.used(trx, other))) throw conflict('यह ईमेल एक दूसरे खाते में जुड़ी है। कस्टमर केयर से कहें, वे देखकर जोड़ देंगे।', undefined, 'This email belongs to another account. Ask customer care, they will check and join them.');
          await this.giveUp(trx, other, me!);
        }
        await trx('users').where({ id: me!.id }).update({ email, login_email: key, login_email_at: trx.fn.now() });
        await this.audit.log({ actorId: user.id, actorRole: user.role, action: 'account.email_add', entityType: 'user', entityId: user.id, before: { email: maskEmail(me!.login_email) }, after: { email: maskEmail(email), joined: other && other.id !== me!.id ? other.id : null }, ip }, trx);
        return me!.login_email && me!.login_email !== key ? (me!.email ?? me!.login_email) : null;
      }),
    );
    if (old) await this.shutOut(user.id, old, sid);
    return { email };
  }

  async removeMail(user: AuthUser, sid: number | undefined, ip: string): Promise<void> {
    const me = (await this.db('users').where({ id: user.id }).first('phone', 'email', 'login_email')) as Pick<Account, 'phone' | 'email' | 'login_email'>;
    if (!me.login_email) return;
    if (!hasPhone(me.phone)) throw conflict('पहले मोबाइल नंबर जोड़ें, नहीं तो आप इस खाते में लॉगिन नहीं कर पाएँगे।', undefined, 'Add a mobile number first, or you could not log in to this account any more.');
    await this.db('users').where({ id: user.id }).update({ email: null, login_email: null, login_email_at: null });
    await this.audit.log({ actorId: user.id, actorRole: user.role, action: 'account.email_remove', entityType: 'user', entityId: user.id, before: { email: maskEmail(me.login_email) }, ip });
    await this.shutOut(user.id, me.email ?? me.login_email, sid);
  }

  /** The ordinary login code: same sender, same limits. */
  async askPhone(user: AuthUser, phone10: string, ip: string): Promise<{ sent: true; expiresIn: number; resendAfter: number }> {
    if (hasPhone(user.phone)) throw conflict('इस खाते में मोबाइल नंबर पहले से है', undefined, 'This account already has a mobile number');
    return this.auth.sendOtp({ phone: phone10, purpose: 'LOGIN' }, ip);
  }

  async addPhone(user: AuthUser, dto: { phone: string; otp: string }, device: DeviceInfo): Promise<{ switched: false; phone: string } | ({ switched: true } & (VerifyResult | MfaChallenge))> {
    if (hasPhone(user.phone)) throw conflict('इस खाते में मोबाइल नंबर पहले से है', undefined, 'This account already has a mobile number');
    const { phone } = await this.auth.proveNumber(dto);
    const ip = device.ip ?? '';
    const into = await this.unique(() =>
      this.db.transaction(async (trx) => {
        const me = (await this.lock(trx, { id: user.id }))!;
        const other = await this.lock(trx, { phone });
        if (!other) {
          if (await isNumberBlocked(trx, phone, this.env)) throw new AppError('ACCOUNT_DISABLED');
          await trx('users').where({ id: me.id }).update({ phone, phone_verified: 1 });
          await this.audit.log({ actorId: me.id, actorRole: me.role, action: 'account.phone_add', entityType: 'user', entityId: me.id, after: { phone: maskPhone(phone) }, ip }, trx);
          return null;
        }
        if (other.status !== 'ACTIVE') throw new AppError('ACCOUNT_DISABLED');
        if (other.role === 'ADMIN' || other.role === 'SUPERVISOR') throw conflict('यह नंबर स्टाफ़ खाते का है। उसमें ईमेल पैनल से जुड़ेगी।', undefined, 'This number is a staff account. Its email is added from the panel.');
        if (other.login_email && other.login_email !== me.login_email) throw conflict(`इस नंबर के खाते में दूसरी ईमेल (${maskEmail(other.email ?? other.login_email)}) जुड़ी है। उसी ईमेल या मोबाइल नंबर से लॉगिन करें।`, undefined, `This number's account has another email (${maskEmail(other.email ?? other.login_email)}). Log in with that one or with the number.`);
        if (await this.used(trx, me)) throw conflict('इस नंबर का खाता पहले से है, और दोनों खातों में काम हो चुका है। कस्टमर केयर से कहें, वे देखकर जोड़ देंगे।', undefined, 'This number already has an account and both have been used. Ask customer care to join them.');
        await this.giveUp(trx, me, other);
        await trx('users').where({ id: other.id }).update({ email: me.email, login_email: me.login_email, login_email_at: trx.fn.now(), phone_verified: 1, last_login_at: trx.fn.now(), name: other.name ?? me.name });
        await this.audit.log({ actorId: other.id, actorRole: other.role, action: 'account.email_add', entityType: 'user', entityId: other.id, after: { email: maskEmail(me.login_email), joined: me.id }, ip }, trx);
        return other;
      }),
    );
    this.identity.invalidate(user.id);
    if (!into) return { switched: false, phone: localPhone(phone) };
    this.identity.invalidate(into.id);
    return { switched: true, ...(await this.auth.openSession({ id: into.id, name: into.name ?? user.name, phone: into.phone, role: into.role }, device, false)) };
  }

  /** An admin gives an account its login email. It still opens only with a code sent to that address. Who may do it is decided in PeopleService. */
  async setByAdmin(target: { id: number; role: Role }, email: string | null, actor: AuthUser, ip: string): Promise<void> {
    const key = email ? emailKey(email) : null;
    const old = await this.unique(() =>
      this.db.transaction(async (trx) => {
        const t = (await this.lock(trx, { id: target.id }))!;
        if (!key && !hasPhone(t.phone)) throw conflict('इस खाते में मोबाइल नंबर नहीं है। ईमेल हटाने पर कोई लॉगिन नहीं कर पाएगा।', undefined, 'This account has no mobile number. Without the email nobody could log in to it.');
        const other = key ? await this.lock(trx, { login_email: key }) : undefined;
        if (other && other.id !== t.id) {
          if (hasPhone(other.phone) || (await this.used(trx, other))) throw conflict(`यह ईमेल खाता #${other.id} में जुड़ी है`, undefined, `This email belongs to account #${other.id}`);
          await this.giveUp(trx, other, t);
        }
        if (t.login_email !== key) await trx('users').where({ id: t.id }).update({ email, login_email: key, login_email_at: null });
        await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: key ? 'account.email_set' : 'account.email_unset', entityType: 'user', entityId: t.id, before: { email: maskEmail(t.login_email) }, after: { email: maskEmail(email) }, ip }, trx);
        return t.login_email && t.login_email !== key ? (t.email ?? t.login_email) : null;
      }),
    );
    await this.notify
      .send({ userId: target.id, type: 'account.email', title: key ? 'आपके खाते में ईमेल जोड़ी गई' : 'आपके खाते से ईमेल हटाई गई', body: key ? `अब ${maskEmail(email)} से भी इसी खाते में लॉगिन होगा। यह आपकी नहीं है तो कस्टमर केयर को बताएँ।` : 'अब सिर्फ़ मोबाइल नंबर से लॉगिन होगा।', channels: ['IN_APP', 'PUSH'] })
      .catch(() => undefined);
    if (old) await this.shutOut(target.id, old);
  }

  private async lock(trx: Knex.Transaction, by: { id: number } | { login_email: string } | { phone: string }): Promise<Account | undefined> {
    return (await trx('users').where(by).forUpdate().first('id', 'phone', 'name', 'role', 'status', 'email', 'login_email')) as Account | undefined;
  }

  private async used(trx: Knex | Knex.Transaction, a: Account): Promise<boolean> {
    if (a.role !== 'CUSTOMER' || a.status !== 'ACTIVE') return true;
    if (await trx('wallets').where({ user_id: a.id }).where('balance', '<>', 0).first('id')) return true;
    for (const [table, column] of USED) if (await trx(table).where({ [column]: a.id }).first(column)) return true;
    return false;
  }

  /** The bag and the addresses go along; the empty account closes and frees its number and email. */
  private async giveUp(trx: Knex.Transaction, from: Account, into: Account): Promise<void> {
    const bag = (await trx('carts').where({ user_id: from.id }).first('id')) as { id: number } | undefined;
    if (bag) {
      const own = (await trx('carts').where({ user_id: into.id }).first('id')) as { id: number } | undefined;
      if (own) {
        await trx.raw(
          `INSERT INTO cart_items (cart_id, product_id, offer_id, variant_id, quantity, slot_date, slot_start)
             SELECT ?, product_id, offer_id, variant_id, quantity, slot_date, slot_start FROM cart_items WHERE cart_id = ?
           ON DUPLICATE KEY UPDATE quantity = GREATEST(cart_items.quantity, VALUES(quantity))`,
          [own.id, bag.id],
        );
        await trx('carts').where({ id: bag.id }).delete();
      } else await trx('carts').where({ id: bag.id }).update({ user_id: into.id });
    }
    await trx('addresses').where({ user_id: from.id }).update({ user_id: into.id, is_default: 0 });
    await trx('referrals').where({ referred_id: from.id }).delete(); // an old customer is nobody's new customer
    await trx('device_tokens').where({ user_id: from.id }).delete();
    await trx('push_subscriptions').where({ user_id: from.id }).delete();
    await trx('users').where({ id: from.id }).update({ phone: `DEL${from.id}`, name: null, email: null, login_email: null, login_email_at: null, phone_verified: 0, status: 'DELETED', disabled_at: trx.fn.now(), disable_reason: `joined to account ${into.id}` });
    await this.tokens.revokeAll(from.id, 'joined', trx);
    Log.info('account.joined', { from: from.id, into: into.id });
  }

  /** Two requests at once can both see the address free; the unique key lets one through. */
  private async unique<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (isDuplicateKey(e)) throw conflict('यह अभी-अभी दूसरे खाते में जुड़ गया। दोबारा कोशिश करें।', undefined, 'It was just added to another account. Please try again.');
      throw e;
    }
  }

  /** Whoever came in with the old address is out, and its owner hears of it in case somebody else did this. */
  private async shutOut(userId: number, address: string, except?: number): Promise<void> {
    await this.tokens.revokeAll(userId, 'email_changed', undefined, except);
    this.tellOldAddress(address);
  }
  private tellOldAddress(to: string): void {
    void this.mail
      .send({ to, subject: 'फतनपुर बाज़ार: यह ईमेल खाते से हट गई', text: 'अब इस ईमेल से आपके फतनपुर बाज़ार खाते में लॉगिन नहीं होगा। यह आपने नहीं किया तो इसी ईमेल का जवाब दें।\n\nThis email no longer opens your Fatanpur Bazaar account. If you did not do this, reply to this email.' })
      .catch((e: unknown) => Log.warn('mail.notice_failed', { err: String(e).slice(0, 120) }));
  }
}
