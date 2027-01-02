import { BusyScreen } from '@/components/BusyScreen';
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { JOIN_ROLES, MENU_DOORS, doorOpen, joinOpen, isFeatureOn, ROLE_HOME, roleWords, talkWords, type MeResponse, type Permission } from '@fb/shared-types';
import { StaffNav, type StaffLink } from '@/components/admin/StaffNav';
import { BagBar } from '@/components/BagBar';
import { CareFab } from '@/components/CareFab';
import { ErrorReporter } from '@/components/ErrorReporter';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { Icon } from '@/components/icons';
import { getMeOrFail, getSettings } from '@/lib/data';
import { PushCard } from '@/components/PushCard';
import { PresencePing } from '@/components/PresencePing';
import { RiderBeacon } from '@/components/delivery/RiderBeacon';
import { CallSlot } from '@/components/call/CallSlot';
import { dict, type Lang } from '@/lib/i18n';
import { panelsOf, roleOfPath } from '@/lib/panels';
import { getShell } from '@/lib/shell';
import { staffLang } from '@/lib/session';
import { StaffLangToggle } from '@/components/admin/StaffLangToggle';

/** Dashboards are never indexed (§11 robots). */
export const metadata: Metadata = { robots: { index: false, follow: false, nocache: true } };
export const dynamic = 'force-dynamic';

/**
 * ⚠️ These menus are UX only — a hidden link is not security.
 * The real gate is the API guards (JwtAuth → Roles → Permissions → Ownership).
 */
function staffLinks(me: MeResponse, lang: Lang, chatOn: boolean, ridesOn = false): StaffLink[] {
  const has = (p: Permission): boolean => me.isGlobalAdmin === true || me.permissions.includes(p);
  const r = dict(lang).staff;
  if (me.role === 'DELIVERY_BOY') {
    return [
      { href: '/delivery', label: r.navToday, icon: 'layout-dashboard', group: r.navGroupDeliveries },
      { href: '/delivery/assignments', label: r.navMyDeliveries, icon: 'truck-delivery', group: r.navGroupDeliveries },
      { href: '/delivery/history', label: r.navHistory, icon: 'history', group: r.navGroupDeliveries },
      { href: '/delivery/earnings', label: r.navEarnings, icon: 'wallet', group: r.navGroupDeliveries },
      // v2 P10a — ride vehicle + papers (flag `rides`)
      ...(ridesOn ? [{ href: '/delivery/rides', label: lang === 'en' ? 'Rides' : 'सवारी', icon: 'motorbike', group: r.navGroupDeliveries }, { href: '/delivery/vehicles', label: lang === 'en' ? 'Ride vehicle' : 'सवारी गाड़ी', icon: 'file-text', group: r.navGroupDeliveries }] : []),
      // v2 P6a — customer care chat (no phone numbers anywhere)
      ...(chatOn ? [{ href: '/delivery/help', label: r.navHelp, icon: 'message', group: r.navGroupDeliveries }] : []),
    ];
  }
  const b = me.role === 'ADMIN' ? '/admin' : '/supervisor';
  const all: (StaffLink & { perm?: Permission; adminOnly?: boolean })[] = [
    { href: b, label: 'Dashboard', icon: 'layout-dashboard', group: 'Overview' },
    { href: `${b}/orders`, label: 'Orders', icon: 'package', group: 'Sales', perm: 'orders.view_all' },
    { href: `${b}/delivery`, label: 'Delivery board', icon: 'truck-delivery', group: 'Sales', perm: 'delivery.assign' },
    // v2 P11d — weddings and pujas
    { href: `${b}/bulk`, label: 'Big orders', icon: 'gift', group: 'Sales', perm: 'bulk.manage' },
    // v2 P9c (C155) — escalation record + chart
    { href: `${b}/escalations`, label: 'Escalations', icon: 'alert-triangle', group: 'Sales', perm: 'orders.view' },
    { href: '/admin/payments', label: 'Payments & finance', icon: 'cash-banknote', group: 'Sales', perm: 'payments.view', adminOnly: true },
    // v2 P8b — Refer & earn funnel (A43)
    { href: '/admin/referrals', label: 'Refer & earn', icon: 'user-plus', group: 'Sales', perm: 'customers.manage' },
    // v2 P11e — photos of written lists
    { href: `${b}/list-photos`, label: 'List photos', icon: 'photo', group: 'Sales', perm: 'support.manage' },
    // v2 P8a — complaints after delivery (A42)
    { href: `${b}/complaints`, label: 'Complaints', icon: 'alert-triangle', group: 'Sales', perm: 'support.manage' },
    // v2 P7b — shops and riders to pay (A41)
    { href: '/admin/payouts', label: 'Partner payouts', icon: 'wallet', group: 'Sales', perm: 'payouts.manage' },
    // v2 P13 (C181) — wallet money customers want in their bank
    { href: '/admin/withdrawals', label: 'Wallet to bank', icon: 'cash-banknote', group: 'Sales', perm: 'payments.refund', adminOnly: true },
    // v2 P2.5a (A31) — times when cash on delivery is off
    { href: '/admin/cod-windows', label: 'COD off times', icon: 'clock', group: 'Sales', perm: 'settings.manage', adminOnly: true },
    // v2 P5d — weekly / monthly plans and their refunds
    { href: '/admin/plans', label: 'Plans (weekly/monthly)', icon: 'calendar', group: 'Sales', perm: 'products.manage', adminOnly: true },
    // v2 P6a — every chat with customers, sellers and riders
    { href: `${b}/support`, label: 'Customer care', icon: 'headset', group: 'Sales', perm: 'support.manage' },
    { href: `${b}/customers`, label: 'People: block / remove', icon: 'users', group: 'Team', perm: has('customers.view') ? 'customers.view' : 'staff.view' },
    { href: '/admin/products', label: 'Products', icon: 'basket', group: 'Catalog', perm: 'products.view', adminOnly: true },
    { href: '/admin/categories', label: 'Categories', icon: 'category', group: 'Catalog', perm: 'categories.manage', adminOnly: true },
    // v2 P3a — shops and their offers (A33–A35)
    { href: '/admin/sellers', label: 'Sellers / shops', icon: 'building-store', group: 'Catalog', perm: 'products.view', adminOnly: true },
    // v2 P11a (A44) — each customer's own home row + festival lists
    { href: '/admin/shelf', label: 'For you row', icon: 'basket', group: 'Catalog', perm: 'products.manage', adminOnly: true },
    // C234, C235 — photos of services before they show, and reviews
    { href: '/admin/feedback', label: 'Photos and reviews', icon: 'photo', group: 'Content', perm: 'content.manage' },
    { href: '/admin/enquiries', label: 'Enquiries', icon: 'message', group: 'Catalog', perm: 'customers.view', adminOnly: true },
    { href: `${b}/inventory`, label: 'Inventory / stock', icon: 'box', group: 'Catalog', perm: 'inventory.manage' },
    { href: `${b}/villages`, label: 'Villages', icon: 'map-pin', group: 'Service area', perm: 'villages.manage' },
    { href: '/admin/service-area', label: 'Delivery boundary', icon: 'map-2', group: 'Service area', perm: 'service_area.manage', adminOnly: true },
    // v2 P2.5b (A52) — shop pin, pins to review, approach points
    { href: '/admin/locations', label: 'Locations', icon: 'current-location', group: 'Service area', perm: 'service_area.manage', adminOnly: true },
    { href: '/admin/slots', label: 'Delivery slots', icon: 'clock', group: 'Service area', perm: 'service_area.manage', adminOnly: true },
    { href: '/admin/area-requests', label: 'Area requests', icon: 'flag', group: 'Service area', perm: 'service_area.view', adminOnly: true },
    { href: '/admin/coupons', label: 'Coupons', icon: 'ticket', group: 'Marketing', perm: 'coupons.manage', adminOnly: true },
    { href: '/admin/banners', label: 'Banners', icon: 'speakerphone', group: 'Marketing', perm: 'content.manage', adminOnly: true },
    // v2 P9a — farm / mandi / gold-silver rates, typed daily by admin or supervisor
    { href: `${b}/rates`, label: "Today's rates", icon: 'chart-bar', group: 'Content', perm: 'rates.manage' },
    // C273 — fertiliser, schemes, jobs, lawyers, land
    { href: '/admin/board', label: 'Notice board', icon: 'flag', group: 'Content', perm: 'board.manage' },
    // v2 P9b-2 — school / coaching listings to review
    { href: '/admin/listings', label: 'Schools & coaching', icon: 'article', group: 'Content', perm: 'content.manage' },
    { href: '/admin/content', label: 'Blog, pages & FAQ', icon: 'article', group: 'Content', perm: 'content.manage', adminOnly: true },
    { href: '/admin/testimonials', label: 'Testimonials', icon: 'mood-happy', group: 'Content', perm: 'content.manage', adminOnly: true },
    { href: '/admin/staff', label: 'Staff & access', icon: 'users-group', group: 'Team', perm: 'staff.view', adminOnly: true },
    { href: '/supervisor/riders', label: 'Delivery partners', icon: 'motorbike', group: 'Team', perm: 'staff.manage_riders' },
    // v2 P10a — ride vehicles, papers, the owner's legal check
    { href: `${b}/rides`, label: 'Rides', icon: 'motorbike', group: 'Sales', perm: 'rides.verify' },
    { href: `${b}/deals`, label: 'Bookings for later', icon: 'calendar', group: 'Sales', perm: has('rides.verify') ? 'rides.verify' : 'delivery.assign' },
    { href: '/admin/work', label: 'Services', icon: 'tool', group: 'Sales', perm: 'partners.review' },
    // v2 P10c — ride SOS: customer care sees it (rides.verify users reach it from the Rides page)
    { href: `${b}/ride-sos`, label: 'Ride SOS', icon: 'alert-triangle', group: 'Sales', perm: 'support.manage' },
    { href: `${b}/ride-vehicles`, label: 'Ride vehicles', icon: 'motorbike', group: 'Team', perm: 'rides.verify' },
    { href: '/admin/partners', label: 'Partner applications', icon: 'user-plus', group: 'Team', perm: 'partners.review', adminOnly: true },
    { href: '/admin/medical', label: 'Medical stores', icon: 'stethoscope', group: 'Sales', perm: 'medstore.manage' },
    { href: '/admin/jaanch', label: 'Test centres and hospitals', icon: 'stethoscope', group: 'Sales', perm: 'care.manage' },
    { href: '/admin/doctors', label: 'Doctors', icon: 'stethoscope', group: 'Team', perm: 'doctors.verify' },
    { href: '/admin/consultations', label: 'Doctor consultations', icon: 'calendar', group: 'Sales', perm: 'doctors.verify' },
    { href: `${b}/reports`, label: 'Reports & analytics', icon: 'chart-bar', group: 'System', perm: 'reports.view' },
    { href: `${b}/lock`, label: 'My second lock', icon: 'lock', group: 'System' },
    { href: '/admin/audit', label: 'Security / activity log', icon: 'shield-check', group: 'System', perm: 'audit.view', adminOnly: true },
    { href: '/admin/settings', label: 'Settings', icon: 'settings', group: 'System', perm: 'settings.manage', adminOnly: true },
    // v2 P2.2 — the owner's switchboard. Only the global admin sees it; the API enforces the same.
    ...(me.isGlobalAdmin
      ? [
          // C292 — who works as what
          { href: '/admin/roles', label: roleWords[lang].menu, icon: 'users-group', group: 'Team' },
          { href: '/admin/talk', label: talkWords[lang].menu, icon: 'message', group: 'Team' },
          { href: '/admin/features', label: 'Features (owner)', icon: 'bolt', group: 'System' },
          { href: '/admin/maps', label: 'Maps (owner)', icon: 'map-2', group: 'System' },
          // v2 P2.4 (A32) — change any UI wording, Hindi or English.
          { href: '/admin/texts', label: 'Text / शब्द (owner)', icon: 'language', group: 'System' },
        ]
      : []),
  ];
  // an admin who is not the owner holds only what the owner has given him
  return all.filter((l) => (!l.adminOnly || me.role === 'ADMIN') && (!l.perm || has(l.perm))).filter((l) => !(me.role === 'ADMIN' && l.href === '/supervisor/riders'));
}

function customerTabs(lang: Lang, chatOn = false): { href: string; label: string; icon: string }[] {
  const t = dict(lang);
  return [
    { href: '/mera', label: t.account.title, icon: 'user-circle' },
    { href: '/mera/orders', label: t.menu.orders, icon: 'package' },
    { href: '/mera/addresses', label: t.menu.addresses, icon: 'address-book' },
    { href: '/mera/wallet', label: t.menu.wallet, icon: 'wallet' },
    { href: '/mera/notifications', label: t.menu.notifications, icon: 'bell' },
    { href: '/mera/profile', label: t.menu.profile, icon: 'settings' },
    ...(chatOn ? [{ href: '/mera/chats', label: lang === 'en' ? 'Chats' : 'बातचीत', icon: 'message' }] : []),
  ];
}

export default async function AppLayout({ children }: { children: ReactNode }): Promise<ReactNode> {
  const me = await getMeOrFail().catch(() => 'BUSY' as const);
  if (me === 'BUSY') return <BusyScreen />;
  if (!me) redirect(`/login?next=${encodeURIComponent((await headers()).get('x-fb-here') ?? '/mera')}`);

  /*
   * Which shell to draw is a question about the ROUTE, not about the person.
   *
   * It used to be answered by role alone: anyone who was not a CUSTOMER got the staff sidebar,
   * whatever page they had opened. So the shopkeeper who chose "shop as a customer" at login and
   * then tapped his own bag found his orders, wallet and addresses wrapped in an admin panel with
   * no customer tabs — his own account was effectively unreachable. /mera is the customer account
   * for everyone who has one, and everyone here has one.
   *
   * ⚠️ Shell only. What this person may actually read is decided by the API's ownership checks,
   * which never looked at this file.
   */
  const path = (await headers()).get('x-fb-path') ?? '';
  const inCustomerArea = path === '/mera' || path.startsWith('/mera/');
  // his login still names a role that has just been taken from him (C292): on to the panel he does have
  const area = roleOfPath(path);
  if (area && me.role !== area) redirect(ROLE_HOME[me.role]);

  // Only real staff get the staff shell. A SELLER / WORKER (v2) keeps the customer shell until
  // their own panels exist — the staff sidebar would only show them links the API refuses.
  const isStaff = me.role === 'ADMIN' || me.role === 'SUPERVISOR' || me.role === 'DELIVERY_BOY';
  if (isStaff && !inCustomerArea) {
    // C28 — both languages, toggle; default Hindi for riders, English for admin/supervisor.
    const slang = await staffLang(me.role);
    const st = dict(slang);
    const title = me.role === 'ADMIN' ? st.staff.panelAdmin : me.role === 'SUPERVISOR' ? st.staff.panelSupervisor : st.staff.panelDelivery;
    const staffRaw = (await getSettings()).raw;
    const labels = { store: st.nav.home, logout: st.nav.logout, menu: st.header.menu, openMenu: st.header.menu, close: st.common.close };
    return (
      <div lang={slang} data-staff className="min-h-dvh bg-paper lg:flex">
        <PresencePing />
        {isFeatureOn(staffRaw, 'support_chat') && isFeatureOn(staffRaw, 'voice_call') ? <CallSlot lang={slang} /> : null}
        <StaffNav
          links={staffLinks(me, slang, isFeatureOn(staffRaw, 'support_chat'), isFeatureOn(staffRaw, 'rides'))}
          title={title}
          who={[me.name, me.phone || me.email].filter(Boolean).join(' · ')}
          langToggle={<StaffLangToggle lang={slang} title={st.staff.langToggle} />}
          labels={labels}
          switchTitle={roleWords[slang].switchTo}
          panels={panelsOf(me.roles.filter((r) => r !== me.role), slang)}
        />
        <main id="main" className="min-w-0 flex-1 px-3 py-5 pb-16 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1180px]">
            {me.role === 'DELIVERY_BOY' ? <RiderBeacon lang={slang} /> : null}
            <PushCard lang={slang} quiet />
            {children}
          </div>
        </main>
        {me.role === 'DELIVERY_BOY' && isFeatureOn(staffRaw, 'support_chat') ? <CareFab lang={slang} /> : null}
      </div>
    );
  }

  const s = await getShell();
  const joins = JOIN_ROLES.filter((r) => joinOpen(r, s.settings.raw));
  return (
    <>
      <Header
        lang={s.lang}
        roots={s.home.rail}
        joins={joins}
        doors={MENU_DOORS.filter((d) => doorOpen(d, s.settings.raw))}
        addressLabel={s.addressLabel}
        addressId={s.addressId}
        isLoggedIn
        userName={me.name}
        panels={panelsOf(me.roles, s.lang)}
        supportPhone={s.settings.supportPhone}
        whatsapp={s.settings.whatsapp}
        deliveryWindow={s.settings.deliveryWindow}
        cartCount={s.cart?.itemCount ?? 0}
        showRail={false}
        showBlog={isFeatureOn(s.settings.raw, 'blog')}
        // v2 P9d-3 — the call layer also carries the doctor consultation's video call
        callsOn={(isFeatureOn(s.settings.raw, 'support_chat') && isFeatureOn(s.settings.raw, 'voice_call')) || isFeatureOn(s.settings.raw, 'doctor')}
      />
      <div className="fb-container pb-28 pt-4">
        <nav aria-label={dict(s.lang).nav.myAccount} className="fb-scroll-x -mx-[14px] mb-5 px-[14px]">
          <ul className="flex gap-2">
            {customerTabs(s.lang, isFeatureOn(s.settings.raw, 'support_chat')).map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-line-2 bg-card px-4 text-base text-ink-2 no-underline hover:border-em-300 hover:text-em-800">
                  <Icon name={l.icon} size={16} className="text-au-600" /> {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <main id="main">
          {/* a shop, a worker, a doctor in his own panel: he loses work he does not hear of */}
          {me.role !== 'CUSTOMER' && !inCustomerArea ? <PushCard lang={s.lang} quiet /> : null}
          {children}
        </main>
      </div>
      <Footer lang={s.lang} credit={s.settings.credit} joins={joins} />
      <ErrorReporter />
      {isFeatureOn(s.settings.raw, 'support_chat') ? <CareFab lang={s.lang} /> : null}
      <BagBar lang={s.lang} initial={s.cart} />
    </>
  );
}
