import Link from 'next/link';
import type { ReactNode } from 'react';
import type { JoinRole } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { join as nsJoin } from '@/lib/i18n/ns/join';

/**
 * v2 P13 (owner 25 Dec): every registration — here and in the menu, nowhere else — then the one line below.
 *
 * One line, at the very bottom of the page.
 *
 * The call-to-order offer and the app button moved to the sticky strip, which is where the person
 * who needs them can actually see them — nobody scrolls a shop to the end looking for help. What
 * is left is a credit, and a credit belongs at the end of the page in the smallest type on the
 * site. It is not sticky and never follows the customer: it appears when someone reaches the
 * bottom, which is the only moment it is worth anything.
 *
 * The address is deliberately not here (the owner's decision); it still reaches Google through the
 * LocalBusiness structured data the public layout emits on every page.
 */
export function Footer({ lang, credit, joins = [] }: { lang: Lang; credit: { name: string; email: string }; joins?: JoinRole[] }): ReactNode {
  // ⚠️ The credit line is fixed ENGLISH on the owner's instruction — it never translates,
  //    in Hindi or any other language. So it is written literally here, NOT through i18n.
  const t = pickNs(lang, { join: nsJoin }).join;
  const link = 'inline-flex min-h-11 items-center text-base text-[#e9e4d6] no-underline hover:text-au-300 hover:underline';
  const year = new Date().getFullYear();
  // The maker's name comes from settings; fall back to the house name so the credit is never blank.
  const maker = credit.name?.trim() || 'ASK Infotech';
  return (
    <footer className="mt-3 bg-night text-[#e9e4d6]">
      {joins.length ? (
        <nav aria-label={t.title} className="fb-container pb-2 pt-6">
          <h2 className="mb-1 text-lg font-bold text-white">
            <Link href="/judein" prefetch={false} className="inline-flex min-h-11 items-center text-white no-underline hover:underline">{t.title}</Link>
          </h2>
          <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {joins.map((r) => (
              <li key={r}>
                <Link href={`/judein#${r.toLowerCase()}`} prefetch={false} className={link}>{t.role[r]}</Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {/* One thin line (owner's instruction). The only reason it is not razor-thin is the sticky
          call strip pinned to the bottom of the viewport — the line has to clear it, or it hides
          underneath with no scroll position that reveals it. So: a small top/bottom pad, plus just
          enough bottom clearance for the strip + the phone's home indicator. */}
      <p className="fb-container py-2 pb-[calc(env(safe-area-inset-bottom)+8px)] text-center text-[12px] leading-snug text-[#c9c5b8]">
        © {year} Fatanpur Bazaar All Rights Reserved · Developed by{' '}
        {credit.email ? (
          <a
            href={`mailto:${credit.email}`}
            className="text-[#e9e4d6] no-underline underline-offset-2 hover:text-au-300 hover:underline"
          >
            {maker}
          </a>
        ) : (
          maker
        )}
      </p>
    </footer>
  );
}
