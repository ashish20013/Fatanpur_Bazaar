import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ShopCard } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { shops as nsShops } from '@/lib/i18n/ns/shops';

/**
 * v2 P13 (owner 25 Dec) — "हमारी दुकानें", one slim line that stays at the bottom of the screen and comes to rest above
 * the footer. CSS only (`position: sticky`, home budget): it sits above the bag bar, and gives way where a page has a
 * pay bar of its own (`data-bottom-bar`: bag, checkout). The names move, stop under a finger, and stand still for
 * prefers-reduced-motion.
 */
export function ShopStrip({ lang, shops }: { lang: Lang; shops: ShopCard[] }): ReactNode {
  const t = pickNs(lang, { shops: nsShops }).shops;
  // Short lists stand still (a 2-item marquee only looks broken); long ones loop seamlessly.
  const moving = shops.length >= 4;
  const item = (s: ShopCard, copy: boolean): ReactNode => (
    <li key={`${copy ? 'd' : 's'}-${s.slug}`} className="shrink-0" aria-hidden={copy || undefined}>
      <Link href={`/dukan/${s.slug}`} prefetch={false} tabIndex={copy ? -1 : undefined} className="inline-flex h-12 items-center px-3 text-base font-semibold text-ink no-underline hover:text-em-700">
        {lang === 'hi' ? (s.nameHi ?? s.name) : s.name}
      </Link>
    </li>
  );
  return (
    <nav aria-label={t.strip} className="fb-shops">
      <div className="fb-container flex items-center">
        <Link href="/dukan" prefetch={false} className="inline-flex h-12 shrink-0 items-center border-r border-line-2 pr-3 text-base font-bold text-em-700 no-underline">
          {t.strip}
        </Link>
        <div className={`min-w-0 flex-1 ${moving ? 'fb-patti' : 'fb-scroll-x'}`}>
          <ul className={moving ? 'fb-patti-track' : 'flex'} style={moving ? { animationDuration: `${Math.max(20, shops.length * 5)}s` } : undefined}>
            {shops.map((s) => item(s, false))}
            {moving ? shops.map((s) => item(s, true)) : null}
          </ul>
        </div>
      </div>
    </nav>
  );
}
