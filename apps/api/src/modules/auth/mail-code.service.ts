import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import bcrypt from 'bcryptjs';
import { emailKey, maskEmail } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { AppError, notFound } from '../../common/errors';
import { Log } from '../../common/logger';
import { loginOtp } from '../../common/utils/ids';
import { RateLimitService } from '../identity/rate-limit.service';
import { MailService } from '../mail/mail.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';

const BCRYPT_COST = 8;
/** "no such code" must take as long as a real compare */
const DUMMY_HASH = bcrypt.hashSync('000000', BCRYPT_COST);
/** mail can take a few minutes to arrive, so longer than the SMS code */
const TTL_SEC = 600;
const RESEND_SEC = 60;
const MAX_ATTEMPTS = 5;

interface Row {
  id: number;
  code_hash: string;
  attempts: number;
  expires_at: Date;
}

/** C305 — six-digit codes sent by email. The SMS / WhatsApp codes (auth.service) are a different table and stay untouched. */
@Injectable()
export class MailCodeService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly limiter: RateLimitService,
    private readonly mail: MailService,
    private readonly notify: NotificationService,
  ) {}

  async assertOn(): Promise<void> {
    if (!(await this.settings.feature('mail_login'))) throw notFound();
  }

  /** `userId`: the code adds this address to that account. Without it the code logs in. One never works as the other. */
  async send(email: string, userId: number | null, ip: string): Promise<{ sent: true; expiresIn: number; resendAfter: number }> {
    await this.assertOn();
    const key = emailKey(email);
    await this.limiter.hit(`mail:send:${key}`, 4, 900);
    await this.limiter.hit(`mail:send:ip:${ip}`, 30, 900);
    // nobody may fill one mailbox, nor use up the day's letters of the whole shop from one place
    await this.limiter.hit(`mail:day:${key}`, 12, 86_400);
    await this.limiter.hit(`mail:day:ip:${ip}`, 100, 86_400);
    if (await this.db('mail_otps').where({ email: key }).where('created_at', '>', this.db.raw('NOW() - INTERVAL ? SECOND', [RESEND_SEC])).first('id')) {
      throw new AppError('OTP_COOLDOWN', {}, { headers: { 'Retry-After': String(RESEND_SEC) } });
    }
    await this.assertDailyRoom();
    const code = loginOtp();
    const [id] = await this.db('mail_otps').insert({ email: key, user_id: userId, code_hash: await bcrypt.hash(code, BCRYPT_COST), ip_address: ip.slice(0, 45), expires_at: this.db.raw('DATE_ADD(NOW(), INTERVAL ? SECOND)', [TTL_SEC]) });
    try {
      await this.mail.send({ to: email, ...codeMail(code, userId !== null, TTL_SEC / 60) });
    } catch (e) {
      await this.db('mail_otps').where({ id }).update({ consumed_at: this.db.fn.now() });
      Log.error('mail.code_failed', { to: maskEmail(email), err: String(e).slice(0, 200) });
      throw new AppError('MAIL_SEND_FAILED');
    }
    return { sent: true, expiresIn: TTL_SEC, resendAfter: RESEND_SEC };
  }

  /** Throws unless this is the newest code for this address and purpose. A right code is used up here. */
  async prove(email: string, otp: string, userId: number | null): Promise<string> {
    await this.assertOn();
    const key = emailKey(email);
    await this.limiter.hit(`mail:verify:${key}`, 10, 900);
    const row = (await this.db('mail_otps').where({ email: key, user_id: userId }).whereNull('consumed_at').orderBy('id', 'desc').first('id', 'code_hash', 'attempts', 'expires_at')) as Row | undefined;
    if (!row) {
      await bcrypt.compare(otp, DUMMY_HASH);
      throw new AppError('OTP_INVALID', { n: 0 });
    }
    if (new Date(row.expires_at).getTime() < Date.now()) throw new AppError('OTP_EXPIRED');
    // counted before the compare, so guesses sent all at once cannot share one attempt
    const counted = await this.db('mail_otps').where({ id: row.id }).whereNull('consumed_at').where('attempts', '<', MAX_ATTEMPTS).increment('attempts', 1);
    if (!counted) throw new AppError('OTP_TOO_MANY');
    if (!(await bcrypt.compare(otp, row.code_hash))) throw new AppError('OTP_INVALID', { n: Math.max(0, MAX_ATTEMPTS - row.attempts - 1) });
    if (!(await this.db('mail_otps').where({ id: row.id }).whereNull('consumed_at').update({ consumed_at: this.db.fn.now() }))) throw new AppError('OTP_INVALID', { n: 0 });
    return key;
  }

  /** The mailbox has a daily limit of its own; past ours, people use their number instead of waiting for a letter that never comes. */
  private async assertDailyRoom(): Promise<void> {
    const max = await this.settings.int('mail_otp_daily_max', 300);
    const [{ n }] = (await this.db('mail_otps').whereRaw('created_at >= CURDATE()').count({ n: '*' })) as { n: number }[];
    if (Number(n) < max) return;
    const day = new Date().toISOString().slice(0, 10);
    await this.notify.sendToOwner({ type: 'mail.daily_max', title: 'ईमेल कोड की रोज़ की सीमा पूरी', body: `आज ${max} कोड जा चुके हैं। अब लोग मोबाइल नंबर से लॉगिन करेंगे। सीमा सेटिंग → लॉगिन में है।`, linkUrl: '/admin/settings', channels: ['IN_APP', 'PUSH'], dedupeKey: `mail-max:${day}` }).catch(() => undefined);
    throw new AppError('MAIL_SEND_FAILED');
  }
}

/** The code comes first in the subject: it can be read from the notification without opening the mail. */
export function codeMail(code: string, linking: boolean, minutes: number): { subject: string; text: string; html: string } {
  const what = linking ? { hi: 'इस कोड से यह ईमेल आपके खाते में जुड़ेगी।', en: 'This code adds this email to your account.' } : { hi: 'इस कोड से फतनपुर बाज़ार में लॉगिन करें।', en: 'Use this code to log in to Fatanpur Bazaar.' };
  const care = { hi: `${minutes} मिनट तक चलेगा। यह कोड किसी को न बताएँ, हमारे स्टाफ़ को भी नहीं। आपने नहीं माँगा तो इस ईमेल को छोड़ दें।`, en: `Valid for ${minutes} minutes. Never tell it to anybody, not even our staff. If you did not ask for it, ignore this email.` };
  return {
    subject: `${code} आपका फतनपुर बाज़ार कोड है`,
    text: `${code}\n\n${what.hi}\n${care.hi}\n\n${what.en}\n${care.en}\n`,
    html: `<div style="background:#f7f5f0;padding:24px 12px;font-family:Arial,'Noto Sans Devanagari',sans-serif;color:#26312b"><div style="max-width:440px;margin:0 auto;background:#ffffff;border:1px solid #e6e1d6;border-radius:8px;padding:24px"><p style="margin:0 0 16px;font-size:18px;font-weight:bold;color:#166b3c">फतनपुर बाज़ार</p><p style="margin:0;font-size:16px">${what.hi}</p><p style="margin:20px 0;font-size:34px;font-weight:bold;letter-spacing:6px">${code}</p><p style="margin:0 0 16px;font-size:14px;line-height:1.6">${care.hi}</p><p style="margin:0;font-size:13px;line-height:1.6;color:#5d6862">${what.en} ${care.en}</p></div></div>`,
  };
}
