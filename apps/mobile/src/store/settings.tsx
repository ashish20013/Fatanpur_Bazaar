import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { onPull } from '../hooks/usePull';
import { api } from '../services/api';
import { quietHours, type QuietHours, DOORS, doorOpen, isFeatureOn, JOIN_ROLES, joinOpen, mailButton, type MailButton, otherBazaarLink, rideKindsOn, type DoorKey, type JoinRole, type RideVehicleKind } from '@fb/shared-types';

/**
 * The shop's own settings, read from the API — the same `/content/settings` the website reads in
 * `apps/web/src/lib/data.ts getSettings()`, with the same keys and the same defaults.
 *
 * ⚠️ Why this exists: the app used to hard-code the delivery window, the minimum order, the
 * delivery fee and whether UPI was accepted. The shopkeeper changes those in the admin panel —
 * so the website would start saying "डिलीवरी मुफ़्त" while the app still said ₹20, and turning UPI
 * off would stop the website offering it while the app happily sent customers to a closed
 * payment route. Everything the owner can switch has to be read, never assumed.
 *
 * Failure is quiet on purpose: if the call fails the defaults below are the same ones the
 * website falls back to, so the shop still works on a bad connection.
 */
export interface PublicSettings {
  /** sent by the API only while the owner shows the shop number (C75) */
  supportPhone: string;
  whatsapp: string;
  email: string;
  deliveryFee: string;
  minOrder: string;
  freeDeliveryAbove: string;
  storeOpen: string;
  storeClose: string;
  codEnabled: boolean;
  upiEnabled: boolean;
  /** The header's promise, e.g. "30–60 मिनट". */
  deliveryWindow: string;
  timerMinutes: number;
  defaultDistrict: string;
  defaultPincode: string;
  /** When on, an address needs a GPS fix or written directions before it can be saved. */
  requireLocation: boolean;
  /** A52 — map tiles (C73) + GPS rules for a delivery pin (§11.2/11.4). */
  map: { tileUrl: string; attribution: string; gpsReadings: number; gpsMaxAgeSec: number; gpsThresholdM: number };
  /** The advertising strip above the goods: off until the owner switches it on. */
  bannerEnabled: boolean;
  /** How long one banner holds before the next, in seconds (the website clamps 2–30). */
  bannerSeconds: number;
  serviceRadiusKm: number;
  reviewsEnabled: boolean;
  showUpcomingCategories: boolean;
  acceptOrdersWhenClosed: boolean;
  /** v2 P2.2 — owner's feature flag: Refer & earn exists at all. */
  referralOn: boolean;
  /** C305 — login by email */
  mailLoginOn: boolean;
  /** C308 — the "log in with email" button on the login screen */
  mailButton: MailButton;
  /** v2 P5d — weekly / monthly plans (feature flag) and their slot words. */
  plansOn: boolean;
  /** v2 P6a — customer care chat (feature flag) and its words. */
  supportChatOn: boolean;
  /** v2 P6b — in-app voice call (needs customer care chat on too). */
  voiceCallOn: boolean;
  support: { welcomeHi: string; welcomeEn: string; hours: string };
  /** v2 P8a — returns policy text (A42), admin-editable */
  complaintPolicy: { hi: string; en: string };
  planSlots: { morning: string; evening: string };
  /** v2 P2.2 — owner's flag for the seller / worker / rider application form. */
  partnerApplyOn: boolean;
  /** v2 P12c — feature categories and registrations open in the app now */
  doors: DoorKey[];
  joins: JoinRole[];
  /** v2 P9b-2 — school / coaching listings */
  schoolsOn: boolean;
  shelfOn: boolean;
  listOn: boolean;
  listVoiceOn: boolean;
  /** v2 P11c */
  guideOn: boolean;
  /** v2 P11e */
  photoOn: boolean;
  photoMinutes: number;
  photoDays: number;
  /** v2 P11d */
  bulkOn: boolean;
  bulkMinDays: number;
  bulkContactHours: number;
  voiceOrderOn: boolean;
  /** v2 P9d-1 — doctor consultation inside the app: needs both `doctor` and `doctor_app` (a Play objection turns off only the app) */
  doctorAppOn: boolean;
  /** v2 P10a — rides vertical (rider vehicles; booking needs rides_app too) */
  ridesOn: boolean;
  ridesAppOn: boolean;
  /** v2 P14e — services (mistri, labour, farm work) */
  workOn: boolean;
  /** v2 P14g — medical stores (also needs "Medicines in the Android app") */
  medicalOn: boolean;
  /** v2 P14h — test centres (also needs "Doctors in the Android app") */
  labsOn: boolean;
  hospitalOn: boolean;
  /** how many days ahead a test can be booked */
  careDays: number;
  /** v2 P10b — kinds a customer can book in the app now */
  rideKinds: RideVehicleKind[];
  /** v2 P9d-2 — length of one consultation slot (min) */
  doctorSlotMinutes: number;
  /** v2 P9e — the owner's "another bazaar" link (switch on + https), else null */
  otherBazaar: { url: string; nameHi: string; nameEn: string } | null;
  /** v2 P3d — dukan patti switch and the social links (https only). */
  shopStripOn: boolean;
  /** C293 — no sound on any phone in these hours */
  night: QuietHours;
  social: { label: string; url: string }[];
}

export const DEFAULT_SETTINGS: PublicSettings = {
  night: quietHours({}),
  supportPhone: '',
  whatsapp: '',
  email: '',
  deliveryFee: '20.00',
  minOrder: '99.00',
  freeDeliveryAbove: '299.00',
  storeOpen: '07:00',
  storeClose: '21:00',
  codEnabled: true,
  upiEnabled: true,
  deliveryWindow: '30–60 मिनट',
  timerMinutes: 30,
  defaultDistrict: 'प्रतापगढ़',
  defaultPincode: '',
  requireLocation: true,
  map: { tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors', gpsReadings: 3, gpsMaxAgeSec: 120, gpsThresholdM: 500 },
  bannerEnabled: false,
  bannerSeconds: 5,
  serviceRadiusKm: 6,
  reviewsEnabled: true,
  showUpcomingCategories: true,
  acceptOrdersWhenClosed: false,
  referralOn: true,
  mailLoginOn: false,
  mailButton: 'NONE',
  plansOn: false,
  supportChatOn: false,
  voiceCallOn: false,
  support: { welcomeHi: '', welcomeEn: '', hours: '' },
  complaintPolicy: { hi: '', en: '' },
  planSlots: { morning: 'सुबह 7–10 बजे', evening: 'शाम 5–8 बजे' },
  partnerApplyOn: false,
  doors: [],
  joins: [],
  schoolsOn: false,
  shelfOn: false,
  listOn: false,
  listVoiceOn: false,
  guideOn: false,
  photoOn: false,
  photoMinutes: 30,
  photoDays: 30,
  bulkOn: false,
  bulkMinDays: 1,
  bulkContactHours: 6,
  voiceOrderOn: false,
  doctorAppOn: false,
  ridesOn: false,
  ridesAppOn: false,
  workOn: false,
  medicalOn: false,
  labsOn: false,
  hospitalOn: false,
  careDays: 7,
  rideKinds: [],
  otherBazaar: null,
  doctorSlotMinutes: 15,
  shopStripOn: true,
  social: [],
};

function parse(raw: Record<string, string | null>): PublicSettings {
  const s = (k: string, d = ''): string => raw[k] ?? d;
  const num = (k: string, d: number): number => {
    const n = Number(s(k, ''));
    return Number.isFinite(n) && n > 0 ? n : d;
  };
  return {
    supportPhone: s('support_phone'),
    whatsapp: s('whatsapp_number', s('support_phone')),
    email: s('email'),
    deliveryFee: s('delivery_fee', DEFAULT_SETTINGS.deliveryFee),
    minOrder: s('min_order', DEFAULT_SETTINGS.minOrder),
    freeDeliveryAbove: s('free_delivery_above', DEFAULT_SETTINGS.freeDeliveryAbove),
    storeOpen: s('store_open_time', DEFAULT_SETTINGS.storeOpen),
    storeClose: s('store_close_time', DEFAULT_SETTINGS.storeClose),
    codEnabled: s('cod_enabled', '1') === '1',
    upiEnabled: s('upi_enabled', '1') === '1',
    deliveryWindow: s('delivery_window_label', DEFAULT_SETTINGS.deliveryWindow) || DEFAULT_SETTINGS.deliveryWindow,
    timerMinutes: Math.min(120, Math.max(5, num('delivery_timer_minutes', DEFAULT_SETTINGS.timerMinutes))),
    defaultDistrict: s('default_district', DEFAULT_SETTINGS.defaultDistrict) || DEFAULT_SETTINGS.defaultDistrict,
    defaultPincode: s('default_pincode'),
    requireLocation: s('require_location', '1') === '1',
    map: {
      tileUrl: /^https:\/\/[^\s"'<>]+\{z\}[^\s"'<>]*\{x\}[^\s"'<>]*\{y\}/.test(s('map_tile_url', '')) ? s('map_tile_url', '') : DEFAULT_SETTINGS.map.tileUrl,
      attribution: s('map_tile_attribution', '') || DEFAULT_SETTINGS.map.attribution,
      gpsReadings: Math.min(10, Math.max(1, Number(s('gps_readings', '3')) || 3)),
      gpsMaxAgeSec: Math.min(600, Math.max(10, Number(s('gps_max_age_sec', '120')) || 120)),
      gpsThresholdM: Math.min(5000, Math.max(20, Number(s('gps_accuracy_threshold_m', '500')) || 500)),
    },
    bannerEnabled: s('home_banner_enabled', '0') === '1',
    bannerSeconds: Math.min(30, Math.max(2, num('home_banner_seconds', DEFAULT_SETTINGS.bannerSeconds))),
    serviceRadiusKm: num('service_radius_km', DEFAULT_SETTINGS.serviceRadiusKm),
    reviewsEnabled: s('reviews_enabled', '1') === '1',
    showUpcomingCategories: s('show_upcoming_categories', '1') === '1',
    acceptOrdersWhenClosed: s('accept_orders_when_closed', '0') === '1',
    referralOn: isFeatureOn(raw, 'referral'),
    mailLoginOn: isFeatureOn(raw, 'mail_login'),
    mailButton: mailButton(raw),
    plansOn: isFeatureOn(raw, 'plans'),
    supportChatOn: isFeatureOn(raw, 'support_chat'),
    voiceCallOn: isFeatureOn(raw, 'support_chat') && isFeatureOn(raw, 'voice_call'),
    support: { welcomeHi: s('support_welcome_hi', ''), welcomeEn: s('support_welcome_en', ''), hours: s('support_hours_label', '') },
    complaintPolicy: { hi: s('complaint_policy_hi', ''), en: s('complaint_policy_en', '') },
    planSlots: { morning: s('plan_morning_label', DEFAULT_SETTINGS.planSlots.morning) || DEFAULT_SETTINGS.planSlots.morning, evening: s('plan_evening_label', DEFAULT_SETTINGS.planSlots.evening) || DEFAULT_SETTINGS.planSlots.evening },
    partnerApplyOn: isFeatureOn(raw, 'partner_apply'),
    doors: (Object.keys(DOORS) as DoorKey[]).filter((k) => doorOpen(k, raw, true)),
    joins: JOIN_ROLES.filter((r) => joinOpen(r, raw, true)),
    schoolsOn: isFeatureOn(raw, 'schools'),
    shelfOn: isFeatureOn(raw, 'smart_shelf'),
    listOn: isFeatureOn(raw, 'list_shopping'),
    listVoiceOn: raw.list_voice_enabled !== '0',
    guideOn: isFeatureOn(raw, 'voice_guide'),
    photoOn: isFeatureOn(raw, 'list_photo'),
    photoMinutes: Number(raw.list_photo_minutes) || 30,
    photoDays: Number(raw.list_photo_days) || 30,
    bulkOn: isFeatureOn(raw, 'bulk_order'),
    bulkMinDays: Math.max(0, Number(raw.bulk_min_days ?? 1) || 0),
    bulkContactHours: Number(raw.bulk_contact_hours ?? 6) || 6,
    voiceOrderOn: isFeatureOn(raw, 'voice_guide') && raw.voice_order_enabled !== '0',
    doctorAppOn: isFeatureOn(raw, 'doctor_app'),
    ridesOn: isFeatureOn(raw, 'rides'),
    ridesAppOn: isFeatureOn(raw, 'rides') && isFeatureOn(raw, 'rides_app'),
    workOn: isFeatureOn(raw, 'work_booking'),
    careDays: Math.min(30, Number(raw.care_days_ahead ?? 7)),
    labsOn: isFeatureOn(raw, 'labs_app'),
    hospitalOn: isFeatureOn(raw, 'hospital_app'),
    medicalOn: isFeatureOn(raw, 'medstore_app'),
    rideKinds: isFeatureOn(raw, 'rides_app') ? rideKindsOn(raw) : [],
    doctorSlotMinutes: Number(raw.doctor_slot_minutes ?? 15) || 15,
    otherBazaar: otherBazaarLink(raw),
    night: quietHours(raw),
    shopStripOn: s('shop_strip_enabled', '1') !== '0',
    social: [
      { label: 'Facebook', url: s('social_facebook_url') },
      { label: 'Instagram', url: s('social_instagram_url') },
      { label: 'YouTube', url: s('social_youtube_url') },
    ].filter((x) => /^https:\/\/[^\s"'<>]+$/.test(x.url)),
  };
}

const SettingsContext = createContext<PublicSettings>(DEFAULT_SETTINGS);

export function useSettings(): PublicSettings {
  return useContext(SettingsContext);
}

export function SettingsProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_SETTINGS);

  const load = useCallback(async (): Promise<boolean> => {
    try {
      setSettings(parse(await api.get<Record<string, string | null>>('/content/settings')));
      return true;
    } catch {
      return false; // the defaults above match the website's own fallbacks: the shop keeps working
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // one lost request on a weak network must not leave the whole visit on the defaults
    const start = async (wait: number): Promise<void> => {
      clearTimeout(timer);
      if (!(await load())) timer = setTimeout(() => void start(Math.min(60_000, wait * 2)), wait);
    };
    void start(2000);
    // The shopkeeper may change a price or close UPI while the app sits in a pocket.
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'active') void start(2000);
    });
    const offPull = onPull(() => void load());
    return () => {
      clearTimeout(timer);
      offPull();
      sub.remove();
    };
  }, [load]);

  const value = useMemo(() => settings, [settings]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
