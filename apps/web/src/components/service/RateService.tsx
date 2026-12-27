'use client';

import { useEffect, useState } from 'react';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { feedback as nsFeedback } from '@/lib/i18n/ns/feedback';
import { buttonClass } from '../ui';

type State = { can: boolean; mine: { rating: number; comment: string | null; waiting: boolean } | null };

/** C235 — the review of one finished booking (`refNo`), or of a school (`SL-<id>`). Shows nothing when he may not. */
export function RateService({ lang, refNo }: { lang: Lang; refNo: string }): React.ReactNode {
  const t = pickNs(lang, { f: nsFeedback }).f;
  const [s, setS] = useState<State | null>(null);
  const [stars, setStars] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  useEffect(() => void call<State>(`/feedback-state/${refNo}`).then(setS, () => undefined), [refNo]);

  async function send(): Promise<void> {
    setBusy(true);
    setErr(null);
    try {
      const r = await call<{ waiting: boolean }>('/feedback', { method: 'POST', body: { ref: refNo, rating: stars, comment: text.trim() || undefined } });
      setS({ can: false, mine: { rating: stars, comment: text.trim() || null, waiting: r.waiting } });
      setSent(true);
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  if (s?.mine)
    return (
      <section className="space-y-1 rounded border border-line bg-card p-4 text-base">
        {sent ? <p role="status" className="font-semibold text-em-700">{t.thanks}</p> : null}
        <p>
          <b>{t.yours}:</b> <span aria-label={t.star(s.mine.rating)} className="text-au-700">{'★'.repeat(s.mine.rating)}</span>
        </p>
        {s.mine.comment ? <p className="text-ink-2">{s.mine.comment}</p> : null}
        {s.mine.waiting ? <p className="text-sm text-ink-3">{t.waiting}</p> : null}
      </section>
    );
  if (!s?.can) return null;
  return (
    <section className="space-y-3 rounded border border-em-300 bg-card p-4" aria-labelledby="rate-h">
      <h2 id="rate-h" className="text-lg font-bold">{refNo.startsWith('SL-') ? t.rateSchool : t.rate}</h2>
      <div role="radiogroup" aria-labelledby="rate-h" className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={t.star(n)} onClick={() => setStars(n)} className={`h-12 w-12 text-3xl leading-none ${n <= stars ? 'text-au-700' : 'text-line-2'}`}>
            ★
          </button>
        ))}
      </div>
      {stars ? (
        <>
          <label className="block text-base">
            {t.words}
            <textarea rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} className="mt-1 w-full rounded border border-line-2 bg-card px-3 py-2 text-body" />
          </label>
          <button type="button" disabled={busy} onClick={() => void send()} className={buttonClass('primary', 'md', true)}>
            {t.send}
          </button>
        </>
      ) : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
    </section>
  );
}

/** A visitor is not asked: the page of a school is the same (cached) page for everybody, so the browser finds out who he is. */
export function RateSchool({ lang, id }: { lang: Lang; id: number }): React.ReactNode {
  return <RateService lang={lang} refNo={`SL-${id}`} />;
}
