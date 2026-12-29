'use client';

import { useCallback, useEffect, useState } from 'react';
import { lockWords } from '@fb/shared-types/dist/accounts';
import type { MfaSetup, MfaStatus } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { Badge, buttonClass } from '../ui';
import { Field, inputCls, Notice } from './form-kit';
import { LockQr, PaperCodes } from './LockSetup';

/** C268 — turn the second lock on or off for yourself, and print new paper codes. */
export function SecondLock({ lang }: { lang: Lang }): React.ReactNode {
  const t = lockWords[lang];
  const [s, setS] = useState<MfaStatus | null>(null);
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [paper, setPaper] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<MfaStatus>('/auth/mfa').then(setS, (e: unknown) => setErr(errText(e, lang))), [lang]);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(fn: () => Promise<void>): Promise<void> {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      setCode('');
      await load();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  const send = <T,>(what: string, body: object = {}): Promise<T> => call<T>(`/auth/mfa/${what}`, { method: 'POST', body });
  const codeBox = (label: string): React.ReactNode => (
    <Field label={label}>
      <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" maxLength={16} className={`${inputCls} max-w-56 tabular-nums`} />
    </Field>
  );

  if (!s) return <Notice err={err} />;
  if (paper) return <PaperCodes lang={lang} codes={paper} onKept={() => setPaper(null)} />;
  return (
    <div className="space-y-4">
      <p className="text-base">{t.lead}</p>
      <p className="flex items-center gap-2 text-base">
        <Badge tone={s.enabled ? 'ok' : 'warn'}>{s.enabled ? t.on : t.off}</Badge>
        {s.enabled ? <span className="text-ink-2">{t.paperLeft(s.backupLeft)}</span> : null}
      </p>
      {s.compulsory ? <p className="text-base text-ink-2">{t.mustHave}</p> : null}
      <Notice err={err} />
      {!s.enabled && !setup ? (
        <button type="button" disabled={busy} className={buttonClass('primary', 'md')} onClick={() => void run(async () => setSetup(await send<MfaSetup>('start')))}>
          {t.start}
        </button>
      ) : null}
      {!s.enabled && setup ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await send<{ backupCodes: string[] }>('enable', { code });
              setSetup(null);
              setPaper(r.backupCodes);
            });
          }}
        >
          <LockQr lang={lang} setup={setup} />
          {codeBox(t.code)}
          <button type="submit" disabled={busy || code.length < 6} className={buttonClass('primary', 'md')}>
            {t.confirm}
          </button>
        </form>
      ) : null}
      {s.enabled ? (
        <div className="space-y-3 border-t border-line pt-4">
          {codeBox(t.codeOrPaper)}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || code.length < 6} className={buttonClass('secondary', 'sm')} onClick={() => void run(async () => setPaper((await send<{ backupCodes: string[] }>('backup-codes', { code })).backupCodes))}>
              {t.newPaper}
            </button>
            {s.compulsory ? null : (
              <button type="button" disabled={busy || code.length < 6} className={buttonClass('ghost', 'sm')} onClick={() => void run(() => send('disable', { code }))}>
                {t.turnOff}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
