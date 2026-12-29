import { ContactProvider } from '@/components/ContactContext';
import { getSettings } from '@/lib/data';
import { isFeatureOn } from '@fb/shared-types';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@/styles/globals.css';
import { SITE_URL } from '@/lib/env';
import { currentLang } from '@/lib/session';
import { safeApi } from '@/lib/api';
import { setTextOverrides, type OverrideList } from '@/lib/i18n/overrides';
import { TextOverrides } from '@/components/TextOverrides';
import { color } from '@fb/shared-types';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: 'फतनपुर बाज़ार | Fatanpur Bazaar', template: '%s' },
  description:
    'फतनपुर बाज़ार (रानीगंज, प्रतापगढ़) में और आसपास के गाँवों में 30–60 मिनट में होम डिलीवरी — किराना, फल-सब्ज़ी, मिठाई, कपड़े, बिजली का सामान, दवाइयाँ, लैब टेस्ट, डॉक्टर और भाड़ा गाड़ी। कैश ऑन डिलीवरी और UPI',
  applicationName: 'फतनपुर बाज़ार',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { url: '/icons/icon-32.webp', sizes: '32x32', type: 'image/webp' },
      { url: '/icons/icon-192.webp', sizes: '192x192', type: 'image/webp' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  openGraph: {
    images: [
      { url: '/og.jpg', width: 1200, height: 630, alt: 'फतनपुर बाज़ार — गाँव का अपना बाज़ार, अब घर तक' },
    ],
  },
  formatDetection: { telephone: true },
  other: { 'geo.region': 'IN-UP', 'geo.placename': 'Raniganj, Pratapgarh' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // the keyboard makes the page shorter instead of covering the field being typed in
  interactiveWidget: 'resizes-content',
  themeColor: color.band,
  colorScheme: 'light',
};

export default async function RootLayout({ children }: { children: ReactNode }): Promise<ReactNode> {
  const lang = await currentLang();
  // A32 — owner's text overrides: set for this server process and handed to the browser (same list).
  const overrides = await safeApi<OverrideList | null>('/content/i18n', null, 60);
  setTextOverrides(overrides);
  const site = await getSettings();
  return (
    <html lang={lang} dir="ltr">
      <head>
        {/* LCP: only the Devanagari body face is preloaded (headings use font-display: optional). */}
        <link
          rel="preload"
          href="/fonts/mukta-deva-400.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body className="font-sans antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[80] focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-em-700"
        >
          {lang === 'hi' ? 'मुख्य सामग्री पर जाएं' : 'Skip to content'}
        </a>
        <TextOverrides list={overrides}>
          <ContactProvider value={{ phone: site.supportPhone, whatsapp: site.whatsapp, email: site.email, chat: isFeatureOn(site.raw, 'support_chat') }}>{children}</ContactProvider>
        </TextOverrides>
      </body>
    </html>
  );
}
