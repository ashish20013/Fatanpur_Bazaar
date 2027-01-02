import type { ReactNode } from 'react';
import { BagBar } from '@/components/BagBar';
// import { CallStrip } from '@/components/CallStrip';
import { CareFab } from '@/components/CareFab';
import { Footer } from '@/components/Footer';
import { ShopStrip } from '@/components/ShopStrip';
import { SiteBand } from '@/components/SiteBand';
import { getPartners, getTestimonials } from '@/lib/data';
import { Header } from '@/components/Header';
import { JsonLd } from '@/components/JsonLd';
import { DevApiWarning } from '@/components/DevApiWarning';
import { ErrorReporter } from '@/components/ErrorReporter';
import { AutoLocate } from '@/components/AutoLocate';
import { isFeatureOn, JOIN_ROLES, MENU_DOORS, doorOpen, joinOpen, otherBazaarLink } from '@fb/shared-types';
import { panelsOf } from '@/lib/panels';
import { getShell } from '@/lib/shell';
import { localBusinessLd, organizationLd, websiteLd } from '@/lib/seo';

/** Public shell: header (+ category rail) · page · bag bar · thin black footer. All SSR (SEO). */
export default async function PublicLayout({ children }: { children: ReactNode }): Promise<ReactNode> {
  const [s, shops, testimonials] = await Promise.all([getShell(), getPartners(), getTestimonials()]);
  const raw = s.settings.raw;
  const joins = JOIN_ROLES.filter((r) => joinOpen(r, raw));
  const social = [
    { label: 'Facebook', url: raw.social_facebook_url ?? '' },
    { label: 'Instagram', url: raw.social_instagram_url ?? '' },
    { label: 'YouTube', url: raw.social_youtube_url ?? '' },
  ].filter((x) => /^https:\/\//.test(x.url));
  return (
    <>
      <ErrorReporter />
      <DevApiWarning />
      <Header
        lang={s.lang}
        roots={s.home.rail}
        joins={joins}
        doors={MENU_DOORS.filter((d) => doorOpen(d, raw))}
        addressLabel={s.addressLabel}
        addressId={s.addressId}
        isLoggedIn={Boolean(s.me)}
        userName={s.me?.name ?? null}
        panels={panelsOf(s.me?.roles, s.lang)}
        supportPhone={s.settings.supportPhone}
        whatsapp={s.settings.whatsapp}
        deliveryWindow={s.settings.deliveryWindow}
        cartCount={s.cart?.itemCount ?? 0}
        showBlog={isFeatureOn(s.settings.raw, 'blog')}
        callsOn={isFeatureOn(s.settings.raw, 'support_chat') && isFeatureOn(s.settings.raw, 'voice_call')}
      />
      <AutoLocate lang={s.lang} hasAddress={Boolean(s.addressLabel)} />
      {/* The page body leaves room at the bottom for whatever is pinned there — the call/app strip
          (--fb-strip-h) and the bag bar (--fb-bag-h), both of which report their own height. So the
          last row of goods and its "खरीदें" button always clear the bars instead of hiding behind
          them, and there is no wasted gap when the bars are not shown. */}
      <main
        id="main"
        className="min-h-[60vh]"
        style={{
          paddingBottom:
            'calc(env(safe-area-inset-bottom) + 24px + var(--fb-strip-h, 0px) + var(--fb-bag-h, 0px))',
        }}
      >
        {children}
      </main>
      <SiteBand lang={s.lang} testimonials={testimonials} social={social} otherBazaar={otherBazaarLink(raw)} />
      {raw.shop_strip_enabled !== '0' && shops.length ? <ShopStrip lang={s.lang} shops={shops} /> : null}
      <Footer lang={s.lang} credit={s.settings.credit} joins={joins} />
      {isFeatureOn(raw, 'support_chat') ? <CareFab lang={s.lang} /> : null}
      <BagBar lang={s.lang} initial={s.cart} />
      {/* <CallStrip lang={s.lang} supportPhone={s.settings.supportPhone} playStoreUrl={s.settings.playStoreUrl} /> */}
      <JsonLd
        data={[
          organizationLd(s.settings.supportPhone, s.settings.email),
          localBusinessLd({
            supportPhone: s.settings.supportPhone,
            openTime: s.settings.storeOpen,
            closeTime: s.settings.storeClose,
            villages: s.villages.map((v) => ({ name: v.nameHi ?? v.name, nameEn: v.name })),
          }),
          websiteLd(),
        ]}
      />
    </>
  );
}
