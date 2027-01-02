'use client';

import { useEffect, useState } from 'react';
import type { CardExtras, ReviewSubject, ReviewSummaryView, ServiceReview } from '@fb/shared-types';
import { call } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { feedback as nsFeedback } from '@/lib/i18n/ns/feedback';
import { ReviewBars, ReviewItem } from '../ReviewsBlock';
import { buttonClass } from '../ui';

type Data = ReviewSummaryView & { items: ServiceReview[] };

/** C235 — who said what, inside the service itself: open on its own page (`wide`), behind one tap on a card of a list. */
export function ServiceReviews({ lang, subject, id, rating, wide = false }: { lang: Lang; subject: ReviewSubject; id: number; rating?: CardExtras['rating']; wide?: boolean }): React.ReactNode {
  const t = pickNs(lang, { f: nsFeedback }).f;
  const [d, setD] = useState<Data | null>(null);
  const [open, setOpen] = useState(wide);
  const [failed, setFailed] = useState(false);
  const load = (page: number): void =>
    void call<Data>(`/feedback/${subject}/${id}?page=${page}`).then(
      (x) => setD((old) => (page === 1 || !old ? x : { ...x, items: [...old.items, ...x.items.filter((i) => !old.items.some((o) => o.id === i.id))] })),
      () => setFailed(true),
    );
  useEffect(() => {
    if (open && !d) load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!wide && !rating) return <p className="text-sm text-ink-3">{t.none}</p>;
  const body = d ? (
    d.count ? (
      <div className="space-y-2">
        <ReviewBars s={d} lang={lang} />
        <ul>
          {d.items.map((r) => (
            <ReviewItem key={r.id} r={r} lang={lang} />
          ))}
        </ul>
        {d.items.length < d.count ? (
          <button type="button" onClick={() => load(Math.floor(d.items.length / 10) + 1)} className={buttonClass('ghost', 'md', true)}>
            {t.more}
          </button>
        ) : null}
      </div>
    ) : (
      <p className="text-base text-ink-3">{t.none}</p>
    )
  ) : failed ? null : (
    <div className="fb-skeleton h-16" aria-hidden="true" />
  );
  if (wide)
    return (
      <section aria-labelledby={`rev-${id}`} className="space-y-3 rounded border border-line bg-card p-4">
        <h2 id={`rev-${id}`} className="text-lg font-bold">{t.reviews}</h2>
        {body}
      </section>
    );
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex min-h-11 items-center gap-1 text-base font-semibold">
        <span aria-hidden="true" className="text-au-700">★</span> {t.count(rating!.avg, rating!.count)} <span className="text-em-700 underline">{t.open}</span>
      </button>
      {open ? body : null}
    </div>
  );
}
