import Link from 'next/link';
import type { ReactNode } from 'react';
import type { PartnerCard } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { shops as nsShops } from '@/lib/i18n/ns/shops';

/**
 * v2 P13 (owner 25 Dec) — "हमारी दुकानें", one slim line that stays at the bottom of the screen and comes to rest above
 * the footer. CSS only (`position: sticky`, home budget): it is the lowest line, the bag bar stands on it (C264), and it gives way where a page has a
 * pay bar of its own (`data-bottom-bar`: bag, checkout). The names move, stop under a finger, and stand still for
 * prefers-reduced-motion. C313: everybody accepted is in it — shops, medical stores, centres, doctors, workers. C228 (owner 27 Dec): half as tall, and it moves as soon as the names fill the line.
 */
export function ShopStrip({ lang, shops }: { lang: Lang; shops: PartnerCard[] }): ReactNode {
  const t = pickNs(lang, { shops: nsShops }).shops;
  // The server cannot measure text, so the width is reckoned from the letters: about 7 px each, 16 px around a name.
  const wide = shops.reduce((a, s) => a + (s.nameHi ?? s.name).length * 7 + 16, 0);
  const moving = wide > 240; // what a phone leaves beside the heading
  const item = (s: PartnerCard, copy: boolean): ReactNode => (
    <li key={`${copy ? 'd' : 's'}-${s.href}-${s.name}`} className="flex shrink-0" aria-hidden={copy || undefined}>
      <Link href={s.href} prefetch={false} tabIndex={copy ? -1 : undefined} className="inline-flex h-6 items-center px-2 text-[13px] font-semibold text-ink no-underline hover:text-em-700">
        {lang === 'hi' ? (s.nameHi ?? s.name) : s.name}
      </Link>
    </li>
  );
  return (
    <nav aria-label={t.strip} className="fb-shops">
      <div className="fb-container flex items-center">
        <Link href="/dukan" prefetch={false} className="inline-flex h-6 shrink-0 items-center border-r border-line-2 pr-2 text-[13px] font-bold text-em-700 no-underline">
          {t.strip}
        </Link>
        <div className={`min-w-0 flex-1 ${moving ? `fb-patti ${wide < 800 ? 'fb-patti-fits' : ''}` : 'fb-scroll-x'}`}>
          <ul className={moving ? 'fb-patti-track' : 'flex'} style={moving ? { animationDuration: `${Math.round(wide / 28)}s` } : undefined}>
            {shops.map((s) => item(s, false))}
            {moving ? shops.map((s) => item(s, true)) : null}
          </ul>
        </div>
      </div>
    </nav>
  );
}
