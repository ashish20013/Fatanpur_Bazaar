'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import type { AuthUser, ContactAsk, MfaChallenge, OtpSendResponse } from '@fb/shared-types';
import { contactWords } from '@fb/shared-types/dist/contact-words';
import { cleanEmail } from '@fb/shared-types/dist/email';
import { copiedOtp } from '@fb/shared-types/dist/otp-text';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { auth as nsAuth } from '@/lib/i18n/ns/auth';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { voiceGuide as nsVoiceGuide } from '@/lib/i18n/ns/voiceGuide';
import { safeNext } from '@/lib/safe-next';
import { GuideBar } from './GuideBar';
import { TypoHint } from './ContactAdd';
import { panelsOf } from '@/lib/panels';
import { Icon } from './icons';
import { buttonClass } from './ui';

/**
 * Phone + OTP, or email + code (C305). ⚠️ Yahan `role` naam ka koi field hai hi nahi — public registration
 * sirf CUSTOMER banata hai (§2). OTP kabhi response me nahi aata; dev me server log me jaata hai.
 */
interface VerifyOut {
  user: AuthUser;
  redirect: string;
  isNewUser: boolean;
  ask?: ContactAsk | null;
}

const LockStep = dynamic(() => import('./LockStep').then((m) => m.LockStep));
const AskContact = dynamic(() => import('./ContactAdd').then((m) => m.AskContact));

export async function post<T>(action: string, body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/auth/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'fb-web' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    // The browser's own text here is English ("Failed to fetch") and means nothing to somebody on
    // a village 3G connection that just dropped. Say what happened, in his language.
    throw new Error('इंटरनेट नहीं चल रहा — नेटवर्क देखकर दोबारा कोशिश करें');
  }
  const json = (await res.json().catch(() => null)) as {
    ok: boolean;
    data?: T;
    error?: { message: string };
  } | null;
  if (!res.ok || !json?.ok || !json.data) throw new Error(json?.error?.message ?? 'कुछ गड़बड़ हो गई');
  return json.data;
}

export function LoginForm({ lang, next, guideOn = false, mailOn = false }: { lang: Lang; next?: string; guideOn?: boolean; mailOn?: boolean }): React.ReactNode {
  const t = pickNs(lang, { auth: nsAuth, common: nsCommon, v: nsVoiceGuide });
  const w = contactWords[lang];
  const router = useRouter();
  const [by, setBy] = useState<'phone' | 'mail'>('phone');
  const mail = by === 'mail';
  const [email, setEmail] = useState('');
  const [ask, setAsk] = useState<{ kind: ContactAsk; to: string } | null>(null);
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [referral, setReferral] = useState('');
  // v2 P8b — a code that came with an invite link (/r/CODE → cookie fb_ref) is filled in and marked LINK
  const [refFromLink, setRefFromLink] = useState(false);
  useEffect(() => {
    const m = /(?:^|;\s*)fb_ref=([A-Z2-9]{6,12})/.exec(document.cookie);
    if (m) {
      setReferral(m[1]!);
      setRefFromLink(true);
    }
  }, []);
  const [cooldown, setCooldown] = useState(0);
  const [sent, setSent] = useState(0);
  const [canPaste, setCanPaste] = useState(false);
  useEffect(() => setCanPaste(Boolean(navigator.clipboard?.readText)), []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /*
   * Where staff land after logging in.
   *
   * A customer goes straight through — one more screen between him and his shopping is one more
   * chance to leave. Staff get asked, because the shopkeeper and his admin also buy their own
   * groceries here, and until now the panel swallowed them: signing in on their own phone dropped
   * them into an orders dashboard with no way back to the shop except by editing the URL.
   *
   * ⚠️ The check happens AFTER the OTP, never before it, and that is deliberate. Asking "staff or
   * customer?" from the phone number alone would answer a question nobody should be able to ask
   * the shop: type a number, see whether the staff option appears, and you have learnt who works
   * here. A2 requires the send/verify replies to be identical for a registered and an unregistered
   * number for exactly this reason. Once the OTP is verified the person has proved the number is
   * theirs, and the two buttons cost them one tap.
   */
  const [lock, setLock] = useState<MfaChallenge | null>(null);
  const [choice, setChoice] = useState<{ user: AuthUser; redirect: string } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  // C304 — the code fills itself. The keyboard's own offer needs only autocomplete; this is Chrome's one-tap question,
  // which Chrome asks when the SMS ends in "@fatanpurbazaar.com #123456".
  useEffect(() => {
    if (step !== 'otp' || mail || !('OTPCredential' in window)) return;
    const stop = new AbortController();
    navigator.credentials.get({ otp: { transport: ['sms'] }, signal: stop.signal } as CredentialRequestOptions).then(
      (c) => {
        const code = copiedOtp((c as unknown as { code?: string } | null)?.code ?? '');
        if (code) setOtp(code);
      },
      () => undefined,
    );
    return () => stop.abort();
  }, [step, sent, mail]);

  /** A code that was copied in WhatsApp or in the mail. */
  async function paste(): Promise<void> {
    const code = copiedOtp(await navigator.clipboard.readText().catch(() => ''));
    setErr(code ? null : mail ? w.pasteNone : t.auth.pasteNone);
    if (code) setOtp(code);
  }

  async function send(): Promise<void> {
    const address = mail ? cleanEmail(email) : null;
    if (mail ? !address : !/^[6-9]\d{9}$/.test(phone)) {
      setErr(mail ? w.emailWrong : t.auth.phoneHint);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const r = await (address ? post<OtpSendResponse>('mail-send', { email: address }) : post<OtpSendResponse>('otp-send', { phone }));
      if (address) setEmail(address);
      setCooldown(r.resendAfter ?? 60);
      setStep('otp');
      setSent((n) => n + 1);
    } catch (e) {
      setErr(e instanceof Error ? e.message : t.common.error);
    } finally {
      setBusy(false);
    }
  }

  async function verify(): Promise<void> {
    // 6 digits for every customer; 8 only for the Play-review / staging test numbers (the API
    // accepts 6–8 and decides). A 6-only box made those fixed codes impossible to type.
    if (!/^\d{6,8}$/.test(otp)) {
      setErr(t.auth.otp);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const r = await post<VerifyOut | MfaChallenge>(mail ? 'mail-verify' : 'otp-verify', {
        ...(mail ? { email } : { phone }),
        otp,
        canAsk: true,
        referralCode: referral.trim() || undefined,
        referralSource: referral.trim() ? (refFromLink ? 'LINK' : 'CODE') : undefined,
      });
      if ('mfa' in r) {
        setLock(r);
        return;
      }
      // ⚠️ Redirect backend ke role se aata hai — client apna role tay nahi karta.
      // ⚠️ `next` is sanitised: only same-site paths (no //host, no scheme) — no open redirect.
      if (r.user.role === 'CUSTOMER') {
        const to = safeNext(next) ?? r.redirect;
        if (r.ask) setAsk({ kind: r.ask, to });
        else go(to);
        return;
      }
      // Staff choose. This is presentation only — which screens they may actually open is decided
      // by the guards on the server, and picking "shop as a customer" takes nothing away from them.
      setChoice({ user: r.user, redirect: r.redirect });
    } catch (e) {
      setErr(e instanceof Error ? e.message : t.common.error);
    } finally {
      setBusy(false);
    }
  }

  const field =
    'h-12 w-full rounded border border-line-2 bg-card px-3 text-body outline-none transition-colors duration-150 focus:border-em-600';

  function go(to: string): void {
    router.replace(to);
    router.refresh();
  }

  if (ask && !choice) {
    return (
      <AskContact
        kind={ask.kind}
        lang={lang}
        onDone={({ switched }) => {
          if (switched && switched.user.role !== 'CUSTOMER') setChoice(switched);
          else go(ask.to);
        }}
      />
    );
  }
  if (lock && !choice) return <LockStep lang={lang} challenge={lock} onDone={(r) => setChoice(r)} onBack={() => { setLock(null); setStep('phone'); setOtp(''); }} />;

  if (choice) {
    const panels = panelsOf(choice.user.roles, lang);
    return (
      <div className="space-y-4">
        <div>
          <h1 className="fb-display text-3xl text-ink">{t.auth.welcomeBack(choice.user.name || '')}</h1>
          <p className="mt-1 text-base text-ink-2">{t.auth.choose}</p>
        </div>
        {panels.map((p) => (
          <button key={p.href} type="button" onClick={() => location.assign(p.href)} className="fb-choice">
            <span className="fb-choice-ico">
              <Icon name={p.icon} size={20} />
            </span>
            <span className="min-w-0">
              <span className="block text-body font-semibold text-ink">{panels.length > 1 ? p.label : choice.user.role === 'ADMIN' ? t.auth.goPanel : t.auth.goPanelStaff}</span>
              {panels.length === 1 ? <span className="block text-sm text-ink-3">{choice.user.role === 'SELLER' ? t.auth.goPanelHintSeller : t.auth.goPanelHint}</span> : null}
            </span>
            <Icon name="chevron-right" size={18} className="ml-auto shrink-0 text-ink-3" />
          </button>
        ))}
        <button type="button" onClick={() => go(safeNext(next) ?? '/')} className="fb-choice">
          <span className="fb-choice-ico">
            <Icon name="shopping-bag" size={20} />
          </span>
          <span className="min-w-0">
            <span className="block text-body font-semibold text-ink">{t.auth.goShop}</span>
            <span className="block text-sm text-ink-3">{t.auth.goShopHint}</span>
          </span>
          <Icon name="chevron-right" size={18} className="ml-auto shrink-0 text-ink-3" />
        </button>
        <p className="text-sm text-ink-3">{t.auth.switchAnytime}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="fb-display text-3xl text-ink">{t.auth.login}</h1>
        <p className="mt-1 text-base text-ink-2">{mail ? w.mailLead : t.auth.lead}</p>
      </div>
      {guideOn && !mail ? <GuideBar lang={lang} text={step === 'phone' ? t.v.phone : t.v.otp} step={step} words={t.v} /> : null}

      {step === 'phone' ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="block text-base font-semibold" htmlFor={mail ? 'fb-mail-login' : 'fb-phone-login'}>
            {mail ? w.email : t.auth.phone}
          </label>
          {mail ? (
            <>
              <input
                id="fb-mail-login"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={160}
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="naam@gmail.com"
                className={field}
              />
              <TypoHint value={email} lang={lang} onFix={setEmail} />
            </>
          ) : null}
          <div className={mail ? 'hidden' : 'flex h-12 items-center overflow-hidden rounded border border-line-2 bg-card focus-within:border-em-600'}>
            <span className="grid h-full place-items-center border-r border-line bg-paper-2 px-3 text-body font-semibold text-ink-2">
              +91
            </span>
            <input
              id="fb-phone-login"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={10}
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
              placeholder="98765 43210"
              className="h-full min-w-0 flex-1 bg-transparent px-3 text-lg tabular-nums tracking-wide outline-none"
            />
          </div>
          <button type="submit" disabled={busy} className={buttonClass('primary', 'lg', true)}>
            {mail ? w.sendCode : t.auth.sendOtp} <Icon name="arrow-right" size={18} />
          </button>
          {mailOn ? (
            <button
              type="button"
              onClick={() => {
                setBy(mail ? 'phone' : 'mail');
                setErr(null);
                setCooldown(0);
              }}
              className="mx-auto flex min-h-12 items-center gap-1.5 text-base font-semibold text-em-700"
            >
              <Icon name={mail ? 'phone' : 'mail'} size={16} /> {mail ? w.byPhone : w.byMail}
            </button>
          ) : null}
        </form>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <p className="flex flex-wrap items-center gap-2 text-base text-ink-2">
            {mail ? w.codeSent(email) : t.auth.otpSent(`+91 ${phone}`)}
            <button
              type="button"
              onClick={() => {
                setStep('phone');
                setOtp('');
                setErr(null);
              }}
              className="font-semibold text-em-700 underline underline-offset-2"
            >
              {mail ? w.changeEmail : t.auth.changeNumber}
            </button>
          </p>
          <label className="block text-base font-semibold" htmlFor="fb-otp">
            {mail ? w.code : t.auth.otp}
          </label>
          <input
            id="fb-otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            autoFocus
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
            placeholder="• • • • • •"
            className={`${field} h-14 text-center text-2xl tabular-nums tracking-[0.5em]`}
          />
          {mail ? <p className="text-sm text-ink-3">{w.lookInSpam}</p> : null}
          {canPaste ? (
            <button type="button" onClick={() => void paste()} className={buttonClass('secondary', 'md', true)}>
              {t.auth.paste}
            </button>
          ) : null}
          <details open={refFromLink ? true : undefined} className="group rounded border border-line bg-paper/60 px-3 py-2">
            <summary className="cursor-pointer list-none text-base font-semibold text-em-800">
              <Icon name="user-plus" size={16} className="mr-1 inline" /> {t.auth.referralAsk}
            </summary>
            <div className="mt-2 space-y-2">
              <input
                value={referral}
                onChange={(e) => {
                  setReferral(e.target.value.toUpperCase());
                  setRefFromLink(false);
                }}
                placeholder={t.auth.referral}
                aria-label={t.auth.referral}
                className={field}
              />
            </div>
          </details>
          <button type="submit" disabled={busy} className={buttonClass('primary', 'lg', true)}>
            {t.auth.verify} <Icon name="arrow-right" size={18} />
          </button>
          <button
            type="button"
            disabled={cooldown > 0 || busy}
            onClick={() => void send()}
            className={buttonClass('ghost', 'sm', true)}
          >
            {cooldown > 0 ? t.auth.resendIn(cooldown) : t.auth.resend}
          </button>
        </form>
      )}

      {err ? (
        <p
          role="alert"
          className="rounded border border-[#f3c9c4] bg-[#fdf0ee] px-3 py-2 text-base font-semibold text-danger"
        >
          {err}
        </p>
      ) : null}
      {/* <p className="text-sm text-ink-3">{t.auth.terms}</p> */}
    </div>
  );
}
