import Config from 'react-native-config';

/**
 * Central place for build-time config. `react-native-config` reads `.env` at native build
 * time — see .env.example. The production fallback keeps a release APK working even if the
 * native config module fails to hand over the env at runtime; the emulator loopback is no use
 * on a customer's phone.
 */
const PRODUCTION_API = 'https://api.fatanpurbazaar.com';
const API_BASE_URL: string = (Config.API_BASE_URL || PRODUCTION_API).replace(/\/+$/, '');

/*
 * The public website. The app links to its policy pages (privacy, terms, refund, delivery)
 * instead of carrying its own copy: the shop edits that text from the admin panel, so a copy
 * inside the APK would go stale the first time a line changed — and a stale privacy policy is
 * exactly the thing Google Play checks.
 */
const PRODUCTION_SITE = 'https://fatanpurbazaar.com';
const SITE_URL: string = (Config.SITE_URL || PRODUCTION_SITE).replace(/\/+$/, '');

export const CONFIG = {
  apiBaseUrl: API_BASE_URL,
  apiUrl: `${API_BASE_URL}/v1`,
  socketUrl: API_BASE_URL,
  socketPath: Config.SOCKET_PATH ?? '/socket',
  /** Website root — policy aur madad ke page yahin se khulte hain. */
  siteUrl: SITE_URL,
  // C75 — contact numbers come from Global Admin (public settings), never from the build: nothing hardcoded.
  /** C249 — Google's map needs a key in the manifest (same .env line); without it the SDK stops the app, so the app asks here first. */
  googleMapsKey: Config.GOOGLE_MAPS_KEY ?? '',
  /** App version — synced with android/app/build.gradle versionName */
  appVersion: Config.APP_VERSION ?? '2.0',
} as const;

/**
 * The API serves image paths relative to its own origin ("/uploads/products/…").
 * The website resolves those against its own document origin; React Native has no document,
 * so a bare "/uploads/…" URI silently renders nothing — which is why every picture in the app
 * was blank. Every image URI coming from the API goes through this before <Image source>.
 */
export function assetUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (/^(https?:|data:|file:)/i.test(path)) return path;
  return `${CONFIG.apiBaseUrl}/${path.replace(/^\/+/, '')}`;
}
