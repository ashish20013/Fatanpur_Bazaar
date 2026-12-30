/**
 * ⚠️ output: 'standalone' — Hostinger deploy me poora node_modules kabhi nahi jaata
 * (HOSTING_CAPACITY: .next/standalone = 56 MB / 2,096 files vs 300 MB+ with node_modules).
 * ⚠️ next build ka peak ~849 MB hai — CI me do build kabhi parallel mat chalana.
 */
const isProd = process.env.NODE_ENV === 'production';

/**
 * Security headers (SECURITY_AUDIT §5) on every response.
 * CSP: every page is rendered per request (the header shows the visitor's bag), so each one gets its own nonce:
 * src/proxy.ts puts it in the place of `__NONCE__`, and an inline script without it does not run (C266).
 * Everything else is locked: no plugins, no framing, no foreign forms, images/tiles/API only from known origins.
 */
function origin(u) {
  try {
    return new URL(u).origin;
  } catch {
    return '';
  }
}
const apiOrigin = origin(process.env.NEXT_PUBLIC_API_URL || '');
const wsOrigin = apiOrigin.replace(/^http/, 'ws');
const csp = [
  "default-src 'self'",
  // P4 — Cashfree's checkout script (loaded only on /pay/s); C253 — Google's map, loaded only where a map is on the page
  `script-src 'self' 'nonce-__NONCE__' https://sdk.cashfree.com https://maps.googleapis.com${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  `img-src 'self' data: blob: ${process.env.MAP_TILE_ORIGIN ?? 'https://tile.openstreetmap.org'} https://*.googleapis.com https://*.gstatic.com ${apiOrigin}`.trim(),
  "font-src 'self' https://fonts.gstatic.com",
  `connect-src 'self' ${apiOrigin} ${wsOrigin} https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com https://maps.googleapis.com${isProd ? '' : ' ws://localhost:* http://localhost:*'}`.trim(),
  "media-src 'self'",
  // P3c — a shop's video, loaded only when the customer taps it
  // C294 — customer care's box is a page of our own in a frame (/chat-box, the only one that may be framed)
  "frame-src 'self' https://www.youtube-nocookie.com https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://api.cashfree.com https://sandbox.cashfree.com",
  "frame-ancestors 'none'",
  "manifest-src 'self'",
  "worker-src 'self' blob:",
  ...(isProd ? ['upgrade-insecure-requests'] : []),
].join('; ');
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Location for the address form, microphone for voice search and calls, camera for the doctor's video
  // consultation (v2 P9d-3) — our own pages only, never an embedded frame.
  { key: 'Permissions-Policy', value: 'geolocation=(self), microphone=(self), camera=(self), payment=(), usb=()' },
  ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // Fixed at build time, like the headers below, and filled in per request by src/proxy.ts.
  env: { FB_CSP: csp },
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  // Keep Next's fetch/ISR cache on disk, not in the Node heap: on shared hosting every MB of RSS
  // counts (HOSTING_CAPACITY — 4 Node apps in 3 GB). Disk reads of a few KB are cheap.
  cacheMaxMemorySize: 0,
  productionBrowserSourceMaps: false,
  images: {
    // Sab images upload pe hi resize ho chuki hain (A27) — request-time resize kabhi nahi.
    unoptimized: true,
  },
  // Web app images process nahi karta (unoptimized: true) — sharp ki native binaries
  // (33 MB) aur typescript (8.7 MB) standalone me fokat ka weight hai. Hatao.
  // Key '**' zaroori hai — '/*' se Next.js ka 'next-server' trace match nahi hota
  // aur packages exclude nahi hote (picomatch pattern matching).
  outputFileTracingExcludes: {
    '**': [
      'node_modules/@img/**',
      'node_modules/sharp/**',
      'node_modules/typescript/**',
    ],
  },
  experimental: {
    // Sirf jo chahiye wahi bundle me aaye (First Load JS budget 110 KB).
    optimizePackageImports: ['@fb/shared-types'],
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/chat-box', headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }] },
      // The sprite URL carries a content hash (?v=…), so browsers may keep it for a year.
      { source: '/icons/sprite.svg', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // Fonts kabhi change nahi hote — repeat visitors ke liye 350 KB download bachao.
      { source: '/fonts/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      // Brand logos aur category art — 30 din cache (logo kabhi kabar badal sakta hai).
      { source: '/brand/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=2592000' }] },
      { source: '/icons/art.svg', headers: [{ key: 'Cache-Control', value: 'public, max-age=2592000' }] },
    ];
  },
  async rewrites() {
    /*
     * Socket.IO needs same-origin proxying.
     *
     * ⚠️ /uploads rewrite HATAYA GAYA HAI — ab `imageUrl()` absolute API URL return karta hai
     * (e.g. `https://api.fatanpurbazaar.com/uploads/...`). Browser SEEDHA API se image lega,
     * Next.js proxy skip — 3G pe double-hop timeout ka root cause ye proxy tha.
     *
     * Koi purani cached relative `/uploads/...` URL aaye to 404 milega — par `SafeImg` fallback
     * tile dikha dega, aur next page load pe absolute URL aa jaayega.
     */
    const api = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:3000';
    return [
      { source: '/socket/:path*', destination: `${api}/socket/:path*` },
      // v2 P8c — Android App Links: fatanpurbazaar.com/r/CODE opens the app when it is installed
      { source: '/.well-known/assetlinks.json', destination: '/api/assetlinks' },
    ];
  },
};

module.exports = nextConfig;
