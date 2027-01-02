import type { PanelLink } from '@/lib/panels';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { JoinRole, MenuDoor, RootCategory } from '@fb/shared-types';
import { dict, type Lang } from '@/lib/i18n';
import { CategoryRail } from './CategoryRail';
import { AddressChip } from './header/AddressChip';
import { LangToggle } from './header/LangToggle';
import { Logo } from './header/Logo';
import { PresencePing } from './PresencePing';
import { CallSlot } from './call/CallSlot';
import { ProfileMenu } from './header/ProfileMenu';
import { SearchBar } from './header/SearchBar';
import { Icon } from './icons';

/**
 * Owner's wireframe:
 *   phone (owner 27 Dec, C223), one line:  [ logo / 📍 village ]  [ 🔍 खोजें 🎤 ]  [ EN ]  [ ☰ menu: bag, account … ]
 *   wide:  [ logo ]  [ 📍 choose your address ]  [ 🔍 … 🎤 ]  [ हिं | EN ]  [ bag · profile ]
 *   ( ◯ ◯ ◯ ◯ category rail, drifting slowly → )
 * The emerald band + gold wordmark are
 * the logo's own colours; only the top band is sticky, the rail scrolls away with the page.
 */
export function Header({
  lang,
  roots,
  activeRoot,
  addressLabel,
  addressId,
  isLoggedIn,
  userName,
  panels = [],
  supportPhone,
  whatsapp,
  deliveryWindow,
  cartCount,
  searchQuery,
  showRail = true,
  showBlog = true,
  callsOn = false,
  joins = [],
  doors = [],
}: {
  lang: Lang;
  roots: RootCategory[];
  activeRoot?: string | null;
  addressLabel: string | null;
  addressId: number | null;
  isLoggedIn: boolean;
  userName: string | null;
  /** Staff only: the panel this person belongs to, so they can get back to it while shopping. */
  panels?: PanelLink[];
  supportPhone: string;
  whatsapp: string;
  deliveryWindow: string;
  cartCount: number;
  searchQuery?: string;
  showRail?: boolean;
  /** v2 P2.2 — false when the owner has switched the blog off. */
  showBlog?: boolean;
  /** v2 P6b — in-app voice call switched on (feature voice_call + support_chat). */
  callsOn?: boolean;
  /** v2 P12c — registrations that are open (menu) */
  joins?: JoinRole[];
  doors?: MenuDoor[];
}): ReactNode {
  const t = dict(lang);
  return (
    <>
      <header className="fb-band sticky top-0 z-40 text-white">
        {/* Tight on a phone on purpose: every row of padding here is a row of products that does
            not fit on the first screen. Desktop keeps its air. */}
        <div className="fb-container relative flex h-14 items-center gap-1.5 max-lg:px-2.5 lg:h-auto lg:gap-x-4 lg:pb-1.5 lg:pt-1">
          <div className="w-[104px] shrink-0 min-[350px]:w-[116px] lg:contents">
          <Logo label={t.brand.name} height={36} />
          <div className="min-w-0 lg:max-w-[260px] lg:flex-none">
            <AddressChip lang={lang} deliveryWindow={deliveryWindow} label={addressLabel} selectedId={addressId} isLoggedIn={isLoggedIn} supportPhone={supportPhone} />
          </div>
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:gap-2">
            <SearchBar lang={lang} initial={searchQuery} />
            <LangToggle lang={lang} title={t.header.langTitle} />
          </div>
          <div className="relative flex shrink-0 items-center gap-2">
            <Link
              href="/cart"
              aria-label={`${t.header.bag}${cartCount ? ` (${cartCount})` : ''}`}
              className="relative hidden h-11 w-11 place-items-center rounded-full border border-au-400/60 bg-em-900/50 text-au-200 no-underline transition-colors duration-150 hover:bg-em-900/80 lg:grid"
            >
              <Icon name="shopping-bag" size={22} />
              {cartCount > 0 ? (
                <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-au-400 px-1 text-[11px] font-bold leading-none text-em-900 tabular-nums">
                  {cartCount > 99 ? '99+' : cartCount}
                </span>
              ) : null}
            </Link>
            {isLoggedIn ? <PresencePing /> : null}
            {isLoggedIn && callsOn ? <CallSlot lang={lang} /> : null}
            <ProfileMenu lang={lang} userName={userName} isLoggedIn={isLoggedIn} panels={panels} supportPhone={supportPhone} whatsapp={whatsapp} showBlog={showBlog} joins={joins} doors={doors} />
            {cartCount > 0 ? (
              <span className="pointer-events-none absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[11px] font-bold leading-none text-white tabular-nums lg:hidden">
                {cartCount > 99 ? '99+' : cartCount}
              </span>
            ) : null}
          </div>
        </div>
      </header>
      {showRail ? <CategoryRail lang={lang} roots={roots} active={activeRoot} supportPhone={supportPhone} /> : null}
    </>
  );
}
