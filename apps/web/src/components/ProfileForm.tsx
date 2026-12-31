'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, errText, savePrefs } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { account as nsAccount } from '@/lib/i18n/ns/account';
import { auth as nsAuth } from '@/lib/i18n/ns/auth';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { lang as nsLang } from '@/lib/i18n/ns/lang';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { contactWords } from '@fb/shared-types/dist/contact-words';
import { ContactAdd } from './ContactAdd';
import { buttonClass } from './ui';

interface Profile {
  id: number;
  name: string | null;
  phone: string;
  email: string | null;
  language: 'hi' | 'en';
  referralCode: string | null;
}

/** ⚠️ Yahan `role` bhejne ka koi rasta nahi — API ka schema use girata hai (§2 layer 2). */
export function ProfileForm({ lang, profile, mailOn }: { lang: Lang; profile: Profile; mailOn: boolean }): React.ReactNode {
  const t = pickNs(lang, { account: nsAccount, auth: nsAuth, common: nsCommon, lang: nsLang, staff: nsStaff });
  const router = useRouter();
  const [name, setName] = useState(profile.name ?? '');
  const [language, setLanguage] = useState<'hi' | 'en'>(profile.language);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = 'h-12 w-full rounded border border-line px-3 text-body outline-none focus:border-g-600';

  async function save(): Promise<void> {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await call('/users/me', { method: 'PATCH', body: { name: name.trim() || undefined, language } });
      await savePrefs({ lang: language });
      setMsg(t.staff.saved);
      router.refresh();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <LoginContacts lang={lang} phone={profile.phone} email={profile.email} mailOn={mailOn} />
    <div className="fb-card space-y-3 p-3">
      <div>
        <label className="mb-1 block text-base font-semibold" htmlFor="pf-name">
          {t.auth.name}
        </label>
        <input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} className={field} />
      </div>
      <fieldset>
        <legend className="mb-1 text-base font-semibold">{t.lang.hi} / {t.lang.en}</legend>
        <div className="flex gap-2">
          {(['hi', 'en'] as const).map((l) => (
            <label key={l} className={`flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded border ${language === l ? 'border-g-600 bg-g-50' : 'border-line'}`}>
              <input type="radio" name="lang" className="h-5 w-5" checked={language === l} onChange={() => setLanguage(l)} />
              {l === 'hi' ? t.lang.hi : t.lang.en}
            </label>
          ))}
        </div>
      </fieldset>
      {profile.referralCode ? (
        <p className="text-base text-ink-2">
          {t.account.referralCode}: <span className="font-bold tracking-wider">{profile.referralCode}</span>
        </p>
      ) : null}
      <button type="button" disabled={busy} onClick={() => void save()} className={buttonClass('primary', 'md', true)}>
        {busy ? t.common.saving : t.common.save}
      </button>
      {msg ? <p className="text-base text-ok">{msg}</p> : null}
      {err ? <p className="text-base text-danger">{err}</p> : null}
    </div>
    </>
  );
}

/** C305 — the number and the email that open this account. Each is added with a code. */
function LoginContacts({ lang, phone, email, mailOn }: { lang: Lang; phone: string; email: string | null; mailOn: boolean }): React.ReactNode {
  const w = contactWords[lang];
  const router = useRouter();
  const [open, setOpen] = useState<'PHONE' | 'EMAIL' | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});

  async function remove(): Promise<void> {
    if (!window.confirm(w.removeSure)) return;
    try {
      await call('/auth/link/mail', { method: 'DELETE' });
      setMsg({});
      router.refresh();
    } catch (e) {
      setMsg({ err: errText(e, lang) });
    }
  }
  const row = (kind: 'PHONE' | 'EMAIL', value: string, canChange: boolean): React.ReactNode => (
    <div className="space-y-2 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-words text-base">
          <span className="block text-sm text-ink-3">{kind === 'PHONE' ? w.phone : w.email}</span>
          <span className={value ? 'font-semibold tabular-nums' : 'text-ink-3'}>{value || w.none}</span>
        </p>
        {canChange && open !== kind ? (
          <span className="flex gap-2">
            <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => { setOpen(kind); setMsg({}); }}>
              {value ? w.change : w.add}
            </button>
            {value && phone ? (
              <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => void remove()}>
                {w.remove}
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
      {open === kind ? (
        <ContactAdd
          kind={kind}
          lang={lang}
          onCancel={() => setOpen(null)}
          onDone={({ switched }) => {
            setOpen(null);
            setMsg({ ok: switched ? w.joined : w.added });
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
  return (
    <section className="fb-card p-3">
      <h2 className="text-lg font-semibold">{w.loginWith}</h2>
      <p className="text-sm text-ink-3">{w.loginWithNote}</p>
      <div className="divide-y divide-line">
        {row('PHONE', phone && `+91 ${phone}`, !phone)}
        {mailOn || email ? row('EMAIL', email ?? '', mailOn) : null}
      </div>
      {msg.ok ? <p role="status" className="text-base font-semibold text-ok">{msg.ok}</p> : null}
      {msg.err ? <p role="alert" className="text-base font-semibold text-danger">{msg.err}</p> : null}
    </section>
  );
}
