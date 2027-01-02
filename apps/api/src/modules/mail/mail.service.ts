import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { sha256 } from '../../common/utils/hash';
import { Log } from '../../common/logger';
import { SettingsService } from '../settings/settings.service';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}
/** What the panel shows when the mail server refuses, in words the owner can act on. */
export interface MailProblem {
  code: 'NOT_SET' | 'LOGIN' | 'UNREACHABLE' | 'REFUSED';
  hi: string;
  en: string;
  /** the server's own answer, without anything secret */
  detail: string | null;
}

class MailNotSet extends Error {}
const NOT_SET: MailProblem = { code: 'NOT_SET', hi: 'पहले सेटिंग में ईमेल (SMTP) का सर्वर, पोर्ट (465 या 587), यूज़र और पासवर्ड भरकर सहेजें', en: 'Fill in and save the email (SMTP) server, port (465 or 587), user and password in Settings first', detail: null };
const PORTS = new Set([465, 587, 2525]);

/** C305 — our own mailbox over SMTP. Host, user and password come from the panel (Settings → Email). */
@Injectable()
export class MailService implements OnModuleInit, OnModuleDestroy {
  private open: { key: string; from: string; transport: Transporter } | null = null;
  constructor(private readonly settings: SettingsService) {}

  onModuleInit(): void {
    this.settings.registerEnableGuard('feature_mail_login_enabled', async () => (await this.problem())?.hi ?? null);
  }
  onModuleDestroy(): void {
    this.open?.transport.close();
  }

  async send(m: Mail): Promise<void> {
    const c = await this.connection();
    if (!c) throw new MailNotSet();
    await c.transport.sendMail({ from: { name: await this.settings.str('site_name', 'Fatanpur Bazaar'), address: c.from }, ...m, headers: { 'Auto-Submitted': 'auto-generated' } });
  }

  /** Logs in at the mail server without sending anything. Null = it works. */
  async problem(): Promise<MailProblem | null> {
    const c = await this.connection();
    if (!c) return NOT_SET;
    try {
      await c.transport.verify();
      return null;
    } catch (e) {
      return explain(e);
    }
  }

  private async connection(): Promise<{ transport: Transporter; from: string } | null> {
    const host = await this.settings.str('smtp_host');
    const user = await this.settings.str('smtp_user');
    const pass = await this.settings.secret('smtp_password');
    if (!host || !user || !pass) return null;
    const port = await this.settings.int('smtp_port', 465);
    if (!PORTS.has(port)) return null;
    const from = (await this.settings.str('smtp_from')) || user;
    const key = sha256([host, port, user, pass, from].join('\n'));
    if (this.open?.key !== key) {
      this.open?.transport.close();
      const transport = createTransport({ host, port, secure: port === 465, requireTLS: port !== 465, auth: { user, pass }, pool: true, maxConnections: 2, connectionTimeout: 6_000, greetingTimeout: 6_000, socketTimeout: 9_000, tls: { minVersion: 'TLSv1.2' } });
      this.open = { key, from, transport };
    }
    return this.open;
  }
}

export function explain(e: unknown): MailProblem {
  if (e instanceof MailNotSet) return NOT_SET;
  const err = e as { code?: string; response?: string; message?: string };
  const detail = (err.response ?? err.message ?? '').replace(/\s+/g, ' ').slice(0, 160) || null;
  Log.warn('mail.refused', { code: err.code ?? null, detail });
  if (err.code === 'EAUTH') return { code: 'LOGIN', hi: 'मेल सर्वर ने लॉगिन नहीं माना: यूज़र, पासवर्ड या सर्वर का नाम ग़लत है। Zoho का भारत वाला खाता हो तो सर्वर smtppro.zoho.in रखें, और दो-चरण वाला लॉगिन चालू हो तो App Password डालें', en: 'The mail server refused the login: wrong user, password or server name. For a Zoho account in India use smtppro.zoho.in, and with two-step login on use an App Password', detail };
  if (['EDNS', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED', 'ENOTFOUND'].includes(err.code ?? '')) return { code: 'UNREACHABLE', hi: 'मेल सर्वर तक पहुँच नहीं हुई: सर्वर का नाम या पोर्ट (465 / 587) जाँचें', en: 'The mail server could not be reached: check the server name and the port (465 / 587)', detail };
  return { code: 'REFUSED', hi: 'मेल सर्वर ने ईमेल नहीं ली', en: 'The mail server did not take the email', detail };
}
