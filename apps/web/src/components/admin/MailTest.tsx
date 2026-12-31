'use client';

import { useState } from 'react';
import { mailTestWords } from '@fb/shared-types/dist/contact-words';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';
import { Field, inputCls } from './form-kit';

type Answer = { sent: boolean; problem: { hi: string; en: string; detail: string | null } | null };

/** C305 — does the saved mailbox really send? One letter to an address the owner can open. */
export function MailTest({ lang }: { lang: Lang }): React.ReactNode {
  const t = mailTestWords[lang];
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (): Promise<void> => {
    setBusy(true);
    setRes(null);
    try {
      const r = await call<Answer>('/admin/mail/test', { method: 'POST', body: { to } });
      setRes(r.problem ? { ok: false, text: [r.problem[lang], r.problem.detail].filter(Boolean).join(' — ') } : { ok: true, text: t.sent(to) });
    } catch (e) {
      setRes({ ok: false, text: errText(e, lang) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label={t.to}>
        <input type="email" autoCapitalize="none" value={to} onChange={(e) => setTo(e.target.value)} maxLength={160} className={inputCls} />
      </Field>
      <button type="button" className={buttonClass('secondary', 'md')} disabled={busy || !to} onClick={() => void run()}>
        {busy ? t.busy : t.button}
      </button>
      {res ? <p role="status" className={`basis-full break-words text-base font-semibold ${res.ok ? 'text-em-700' : 'text-danger'}`}>{res.text}</p> : null}
    </div>
  );
}
