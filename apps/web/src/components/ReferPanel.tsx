'use client';

import { useState } from 'react';
import type { MyReferrals } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { refer as nsRefer } from '@/lib/i18n/ns/refer';
import { buttonClass } from './ui';

/** v2 P8b (A43) — the customer's invite page: code, link, share, and how far each friend got. */
export function ReferPanel({ lang, data }: { lang: Lang; data: MyReferrals }): React.ReactNode {
  const t = pickNs(lang, { refer: nsRefer }).refer;
  const [copied, setCopied] = useState(false);
  const link = data.link ?? '';
  const msg = t.message(link);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const share = async (): Promise<void> => {
    if (typeof navigator.share === 'function') await navigator.share({ text: msg }).catch(() => undefined);
    else await copy();
  };
  const stat = (n: number, label: string): React.ReactNode => (
    <div className="fb-card p-3 text-center">
      <p className="text-xl font-bold tabular-nums">{n}</p>
      <p className="text-sm text-ink-3">{label}</p>
    </div>
  );
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t.title}</h1>
      <p className="text-base text-ink-2">{t.how(data.reward, data.minOrder)}</p>
      <div className="fb-card space-y-3 p-4">
        <p className="text-sm text-ink-3">{t.yourCode}</p>
        <p className="text-2xl font-bold tracking-widest">{data.code ?? '—'}</p>
        {link ? (
          <>
            <p className="text-sm text-ink-3">{t.yourLink}</p>
            <p className="break-all text-base">{link}</p>
            <div className="flex flex-wrap gap-2">
              <a href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" className={buttonClass('primary', 'md')}>
                {t.whatsapp}
              </a>
              <button type="button" onClick={() => void share()} className={buttonClass('secondary', 'md')}>
                {t.share}
              </button>
              <button type="button" onClick={() => void copy()} className={buttonClass('ghost', 'md')}>
                {copied ? t.copied : t.copy}
              </button>
            </div>
          </>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stat(data.counts.opens, t.opens)}
        {stat(data.counts.signups, t.signups)}
        {stat(data.counts.ordered, t.ordered)}
        {stat(data.counts.rewarded, t.rewarded)}
      </div>
      <p className="text-lg font-bold text-em-700 tabular-nums">{t.earned(data.earned)}</p>
      <section className="space-y-2">
        <h2 className="text-lg font-bold">{t.friends}</h2>
        {data.friends.length === 0 ? (
          <p className="fb-card p-4 text-base text-ink-2">{t.none}</p>
        ) : (
          <ul className="fb-card divide-y divide-line">
            {data.friends.map((f, i) => (
              <li key={i} className="flex items-center justify-between gap-2 p-3 text-base">
                <span>{f.name}</span>
                <span className={`text-sm font-semibold ${f.stage === 'REWARDED' ? 'text-em-700' : 'text-ink-2'}`}>{t.stage[f.stage]}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
