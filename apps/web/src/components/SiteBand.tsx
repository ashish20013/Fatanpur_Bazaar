import Link from 'next/link';
import type { ReactNode } from 'react';
import type { RateBoardSummary, ShopCard, Testimonial } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { shops as nsShops } from '@/lib/i18n/ns/shops';

/**
 * v2 P3d — the band just above the footer line (MASTER §6, §9): the dukan patti, customers' words and
 * social links. Server-rendered, ZERO client JS (home budget): the strip moves with CSS only, stops
 * under a finger / mouse / keyboard focus, and stands still (scrollable in its own box) for
 * prefers-reduced-motion. Everything is switchable from Global Admin; an empty part renders nothing.
 */
export function SiteBand({
  lang,
  shops,
  testimonials,
  social,
  stripOn,
  rates = [],
  schools = false,
  otherBazaar = null,
  rides = false,
}: {
  lang: Lang;
  shops: ShopCard[];
  testimonials: Testimonial[];
  social: { label: string; url: string }[];
  stripOn: boolean;
  /** v2 P9a — rate boards that are switched on (farm, mandi, gold/silver) */
  rates?: RateBoardSummary[];
  /** v2 P9b-2 — school / coaching listings switched on */
  schools?: boolean;
  /** v2 P9e — the owner's "another bazaar" link (switch on + https link), else null */
  otherBazaar?: { nameHi: string; nameEn: string } | null;
  /** v2 P10b — bike / auto / taxi booking is on */
  rides?: boolean;
}): ReactNode {
  const t = pickNs(lang, { shops: nsShops }).shops;
  const name = (s: ShopCard): string => (lang === 'hi' ? (s.nameHi ?? s.name) : s.name);
  const showStrip = stripOn && shops.length > 0;
  if (!showStrip && !testimonials.length && !social.length && !rates.length && !schools && !otherBazaar && !rides) return null;
  // Short lists stand still (a 2-item marquee only looks broken); long ones loop seamlessly.
  const moving = shops.length >= 4;
  const chip = (s: ShopCard, hidden: boolean): ReactNode => (
    <li key={`${hidden ? 'd' : 's'}-${s.slug}`} className="shrink-0" aria-hidden={hidden || undefined}>
      <Link
        href={`/dukan/${s.slug}`}
        tabIndex={hidden ? -1 : undefined}
        className="inline-flex min-h-12 items-center gap-2 rounded-full border border-line bg-white px-4 text-base font-semibold text-ink no-underline hover:border-g-700"
      >
        {name(s)}
        <span className="text-sm font-normal text-ink-3">{t.items(s.itemCount)}</span>
      </Link>
    </li>
  );
  return (
    <section aria-label={t.strip} className="mt-6 border-t border-line bg-[#F7F5F0]">
      <div className="fb-container space-y-5 py-5">
        {showStrip ? (
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h2 className="text-lg font-bold">{t.strip}</h2>
              <Link href="/dukan" className="text-base font-semibold text-em-700">
                {t.allShops}
              </Link>
            </div>
            <div className={moving ? 'fb-patti' : 'fb-scroll-x'}>
              <ul className={moving ? 'fb-patti-track' : 'flex gap-2'} style={moving ? { animationDuration: `${Math.max(20, shops.length * 5)}s` } : undefined}>
                {shops.map((s) => chip(s, false))}
                {moving ? shops.map((s) => chip(s, true)) : null}
              </ul>
            </div>
          </div>
        ) : null}
        {testimonials.length ? (
          <div>
            <h2 className="mb-2 text-lg font-bold">{t.testimonials}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {testimonials.slice(0, 3).map((x) => (
                <li key={x.id} className="rounded-lg border border-line bg-white p-4">
                  {x.rating ? (
                    <p className="text-base text-au-600" aria-label={`${x.rating}/5`}>
                      {'★'.repeat(x.rating)}
                      <span className="text-line-2">{'★'.repeat(5 - x.rating)}</span>
                    </p>
                  ) : null}
                  <blockquote className="mt-1 text-base text-ink-2">“{lang === 'en' && x.textEn ? x.textEn : x.textHi}”</blockquote>
                  <p className="mt-2 text-sm font-semibold text-ink-3">
                    — {x.name}
                    {x.village ? `, ${x.village}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {schools || otherBazaar || rides ? (
          <div className="flex flex-wrap items-center gap-x-6">
            {rides ? (
              <Link href="/sawari" className="inline-flex min-h-12 items-center text-base font-semibold text-em-700">
                {lang === 'en' ? 'Book a ride' : 'सवारी बुक करें'}
              </Link>
            ) : null}
            {schools ? (
              <Link href="/school" className="inline-flex min-h-12 items-center text-base font-semibold text-em-700">
                {t.schools}
              </Link>
            ) : null}
            {otherBazaar ? (
              // no prefetch: /dusra-bazaar only redirects out to the owner's link
              <Link href="/dusra-bazaar" prefetch={false} rel="nofollow" className="inline-flex min-h-12 items-center gap-1 text-base font-semibold text-em-700">
                {lang === 'en' ? otherBazaar.nameEn : otherBazaar.nameHi}
                <span aria-hidden="true">↗</span>
              </Link>
            ) : null}
          </div>
        ) : null}
        {rates.length ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-base font-semibold text-ink-2">{t.rates}:</span>
            {rates.map((r) => (
              <Link key={r.slug} href={`/bhav/${r.slug}`} className="inline-flex min-h-12 items-center text-base font-semibold text-em-700">
                {lang === 'hi' ? r.nameHi : r.nameEn}
              </Link>
            ))}
          </div>
        ) : null}
        {social.length ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-base font-semibold text-ink-2">{t.follow}:</span>
            {social.map((s) => (
              <a key={s.label} href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center text-base font-semibold text-em-700">
                {s.label}
              </a>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
