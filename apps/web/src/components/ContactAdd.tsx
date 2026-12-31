'use client';

import { useEffect, useState } from 'react';
import type { AuthUser, ContactAsk, OtpSendResponse } from '@fb/shared-types';
import { contactWords } from '@fb/shared-types/dist/contact-words';
import { cleanEmail, emailTypo } from '@fb/shared-types/dist/email';
import { copiedOtp } from '@fb/shared-types/dist/otp-text';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from './ui';

export interface Added {
  /** the number already had an account: he is in that one now */
  switched?: { user: AuthUser; redirect: string };
}

/** "ram@gmial.com" → one tap puts it right. Nothing when the address looks fine. */
export function TypoHint({ value, lang, onFix }: { value: string; lang: Lang; onFix: (e: string) => void }): React.ReactNode {
  const right = emailTypo(value);
  return right ? (
    <button type="button" onClick={() => onFix(right)} className="min-h-12 text-left text-base font-semibold text-em-700 underline underline-offset-2">
      {contactWords[lang].didYouMean(right)}
    </button>
  ) : null;
}

/** C305 — adds a proved number or email to the account that is logged in. Used once after a login, and in the profile. */
export function ContactAdd({ kind, lang, start = '', onDone, onCancel }: { kind: ContactAsk; lang: Lang; start?: string; onDone: (a: Added) => void; onCancel: () => void }): React.ReactNode {
  const w = contactWords[lang];
  const mail = kind === 'EMAIL';
  const [to, setTo] = useState(start);
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'to' | 'code'>('to');
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [canPaste, setCanPaste] = useState(false);
  useEffect(() => setCanPaste(Boolean(navigator.clipboard?.readText)), []);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  async function run(job: () => Promise<void>): Promise<void> {
    setBusy(true);
    setErr(null);
    try {
      await job();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  function send(): void {
    const value = mail ? cleanEmail(to) : /^[6-9]\d{9}$/.test(to) ? to : null;
    if (!value) return setErr(mail ? w.emailWrong : w.phoneHint);
    void run(async () => {
      const r = await call<OtpSendResponse>(`/auth/link/${mail ? 'mail' : 'phone'}/send`, { method: 'POST', body: mail ? { email: value } : { phone: value } });
      setTo(value);
      setWait(r.resendAfter);
      setStep('code');
    });
  }
  function verify(): void {
    if (!/^\d{6,8}$/.test(otp)) return setErr(w.code);
    void run(async () => {
      if (mail) {
        await call('/auth/link/mail/verify', { method: 'POST', body: { email: to, otp } });
        onDone({});
        return;
      }
      // may come back with a new login, so it goes through the route that keeps the cookies
      const res = await fetch('/api/auth/link-phone', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fb-web' }, body: JSON.stringify({ phone: to, otp }), credentials: 'same-origin' });
      const json = (await res.json().catch(() => null)) as { ok: boolean; data?: { switched: boolean; user?: AuthUser; redirect?: string }; error?: { message: string; messageEn?: string } } | null;
      if (!json?.ok || !json.data) {
        setErr((lang === 'en' ? json?.error?.messageEn : null) ?? json?.error?.message ?? errText(null, lang));
        return;
      }
      onDone(json.data.switched && json.data.user ? { switched: { user: json.data.user, redirect: json.data.redirect ?? '/' } } : {});
    });
  }
  async function paste(): Promise<void> {
    const code = copiedOtp(await navigator.clipboard.readText().catch(() => ''));
    setErr(code ? null : w.pasteNone);
    if (code) setOtp(code);
  }

  const field = 'h-12 w-full rounded border border-line-2 bg-card px-3 text-body outline-none focus:border-em-600';
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (step === 'to') send();
        else verify();
      }}
    >
      {step === 'to' ? (
        <>
          <label className="block text-base font-semibold" htmlFor="fb-contact">
            {mail ? w.email : w.phone}
          </label>
          {mail ? (
            <input id="fb-contact" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={160} value={to} onChange={(e) => setTo(e.target.value)} placeholder="naam@gmail.com" className={field} />
          ) : (
            <input id="fb-contact" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} value={to} onChange={(e) => setTo(e.target.value.replace(/\D/g, ''))} placeholder={w.phoneHint} className={`${field} tabular-nums`} />
          )}
          {mail ? <TypoHint value={to} lang={lang} onFix={setTo} /> : null}
          <button type="submit" disabled={busy} className={buttonClass('primary', 'md', true)}>
            {w.sendCode}
          </button>
        </>
      ) : (
        <>
          <p className="text-base text-ink-2">
            {w.codeSent(mail ? to : `+91 ${to}`)} {mail ? w.lookInSpam : ''}
          </p>
          <label className="block text-base font-semibold" htmlFor="fb-contact-code">
            {w.code}
          </label>
          <input id="fb-contact-code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} autoFocus value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} className={`${field} h-14 text-center text-2xl tabular-nums tracking-[0.4em]`} />
          {canPaste ? (
            <button type="button" onClick={() => void paste()} className={buttonClass('secondary', 'md', true)}>
              {w.paste}
            </button>
          ) : null}
          <button type="submit" disabled={busy} className={buttonClass('primary', 'md', true)}>
            {w.verify}
          </button>
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => { setStep('to'); setOtp(''); setErr(null); }}>
              {mail ? w.changeEmail : w.changeNumber}
            </button>
            <button type="button" disabled={wait > 0 || busy} className={buttonClass('ghost', 'sm')} onClick={send}>
              {wait > 0 ? w.resendIn(wait) : w.resend}
            </button>
          </div>
        </>
      )}
      {err ? (
        <p role="alert" className="text-base font-semibold text-danger">
          {err}
        </p>
      ) : null}
      <button type="button" onClick={onCancel} className={buttonClass('ghost', 'md', true)}>
        {w.skip}
      </button>
    </form>
  );
}

/** Shown once in the life of an account, right after a login. */
export function AskContact({ kind, lang, onDone }: { kind: ContactAsk; lang: Lang; onDone: (a: Added) => void }): React.ReactNode {
  const w = contactWords[lang];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="fb-display text-2xl text-ink">{kind === 'EMAIL' ? w.askEmailTitle : w.askPhoneTitle}</h1>
        <p className="mt-1 text-base text-ink-2">{kind === 'EMAIL' ? w.askEmail : w.askPhone}</p>
      </div>
      <ContactAdd kind={kind} lang={lang} onDone={onDone} onCancel={() => onDone({})} />
      <p className="text-sm text-ink-3">{w.onceNote}</p>
    </div>
  );
}
