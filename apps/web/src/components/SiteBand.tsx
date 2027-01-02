import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Testimonial } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { shops as nsShops } from '@/lib/i18n/ns/shops';

/**
 * v2 P3d, P13 — the band at the end of the page: customers' words, the owner's other bazaar, social links.
 * The shops come after it, in their own strip that stays at the bottom of the screen (ShopStrip).
 * Server-rendered, no client JS. Everything is switchable from Global Admin; an empty part renders nothing.
 */
export function SiteBand({
  lang,
  testimonials,
  social,
  otherBazaar = null,
}: {
  lang: Lang;
  testimonials: Testimonial[];
  social: { label: string; url: string }[];
  /** v2 P9e — the owner's "another bazaar" link (switch on + https link), else null */
  otherBazaar?: { nameHi: string; nameEn: string } | null;
}): ReactNode {
  const t = pickNs(lang, { shops: nsShops }).shops;
  if (!testimonials.length && !social.length && !otherBazaar) return null;
  return (
    <section aria-label={t.testimonials} className="mt-6 border-t border-line bg-[#F7F5F0]">
      <div className="fb-container space-y-5 py-5">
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
        {otherBazaar ? (
          <div className="flex flex-wrap items-center gap-x-6">
            {/* no prefetch: /dusra-bazaar only redirects out to the owner's link */}
            <Link href="/dusra-bazaar" prefetch={false} rel="nofollow" className="inline-flex min-h-12 items-center gap-1 text-base font-semibold text-em-700">
              {lang === 'en' ? otherBazaar.nameEn : otherBazaar.nameHi}
              <span aria-hidden="true">↗</span>
            </Link>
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
