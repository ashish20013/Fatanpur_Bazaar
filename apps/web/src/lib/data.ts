import { notFound } from 'next/navigation';
import { cache } from 'react';
import type { CartView, HomeResponse, MeResponse, VillageOption } from '@fb/shared-types';
import { api, ApiError, apiPaged, safeApi, type Paged } from './api';
import { accessToken, guestKey } from './session';

/**
 * Server components ka data layer. Public data ISR (revalidate 60) se aata hai;
 * user-specific data hamesha no-store.
 */
export interface PublicSettings {
  supportPhone: string;
  whatsapp: string;
  /** support email (C75 — the contact when the shop number is hidden) */
  email: string;
  deliveryFee: string;
  minOrder: string;
  freeDeliveryAbove: string;
  storeOpen: string;
  storeClose: string;
  codEnabled: boolean;
  upiEnabled: boolean;
  /** Header promise, e.g. "30–60 मिनट" (setting delivery_window_label). */
  deliveryWindow: string;
  /** Length of one timer phase in minutes (green, then the same again in yellow). */
  timerMinutes: number;
  defaultDistrict: string;
  defaultPincode: string;
  requireLocation: boolean;
  /** A52 — map tiles (C73) and the GPS rules for a delivery pin (§11.2/11.4). */
  map: { tileUrl: string; attribution: string; gpsReadings: number; gpsMaxAgeSec: number; gpsThresholdM: number };
  /** The thin strip under the header. The shopkeeper owns all of it from Settings. */
  strip: { enabled: boolean; imageUrl: string | null; title: string | null; subtitle: string | null };
  /** Footer credit line — name, e-mail and optional site, all editable from the admin panel. */
  credit: { name: string; email: string; url: string };
  /** Play Store link. Empty until the app is published, and an empty value hides the badge. */
  playStoreUrl: string;
  /** The advertising strip above the goods: whether it shows, and how long a slide holds. */
  banner: { enabled: boolean; seconds: number };
  raw: Record<string, string | null>;
}

/** Dropped by the BFF when the panel saves settings, so a switch shows at once. */
export const SETTINGS_TAG = 'settings';
const FALLBACK: Record<string, string | null> = {};

export async function getSettings(): Promise<PublicSettings> {
  const raw = await safeApi<Record<string, string | null>>('/content/settings', FALLBACK, 300, [SETTINGS_TAG]);
  const s = (k: string, d = ''): string => raw[k] ?? d;
  return {
    supportPhone: s('support_phone'),
    // C75 — the API sends support_phone only while the owner shows it; WhatsApp + email are the contact otherwise
    whatsapp: s('whatsapp_number', s('support_phone')),
    email: s('email'),
    deliveryFee: s('delivery_fee', '20.00'),
    minOrder: s('min_order', '99.00'),
    freeDeliveryAbove: s('free_delivery_above', '299.00'),
    storeOpen: s('store_open_time', '07:00'),
    storeClose: s('store_close_time', '21:00'),
    codEnabled: s('cod_enabled', '1') === '1',
    upiEnabled: s('upi_enabled', '1') === '1',
    deliveryWindow: s('delivery_window_label', '30–60 मिनट') || '30–60 मिनट',
    timerMinutes: Math.min(120, Math.max(5, Number(s('delivery_timer_minutes', '30')) || 30)),
    defaultDistrict: s('default_district', 'प्रतापगढ़') || 'प्रतापगढ़',
    defaultPincode: s('default_pincode', ''),
    requireLocation: s('require_location', '1') === '1',
    map: {
      tileUrl: /^https:\/\/[^\s"'<>]+\{z\}[^\s"'<>]*\{x\}[^\s"'<>]*\{y\}/.test(s('map_tile_url')) ? s('map_tile_url') : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: s('map_tile_attribution', '© OpenStreetMap contributors') || '© OpenStreetMap contributors',
      gpsReadings: Math.min(10, Math.max(1, Number(s('gps_readings', '3')) || 3)),
      gpsMaxAgeSec: Math.min(600, Math.max(10, Number(s('gps_max_age_sec', '120')) || 120)),
      gpsThresholdM: Math.min(5000, Math.max(20, Number(s('gps_accuracy_threshold_m', '500')) || 500)),
    },
    strip: {
      enabled: s('strip_enabled', '1') === '1',
      imageUrl: s('strip_image_url') || null,
      // Empty string is a deliberate choice ("no second line"), so only a MISSING key falls back.
      title: raw.strip_title === undefined ? null : s('strip_title'),
      subtitle: raw.strip_subtitle === undefined ? null : s('strip_subtitle'),
    },
    credit: {
      name: s('footer_credit_name', 'ASK Infotech') || 'ASK Infotech',
      email: s('footer_credit_email'),
      url: s('footer_credit_url'),
    },
    // Only honoured when the badge is switched on AND a real link is set — see Footer.tsx.
    playStoreUrl: s('app_badge_enabled', '1') === '1' ? s('playstore_url') : '',
    banner: {
      enabled: s('home_banner_enabled', '1') === '1',
      // Clamped again in the component; a stray 0 here must never become a flicker on the page.
      seconds: Math.min(30, Math.max(2, Number(s('home_banner_seconds', '5')) || 5)),
    },
    raw,
  };
}

export async function getHome(lang: 'hi' | 'en' = 'hi'): Promise<HomeResponse> {
  const h = await safeApi<Partial<HomeResponse>>(`/catalog/home${lang === 'en' ? '?lang=en' : ''}`, {}, 60);
  // Normalise: an older cached payload (or an API mid-deploy) must never crash the shell.
  return {
    banners: h.banners ?? [],
    verticals: h.verticals ?? [],
    featured: h.featured ?? [],
    popular: h.popular ?? [],
    categories: h.categories ?? [],
    roots: h.roots ?? [],
    howVideos: h.howVideos ?? [],
    rail: h.rail ?? h.roots ?? [],
    sections: h.sections ?? [],
  };
}

export async function getVillages(): Promise<VillageOption[]> {
  const res = await safeApi<{ villages: VillageOption[] }>('/service-area/villages', { villages: [] }, 3600);
  return res.villages ?? [];
}

/** Cart guest key ya user token se — dono cookie me hain. */
export async function getCart(): Promise<CartView | null> {
  const [token, guest] = await Promise.all([accessToken(), guestKey()]);
  if (!token && !guest) return null;
  try {
    return await api<CartView>('/cart', { token, guestKey: guest });
  } catch {
    return null;
  }
}

/** The signed-in user. Request-scoped `cache`: layout, page and staffLang() share one API call. */
const loadMe = cache(async (): Promise<{ me: MeResponse | null; down: unknown }> => {
  const token = await accessToken();
  if (!token) return { me: null, down: null };
  try {
    return { me: await api<MeResponse>('/auth/me', { token }), down: null };
  } catch (e) {
    // say why in the server log (never the token)
    console.warn('getMe failed:', e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 200) : String(e).slice(0, 200));
    return { me: null, down: e instanceof ApiError && (e.status === 401 || e.status === 403) ? null : e };
  }
});
/** Who is looking, for a page that also works for a guest. */
export async function getMe(): Promise<MeResponse | null> {
  return (await loadMe()).me;
}
/**
 * v2 P12a — the same for a page that needs a login: null means "log in". When the server is only busy or restarting he IS
 * signed in; that is an error page with "try again", not the login page and another OTP.
 */
export async function getMeOrFail(): Promise<MeResponse | null> {
  const { me, down } = await loadMe();
  if (down) throw down;
  return me;
}

/** Authed GET — dashboard pages isi se data lete hain. */
export async function authed<T>(path: string): Promise<T> {
  try {
    return await authedRaw<T>(path);
  } catch (e) {
    // Signed in but not allowed here (a supervisor opening a page he was not given): "not found", not a crash page.
    if (e instanceof ApiError && e.status === 403) notFound();
    throw e;
  }
}
/** The same for a list with pages. */
export async function authedPaged<T>(path: string): Promise<Paged<T>> {
  try {
    return await apiPaged<T>(path, { token: await accessToken() });
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) notFound();
    throw e;
  }
}
/** The same, for a page that explains a 403 itself. */
export async function authedRaw<T>(path: string): Promise<T> {
  return api<T>(path, { token: await accessToken() });
}

/** v2 P3d — shops for the dukan patti and testimonials for the band above the footer (5 min). */
export function getShops(): Promise<import('@fb/shared-types').ShopCard[]> {
  return safeApi('/catalog/shops', [], 300);
}
/** C313 — everybody accepted who sells or works here, for the "our shops" line. */
export function getPartners(): Promise<import('@fb/shared-types').PartnerCard[]> {
  return safeApi('/catalog/partners', [], 300);
}
export function getTestimonials(): Promise<import('@fb/shared-types').Testimonial[]> {
  return safeApi('/content/testimonials', [], 300);
}

