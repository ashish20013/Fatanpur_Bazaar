'use client';

import { useEffect, useId, useState } from 'react';
import type { OrderReviewTarget } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { feedback as nsFeedback } from '@/lib/i18n/ns/feedback';
import { buttonClass } from '../ui';

type State = { can: boolean; mine: { rating: number; comment: string | null; waiting: boolean } | null };

type Mine = NonNullable<State['mine']>;

/** Five stars, a few words, sent; afterwards what he said. The same box for a booking, a school, a product and a rider. */
export function RateBox({ lang, title, start = null, named = false, send }: { lang: Lang; title: string; start?: Mine | null; /** several boxes together: say which one this answer was for */ named?: boolean; send: (rating: number, comment: string | undefined) => Promise<{ waiting: boolean }> }): React.ReactNode {
  const t = pickNs(lang, { f: nsFeedback }).f;
  const id = useId();
  const [mine, setMine] = useState<Mine | null>(start);
  const [stars, setStars] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function go(): Promise<void> {
    setBusy(true);
    setErr(null);
    try {
      const { waiting } = await send(stars, text.trim() || undefined);
      setMine({ rating: stars, comment: text.trim() || null, waiting });
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  if (mine)
    return (
      <section className="space-y-1 rounded border border-line bg-card p-4 text-base">
        {stars ? <p role="status" className="font-semibold text-em-700">{t.thanks}</p> : null}
        <p>
          <b>{named ? title : t.yours}:</b> <span aria-label={t.star(mine.rating)} className="text-au-700">{'★'.repeat(mine.rating)}</span>
        </p>
        {mine.comment ? <p className="text-ink-2">{mine.comment}</p> : null}
        {mine.waiting ? <p className="text-sm text-ink-3">{t.waiting}</p> : null}
      </section>
    );
  return (
    <section className="space-y-3 rounded border border-em-300 bg-card p-4" aria-labelledby={id}>
      <h2 id={id} className="text-lg font-bold">{title}</h2>
      <div role="radiogroup" aria-labelledby={id} className="flex gap-1">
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
          <button type="button" disabled={busy} onClick={() => void go()} className={buttonClass('primary', 'md', true)}>
            {t.send}
          </button>
        </>
      ) : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
    </section>
  );
}

/** C235 — the review of one finished booking (`refNo`), or of a school (`SL-<id>`). Shows nothing when he may not. */
export function RateService({ lang, refNo }: { lang: Lang; refNo: string }): React.ReactNode {
  const t = pickNs(lang, { f: nsFeedback }).f;
  const [s, setS] = useState<State | null>(null);
  useEffect(() => void call<State>(`/feedback-state/${refNo}`).then(setS, () => undefined), [refNo]);
  if (!s || (!s.can && !s.mine)) return null;
  return <RateBox lang={lang} title={refNo.startsWith('SL-') ? t.rateSchool : t.rate} start={s.mine} send={(rating, comment) => call<{ waiting: boolean }>('/feedback', { method: 'POST', body: { ref: refNo, rating, comment } })} />;
}

/** C239 — every item of a delivered order is rated by itself (it shows on the product), and the rider who brought it. */
export function RateOrder({ lang, orderNumber, targets }: { lang: Lang; orderNumber: string; targets: OrderReviewTarget[] }): React.ReactNode {
  const t = pickNs(lang, { f: nsFeedback }).f;
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">{t.rate}</h2>
      {targets.map((x) => {
        const name = lang === 'hi' ? (x.nameHi ?? x.name) : x.name;
        return <RateBox key={`${x.type}${x.id}`} lang={lang} title={x.type === 'RIDER' ? t.rider(name) : name} named start={x.mine} send={async (rating, comment) => ({ waiting: (await call<{ flagged: boolean }>(`/orders/${orderNumber}/review`, { method: 'POST', body: { targetType: x.type, targetId: x.id, rating, comment } })).flagged })} />;
      })}
    </div>
  );
}

/** A visitor is not asked: the page of a school is the same (cached) page for everybody, so the browser finds out who he is. */
export function RateSchool({ lang, id }: { lang: Lang; id: number }): React.ReactNode {
  return <RateService lang={lang} refNo={`SL-${id}`} />;
}
