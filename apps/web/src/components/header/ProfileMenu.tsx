'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import type { JoinRole, MenuDoor } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { header as nsHeader } from '@/lib/i18n/ns/header';

// Loaded on the first tap: the menu's links and texts are not needed to draw the header.
const ProfileSheet = dynamic(() => import('./ProfileSheet'), { ssr: false });

/**
 * Profile icon → everything personal in one place: orders, address book, bag, help, logout —
 * and, below a divider, the compliance pages.
 *
 * Those pages used to sit in a row of small grey links across the footer. Nobody scrolls a shop to
 * the bottom to read a refund policy; they look for it where their own account lives. Keeping them
 * here also means they exist on every screen rather than only at the end of one.
 */
export function ProfileMenu({
  lang,
  userName,
  isLoggedIn,
  staffHome = null,
  supportPhone,
  whatsapp,
  showBlog = true,
  joins = [],
  doors = [],
}: {
  lang: Lang;
  userName: string | null;
  isLoggedIn: boolean;
  staffHome?: string | null;
  supportPhone: string;
  whatsapp: string;
  showBlog?: boolean;
  joins?: JoinRole[];
  doors?: MenuDoor[];
}): React.ReactNode {
  const t = pickNs(lang, { header: nsHeader });
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const initial = (userName ?? '').trim().charAt(0);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setLoaded(true);
          setOpen(true);
        }}
        aria-label={t.header.menu}
        aria-haspopup="dialog"
        className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full border border-au-400/60 bg-au-300 text-em-900 transition-colors duration-150 lg:h-11 lg:w-11 lg:bg-em-900/50 lg:text-au-200 lg:hover:bg-em-900/80"
      >
        {/* C223 — on a phone the bag is in here too, so the button says menu */}
        <svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" className="lg:hidden">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
        {/*
         * A signed-in shopper gets their initial on gold — the thing every app has trained people
         * to recognise as "me". A guest gets a filled silhouette rather than the thin outline that
         * was here: at 20 px on a phone, against a dark band, a 1.5 px stroke is barely there, and
         * the owner was right that it did not read as a profile icon at all.
         */}
        {isLoggedIn && initial ? (
          <span className="hidden h-full w-full lg:grid place-items-center bg-[linear-gradient(180deg,#efdba2,#cba954)] text-[17px] font-bold leading-none text-em-900">
            {initial.toUpperCase()}
          </span>
        ) : (
          <svg
            viewBox="0 0 24 24"
            width="21"
            height="21"
            fill="currentColor"
            aria-hidden="true"
            focusable="false"
            className="hidden lg:block lg:h-[23px] lg:w-[23px]"
          >
            <circle cx="12" cy="8.2" r="3.9" />
            <path d="M4.6 19.4c0-3.6 3.3-5.8 7.4-5.8s7.4 2.2 7.4 5.8a.9.9 0 0 1-.9.9H5.5a.9.9 0 0 1-.9-.9z" />
          </svg>
        )}
      </button>
      {loaded ? (
        <ProfileSheet
          open={open}
          setOpen={setOpen}
          lang={lang}
          userName={userName}
          isLoggedIn={isLoggedIn}
          staffHome={staffHome}
          supportPhone={supportPhone}
          whatsapp={whatsapp}
          showBlog={showBlog}
          joins={joins}
          doors={doors}
        />
      ) : null}
    </>
  );
}
