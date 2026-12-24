'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { WithdrawalHome, WithdrawalView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { formatDate, rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { cashOut as nsCash } from '@/lib/i18n/ns/cashOut';
import { buttonClass } from './ui';

/** C181 — wallet money to his own bank or UPI: ask, see where it stands, take it back while it has not been sent. */
export function BankRequest({ lang, home }: { lang: Lang; home: WithdrawalHome }): React.ReactNode {
  const t = pickNs(lang, { c: nsCash }).c;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ amount: home.available, method: 'BANK' as 'BANK' | 'UPI', holder: '', account: '', again: '', ifsc: '', upi: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = home.items.find((x) => x.status === 'REQUESTED');
  const can = home.enabled && !waiting && Number(home.available) >= Number(home.min);
  const act = async (fn: () => Promise<unknown>, ok: string | null): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg(ok ? { ok: true, text: ok } : null);
      setOpen(false);
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang) });
    } finally {
      setBusy(false);
    }
  };
  const send = (): void => {
    if (f.method === 'BANK' && f.account !== f.again) return setMsg({ ok: false, text: t.mismatch });
    const dest = f.method === 'BANK' ? { method: 'BANK', holder: f.holder, account: f.account, ifsc: f.ifsc } : { method: 'UPI', holder: f.holder, upi: f.upi };
    void act(() => call<WithdrawalView>('/users/me/wallet/withdrawals', { method: 'POST', body: { amount: f.amount.trim(), dest } }), t.sent);
  };
  const field = (key: 'amount' | 'holder' | 'account' | 'again' | 'ifsc' | 'upi', label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}): React.ReactNode => (
    <label className="block space-y-1">
      <span className="text-sm font-semibold text-ink-3">{label}</span>
      <input required autoComplete="off" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} className="h-12 w-full rounded border border-line-2 bg-card px-3 text-body" {...extra} />
    </label>
  );
  if (!home.enabled && !home.items.length) return null;
  return (
    <section className="fb-card space-y-3 p-4">
      <h2 className="text-lg font-bold">{t.title}</h2>
      {home.enabled ? <p className="text-base text-ink-2">{t.lead(rupees(home.available))} {t.bonus}</p> : null}
      {msg ? <p role={msg.ok ? 'status' : 'alert'} className={`text-base font-semibold ${msg.ok ? 'text-em-700' : 'text-danger'}`}>{msg.text}</p> : null}
      {can && !open ? <button type="button" onClick={() => { setF({ ...f, amount: home.available }); setMsg(null); setOpen(true); }} className={buttonClass('secondary', 'md')}>{t.open}</button> : null}
      {can && open ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {field('amount', t.amount, { inputMode: 'decimal', pattern: '[0-9]{1,7}([.][0-9]{1,2})?' })}
          <div className="flex gap-2" role="radiogroup" aria-label={t.title}>
            {(['BANK', 'UPI'] as const).map((m) => (
              <label key={m} className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-lg border text-base font-semibold ${f.method === m ? 'border-em-700 bg-em-50' : 'border-line-2'}`}>
                <input type="radio" name="wd-method" className="sr-only" checked={f.method === m} onChange={() => setF({ ...f, method: m })} />
                {m === 'BANK' ? t.bank : t.upi}
              </label>
            ))}
          </div>
          {field('holder', t.holder, { minLength: 2, maxLength: 100 })}
          {f.method === 'BANK' ? (
            <>
              {field('account', t.account, { inputMode: 'numeric', pattern: '[0-9]{9,18}' })}
              {field('again', t.again, { inputMode: 'numeric', pattern: '[0-9]{9,18}' })}
              {field('ifsc', t.ifsc, { pattern: '[A-Za-z]{4}0[A-Za-z0-9]{6}', maxLength: 11, autoCapitalize: 'characters' })}
            </>
          ) : (
            field('upi', t.upiId, { maxLength: 100, pattern: '[A-Za-z0-9._\\-]{2,}@[A-Za-z][A-Za-z0-9.\\-]+' })
          )}
          <p className="text-sm text-ink-3">{t.held}</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className={buttonClass('primary', 'md')}>{t.send}</button>
            <button type="button" onClick={() => setOpen(false)} className={buttonClass('ghost', 'md')}>{t.close}</button>
          </div>
        </form>
      ) : null}
      {home.items.length ? (
        <div>
          <h3 className="text-base font-bold">{t.mine}</h3>
          <ul className="divide-y divide-line">
            {home.items.map((x) => (
              <li key={x.number} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block text-base font-semibold">{t.status[x.status]}</span>
                  <span className="block text-sm text-ink-3">{formatDate(x.createdAt, lang)} · {x.hint}{x.reference ? ` · UTR ${x.reference}` : ''}{x.note ? ` · ${x.note}` : ''}</span>
                </span>
                <span className="fb-price">{rupees(x.amount)}</span>
                {x.status === 'REQUESTED' ? <button type="button" disabled={busy} onClick={() => void act(() => call(`/users/me/wallet/withdrawals/${x.number}/cancel`, { method: 'POST', body: {} }), null)} className={buttonClass('ghost', 'md')}>{t.cancel}</button> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
