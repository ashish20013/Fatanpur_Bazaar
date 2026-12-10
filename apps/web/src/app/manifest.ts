import type { MetadataRoute } from 'next';
import { BRAND } from '@/lib/env';
import { color } from '@fb/shared-types';

/** PWA manifest — the owner's logo pack (round-square for "any", full-bleed square as maskable). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.nameHi} — ${BRAND.nameEn}`,
    short_name: BRAND.nameHi,
    description: 'रानीगंज, प्रतापगढ़ — किराना, फल-सब्ज़ी, मिठाई और ज़रूरी सामान घर तक',
    lang: 'hi-IN',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: color.paper,
    theme_color: color.band,
    categories: ['shopping', 'food'],
    icons: [
      { src: '/icons/icon-192.webp', sizes: '192x192', type: 'image/webp', purpose: 'any' },
      { src: '/icons/icon-512.webp', sizes: '512x512', type: 'image/webp', purpose: 'any' },
      { src: '/icons/maskable-512.webp', sizes: '512x512', type: 'image/webp', purpose: 'maskable' },
    ],
  };
}
