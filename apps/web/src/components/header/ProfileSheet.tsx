'use client';

import type { PanelLink } from '@/lib/panels';
import { useContact } from '../ContactContext';
import { ContactLinks } from '../ContactLinks';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { JoinRole, MenuDoor } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { forgetBrowser } from '@/lib/webPush';
import { join as nsJoin } from '@/lib/i18n/ns/join';
import { pickNs } from '@/lib/i18n/pick';
import { auth as nsAuth } from '@/lib/i18n/ns/auth';
import { footer as nsFooter } from '@/lib/i18n/ns/footer';
import { header as nsHeader } from '@/lib/i18n/ns/header';
import { menu as nsMenu } from '@/lib/i18n/ns/menu';
import { nav as nsNav } from '@/lib/i18n/ns/nav';
import { loginHref } from '@/lib/safe-next';
import { Icon } from '../icons';
import { Sheet } from '../Sheet';

interface Item {
  href: string;
  icon: string;
  label: string;
  external?: boolean;
}

const JOIN_ICON: Record<JoinRole, string> = { SELLER: 'building-store', DELIVERY_BOY: 'motorbike', WORKER: 'tool', DOCTOR: 'stethoscope', SCHOOL: 'article', CSC: 'building' };

/** The profile sheet (links, policies, logout). Loaded on the first tap of the profile button. */
export default function ProfileSheet({
  open,
  setOpen,
  lang,
  userName,
  isLoggedIn,
  panels = [],
  supportPhone,
  whatsapp,
  showBlog = true,
  joins,
  doors,
}: {
  open: boolean;
  setOpen: (v: boolean) => void;
  lang: Lang;
  userName: string | null;
  isLoggedIn: boolean;
  panels?: PanelLink[];
  supportPhone: string;
  whatsapp: string;
  showBlog?: boolean;
  joins: JoinRole[];
  doors: MenuDoor[];
}): React.ReactNode {
  const t = pickNs(lang, { auth: nsAuth, footer: nsFooter, header: nsHeader, menu: nsMenu, nav: nsNav, join: nsJoin });
  const router = useRouter();
  const services: Item[] = doors.map((d) => (d === 'plans' ? { href: '/plans', icon: 'calendar', label: t.menu.plans } : { href: '/bada-order', icon: 'gift', label: t.menu.bulk }));
  const contact = useContact();
  const care: Item = { href: contact.chat ? '/chat' : '/contact', icon: 'headset', label: t.menu.support };
  const items: Item[] = isLoggedIn
    ? [
        { href: '/cart', icon: 'shopping-bag', label: t.menu.bag },
        { href: '/mera/orders', icon: 'package', label: t.menu.orders },
        { href: '/mera/addresses', icon: 'address-book', label: t.menu.addresses },
        { href: '/mera/wallet', icon: 'wallet', label: t.menu.wallet },
        { href: '/mera/notifications', icon: 'bell', label: t.menu.notifications },
        { href: '/mera/profile', icon: 'user-circle', label: t.menu.profile },
        care,
      ]
    : [
        { href: '/cart', icon: 'shopping-bag', label: t.menu.bag },
        care,
      ];

  // Legal and policy pages. Separated from the personal items above by a divider: they belong to
  // the shop, not to the shopper, and mixing them into the same list makes both harder to scan.
  const policies: Item[] = [
    { href: '/about', icon: 'info-circle', label: t.footer.about },
    { href: '/faq', icon: 'message', label: t.footer.faq },
    { href: '/shipping', icon: 'truck-delivery', label: t.footer.shipping },
    { href: '/refund', icon: 'receipt', label: t.footer.refund },
    { href: '/terms', icon: 'file-text', label: t.footer.terms },
    { href: '/privacy', icon: 'lock', label: t.footer.privacy },
    ...(showBlog ? [{ href: '/blog', icon: 'article', label: t.nav.blog }] : []),
  ];

  async function logout(): Promise<void> {
    await forgetBrowser();
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'fb-web' },
      body: '{}',
      credentials: 'same-origin',
    });
    setOpen(false);
    router.replace('/');
    router.refresh();
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        closeLabel={t.menu.close}
        title={isLoggedIn ? t.menu.hello(userName ?? '') : t.menu.guest}
      >
        <div className="px-3 py-3">
          {!isLoggedIn ? (
            <div className="mx-2 mb-3 rounded-lg bg-em-50 p-4">
              <p className="text-base text-ink-2">{t.menu.guestHint}</p>
              <Link
                href={loginHref()}
                onClick={() => setOpen(false)}
                className="mt-3 flex h-12 items-center justify-center rounded bg-em-700 text-body font-semibold text-white no-underline"
              >
                {t.menu.login}
              </Link>
            </div>
          ) : null}
          {/*
           * The way back.
           *
           * Staff are offered "panel or shop?" when they sign in, and whoever picks shopping has
           * to be able to change his mind. Without this the only route back to the panel is
           * typing the URL, which the shopkeeper will not do and should not have to.
           */}
          {isLoggedIn && panels.length ? (
            <div className="mx-2 mb-3 divide-y divide-em-600/50 overflow-hidden rounded-lg bg-em-800">
              {/* a full load: the frame and the live connection belong to the role */}
              {panels.map((p) => (
                <a key={p.href} href={p.href} className="flex min-h-12 items-center gap-3 px-4 py-3 text-white no-underline">
                  <Icon name={p.icon} size={20} className="shrink-0 text-au-300" />
                  <span className="flex-1 text-body font-semibold">{panels.length > 1 ? p.label : t.auth.goPanelStaff}</span>
                  <Icon name="chevron-right" size={18} className="text-au-300" />
                </a>
              ))}
            </div>
          ) : null}
          <ul>
            {[...items.slice(0, 1), ...services, ...items.slice(1)].map((it) => (
              <li key={it.href}>
                <Link
                  href={it.href}
                  onClick={(e) => {
                    setOpen(false);
                    // customer care opens in its small box on the page he is on
                    const box = it === care ? document.querySelector<HTMLDetailsElement>('details.fb-care') : null;
                    if (!box) return;
                    e.preventDefault();
                    box.open = true;
                  }}
                  className="flex h-14 items-center gap-4 rounded-lg px-3 text-body text-ink no-underline hover:bg-paper-2"
                >
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-au-50 text-em-700 ring-1 ring-au-200">
                    <Icon name={it.icon} size={20} />
                  </span>
                  <span className="flex-1">{it.label}</span>
                  <Icon name="chevron-right" size={18} className="text-ink-3" />
                </Link>
              </li>
            ))}
          </ul>
          {/* v2 P13 (owner 25 Dec): every registration — the menu and the footer are its only doors */}
          {joins.length ? (
            <section aria-label={t.join.title} className="mt-3 border-t border-line pt-3">
              <p className="px-3 pb-1 text-sm font-semibold uppercase tracking-wide text-ink-3">{t.join.title}</p>
              <ul>
                {joins.map((r) => (
                  <li key={r}>
                    <Link href={`/judein#${r.toLowerCase()}`} prefetch={false} onClick={() => setOpen(false)} className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-body text-ink no-underline hover:bg-paper-2">
                      <Icon name={JOIN_ICON[r]} size={20} className="shrink-0 text-em-700" />
                      <span className="flex-1">{t.join.role[r]}</span>
                      <Icon name="chevron-right" size={16} className="text-ink-3" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <p className="mt-3 border-t border-line px-3 pb-1 pt-3 text-sm font-semibold uppercase tracking-wide text-ink-3">
            {t.footer.support}
          </p>
          <ul>
            {policies.map((it) => (
              <li key={it.href}>
                <Link
                  href={it.href}
                  onClick={() => setOpen(false)}
                  className="flex h-12 items-center gap-3 rounded-lg px-3 text-base text-ink-2 no-underline hover:bg-paper-2"
                >
                  <Icon name={it.icon} size={18} className="shrink-0 text-ink-3" />
                  <span className="flex-1">{it.label}</span>
                  <Icon name="chevron-right" size={16} className="text-ink-3" />
                </Link>
              </li>
            ))}
          </ul>
          {!supportPhone ? (
            <div className="mt-2 px-2">
              <ContactLinks lang={lang} size="md" />
            </div>
          ) : (
            <div className="mt-2 grid grid-cols-2 gap-2 px-2">
              <a
                href={`tel:+91${supportPhone}`}
                className="flex h-12 items-center justify-center gap-2 rounded border border-line-2 text-base font-semibold text-em-800 no-underline"
              >
                <Icon name="phone" size={18} /> {t.menu.callUs}
              </a>
              <a
                href={`https://wa.me/91${whatsapp || supportPhone}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex h-12 items-center justify-center gap-2 rounded border border-line-2 text-base font-semibold text-em-800 no-underline"
              >
                <Icon name="brand-whatsapp" size={18} /> WhatsApp
              </a>
            </div>
          )}
          {isLoggedIn ? (
            <button
              type="button"
              onClick={() => void logout()}
              className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-lg text-base font-semibold text-danger hover:bg-[#fdecea]"
            >
              <Icon name="logout" size={18} /> {t.menu.logout}
            </button>
          ) : null}
        </div>
      </Sheet>
    </>
  );
}
