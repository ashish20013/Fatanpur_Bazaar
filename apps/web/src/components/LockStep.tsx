'use client';

import { useEffect, useState } from 'react';
import { lockWords } from '@fb/shared-types/dist/accounts';
import type { AuthUser, MfaChallenge, MfaSetup } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { LockQr, PaperCodes } from './admin/LockSetup';
import { post } from './LoginForm';
import { buttonClass } from './ui';

interface Done {
  user: AuthUser;
  redirect: string;
}

/** C268 — after a staff member's OTP: the authenticator code, or first setting the lock up where it is compulsory. */
export function LockStep({ lang, challenge, onDone, onBack }: { lang: Lang; challenge: MfaChallenge; onDone: (r: Done) => void; onBack: () => void }): React.ReactNode {
  const t = lockWords[lang];
  const first = challenge.mfa === 'SETUP';
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [paper, setPaper] = useState<{ codes: string[]; done: Done } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const said = (e: unknown): void => setErr(e instanceof Error ? e.message : String(e));
  useEffect(() => {
    if (first) post<MfaSetup>('mfa-setup', { ticket: challenge.ticket }).then(setSetup, said);
  }, [first, challenge.ticket]);

  async function send(): Promise<void> {
    setBusy(true);
    setErr(null);
    try {
      const r = await post<Done & { backupCodes?: string[] }>(first ? 'mfa-confirm' : 'mfa-verify', { ticket: challenge.ticket, code: code.trim() });
      if (r.backupCodes) setPaper({ codes: r.backupCodes, done: r });
      else onDone(r);
    } catch (e) {
      said(e);
    } finally {
      setBusy(false);
    }
  }

  if (paper) return <PaperCodes lang={lang} codes={paper.codes} label={t.open} onKept={() => onDone(paper.done)} />;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <h1 className="fb-display text-3xl text-ink">{t.title}</h1>
      <p className="text-base text-ink-2">{first ? `${t.mustHave} ${t.lead}` : t.ask}</p>
      {setup ? <LockQr lang={lang} setup={setup} /> : null}
      <label className="block text-base font-semibold" htmlFor="fb-lock-code">
        {first ? t.code : t.codeOrPaper}
      </label>
      <input
        id="fb-lock-code"
        autoFocus
        autoComplete="one-time-code"
        maxLength={16}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className="h-14 w-full rounded border border-line-2 bg-card px-3 text-2xl tabular-nums tracking-widest outline-none focus:border-em-600"
      />
      {first ? null : <p className="text-sm text-ink-3">{t.lost}</p>}
      {err ? (
        <p role="alert" className="text-base font-semibold text-danger">
          {err}
        </p>
      ) : null}
      <button type="submit" disabled={busy || code.trim().length < 6} className={buttonClass('primary', 'lg', true)}>
        {t.open}
      </button>
      <button type="button" onClick={onBack} className={buttonClass('ghost', 'sm', true)}>
        {lang === 'hi' ? 'वापस' : 'Back'}
      </button>
    </form>
  );
}
