import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { reviews as nsReviews } from '@/lib/i18n/ns/reviews';

export interface ReviewRow {
  rating: number;
  comment: string | null;
  createdAt: string;
  name: string | null;
  /** a service review: the work it was for */
  what?: string | null;
}
export interface ReviewSummary {
  avg: string;
  count: number;
  stars: Record<'1' | '2' | '3' | '4' | '5', number>;
}

const date = (iso: string, lang: Lang): string => new Date(iso).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

/** One review: stars, first name, date, words (plain text — never HTML). */
export function ReviewItem({ r, lang }: { r: ReviewRow; lang: Lang }): ReactNode {
  const t = pickNs(lang, { reviews: nsReviews });
  return (
    <li className="grid gap-1 border-b border-line py-3 last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-base text-au-700" aria-label={`${r.rating} / 5`}>{'★'.repeat(r.rating)}<span className="text-line-2">{'★'.repeat(5 - r.rating)}</span></span>
        <span className="text-base font-semibold">{r.name ?? t.reviews.customer}</span>
        <span className="text-sm text-ink-3">{r.what ? `${r.what} · ` : ''}{date(r.createdAt, lang)}</span>
      </div>
      {r.comment ? <p className="whitespace-pre-line text-body text-ink-2">{r.comment}</p> : null}
    </li>
  );
}

/** Star bars: how many of each star — server-rendered, no script. */
export function ReviewBars({ s, lang }: { s: ReviewSummary; lang: Lang }): ReactNode {
  const t = pickNs(lang, { reviews: nsReviews });
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div>
        <p className="fb-price text-4xl">{s.avg}</p>
        <p className="text-sm text-ink-3">{t.reviews.outOf(s.avg, s.count)}</p>
      </div>
      <ul className="grid min-w-48 flex-1 gap-1" aria-label={t.reviews.outOf(s.avg, s.count)}>
        {(['5', '4', '3', '2', '1'] as const).map((k) => (
          <li key={k} className="flex items-center gap-2 text-sm">
            <span className="w-6 tabular-nums">{k}★</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-paper-2">
              <span className="block h-full rounded-full bg-au-400" style={{ width: `${s.count ? Math.round((s.stars[k] / s.count) * 100) : 0}%` }} />
            </span>
            <span className="w-8 text-right tabular-nums text-ink-3">{s.stars[k]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Product page section: summary + the newest few + "सभी रिव्यू देखें (n)" (A9 / MASTER §6). */
export function ReviewsBlock({ lang, slug, summary, latest }: { lang: Lang; slug: string; summary: ReviewSummary | null; latest: ReviewRow[] }): ReactNode {
  const t = pickNs(lang, { reviews: nsReviews });
  return (
    <section aria-labelledby="reviews-h" className="space-y-3 rounded-2xl border border-line bg-card p-4">
      <h2 id="reviews-h" className="text-xl font-bold">{t.reviews.title}</h2>
      {summary && summary.count > 0 ? (
        <>
          <ReviewBars s={summary} lang={lang} />
          <ul>{latest.map((r, i) => <ReviewItem key={i} r={r} lang={lang} />)}</ul>
          {summary.count > latest.length ? (
            <Link href={`/product/${slug}/reviews`} className="inline-flex min-h-12 items-center text-base font-semibold text-em-700">
              {t.reviews.allReviews(summary.count)} →
            </Link>
          ) : null}
        </>
      ) : (
        <p className="text-base text-ink-3">{t.reviews.none} {t.reviews.howTo}</p>
      )}
    </section>
  );
}
