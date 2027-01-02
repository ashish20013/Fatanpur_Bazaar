'use client';

import { useState } from 'react';
import type { AuthUser, MailConfirm, MfaChallenge } from '@fb/shared-types';
import { contactWords } from '@fb/shared-types/dist/contact-words';
import type { Lang } from '@/lib/i18n';
import { post } from './LoginForm';
import { buttonClass } from './ui';

interface Done {
  user: AuthUser;
  redirect: string;
}

/** C315 — the email is written in an account that never proved it: the code sent to that account's number opens it. */
export function MailConfirmStep({ lang, ask, onDone, onBack }: { lang: Lang; ask: MailConfirm; onDone: (r: Done | MfaChallenge) => void; onBack: () => void }): React.ReactNode {
  const w = contactWords[lang];
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send(answer: { otp: string } | { fresh: true }): Promise<void> {
    setBusy(true);
    setErr(null);
    try {
      onDone(await post<Done | MfaChallenge>('mail-confirm', { ticket: ask.ticket, ...answer }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void send({ otp: code });
      }}
    >
      <h1 className="fb-display text-3xl text-ink">{w.confirmTitle}</h1>
      <p className="text-base text-ink-2">{ask.confirm === 'STAFF' ? w.confirmStaff(ask.phone) : w.confirmLink(ask.phone)}</p>
      <label className="block text-base font-semibold" htmlFor="fb-confirm-code">
        {w.code}
      </label>
      <input
        id="fb-confirm-code"
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={8}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        className="h-14 w-full rounded border border-line-2 bg-card px-3 text-center text-2xl tabular-nums tracking-[0.5em] outline-none focus:border-em-600"
      />
      {err ? (
        <p role="alert" className="text-base font-semibold text-danger">
          {err}
        </p>
      ) : null}
      <button type="submit" disabled={busy || code.length < 6} className={buttonClass('primary', 'lg', true)}>
        {w.confirmGo}
      </button>
      {ask.confirm === 'LINK' ? (
        <button type="button" disabled={busy} onClick={() => void send({ fresh: true })} className={buttonClass('secondary', 'md', true)}>
          {w.confirmNotMine}
        </button>
      ) : null}
      <button type="button" onClick={onBack} className={buttonClass('ghost', 'sm', true)}>
        {w.changeEmail}
      </button>
    </form>
  );
}
