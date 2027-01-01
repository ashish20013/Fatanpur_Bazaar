import { RIDE_VEHICLE_KINDS, type RideVehicleKind } from './api';
import { settingSpec } from './settings-registry';
/**
 * v2 P2.2 — feature flags (owner: "global admin kuch bhi disable kar sake — tab/feature UI se gayab").
 *
 * One catalogue, read by the API, the website and the app. Each flag is a `settings` row
 * `feature_<key>_enabled` ('1' / '0'), is_public = 1 so the website can hide its links without a
 * login. ONLY the global admin may change these rows (SettingsService enforces it — not the UI).
 *
 * OFF means GONE, not greyed out: no link, no page (404), no API (404), nothing in the sitemap or
 * JSON-LD. Verticals keep their own `vertical_*` rows (ComplianceService) and are global-admin-only
 * in exactly the same way.
 *
 * Adding a feature: add it here, add its INSERT IGNORE row in a migration with the same default,
 * then gate its API with `SettingsService.feature()` and its pages with `isFeatureOn()`.
 */
export const FEATURES = [
  {
    key: 'partner_apply',
    defaultOn: false,
    labelHi: 'सेलर / वर्कर / राइडर आवेदन',
    labelEn: 'Seller / worker / rider applications',
    hintEn: 'The public "become a seller / worker / rider" form and its card in the customer account.',
  },
  {
    key: 'blog',
    defaultOn: true,
    labelHi: 'ब्लॉग',
    labelEn: 'Blog',
    hintEn: 'Blog pages, footer link, blog entries in the sitemap.',
  },
  {
    key: 'referral',
    defaultOn: true,
    labelHi: 'रेफ़र करें और कमाएँ',
    labelEn: 'Refer & earn',
    hintEn: 'Referral code in the customer account; new sign-ups with a code are recorded and rewarded.',
  },
  {
    key: 'mail_login',
    defaultOn: false,
    labelHi: 'ईमेल से लॉगिन',
    labelEn: 'Login with email',
    hintEn: 'The code goes by email instead of SMS. Switches on only when Settings → Email works. While off, accounts without a mobile number cannot log in.',
  },
  {
    key: 'plans',
    defaultOn: false,
    labelHi: 'साप्ताहिक / मासिक प्लान',
    labelEn: 'Weekly / monthly plans',
    hintEn: 'Plan pages, "मेरे प्लान" in the customer account, plan deliveries every morning/evening.',
  },
  {
    key: 'support_chat',
    defaultOn: false,
    labelHi: 'कस्टमर केयर चैट',
    labelEn: 'Customer care chat',
    hintEn: '"मदद / चैट" for customers, sellers, riders; the Customer care hub for staff with support.manage.',
  },
  {
    key: 'voice_call',
    defaultOn: false,
    labelHi: 'ऐप/वेबसाइट के अंदर कॉल',
    labelEn: 'In-app voice call',
    hintEn: 'Audio only, max length from "Voice call: maximum length". Needs customer care chat on, and the TURN relay (Integrations) for village networks.',
  },
  {
    key: 'kheti_rates',
    defaultOn: false,
    labelHi: 'खेती के भाव (बीज, खाद, दवा)',
    labelEn: 'Farm input rates (seed, fertiliser)',
    hintEn: 'Farm rates on the page /bhav/kheti (it shows farm and mandi rates together) with today\'s rates typed by admin/supervisor (permission rates.manage), a home link and sitemap entry.',
  },
  {
    key: 'mandi_rates',
    defaultOn: false,
    labelHi: 'मंडी भाव (फ़सल)',
    labelEn: 'Mandi crop rates',
    hintEn: 'Mandi rates on the page /bhav/kheti — what traders pay for crops today. Typed by admin/supervisor; no outside price feed.',
  },
  {
    key: 'jewellery_rates',
    defaultOn: false,
    labelHi: 'सोना-चाँदी का भाव',
    labelEn: 'Gold & silver rates',
    hintEn: 'Public page /bhav/sona-chandi — today\'s gold/silver rate typed by admin/supervisor.',
  },
  {
    key: 'schools',
    defaultOn: false,
    labelHi: 'स्कूल और कोचिंग',
    labelEn: 'Schools & coaching',
    hintEn: 'Public list /school (approved listings only), "अपना स्कूल जोड़ें" for signed-in users, admin approval. Listing only — enquiries go to customer care; no phone numbers.',
  },
  {
    key: 'doctor',
    defaultOn: false,
    labelHi: 'डॉक्टर से परामर्श (वेबसाइट)',
    labelEn: 'Doctor consultation (website)',
    hintEn: 'Doctors apply from a "Doctor booking" category page (registration number checked by someone with doctors.verify), set their own fee; public doctor list. Bookings and video come in later slices.',
  },
  {
    key: 'doctor_app',
    defaultOn: false,
    labelHi: 'डॉक्टर से परामर्श (ऐप)',
    labelEn: 'Doctor consultation (Android app)',
    hintEn: 'The same inside the Android app, on or off by itself (C241).',
  },
  {
    key: 'rides',
    defaultOn: false,
    labelHi: 'सवारी — बाइक / ऑटो / टैक्सी (वेबसाइट)',
    labelEn: 'Rides — bike / auto / taxi (website)',
    hintEn: 'Riders add their ride vehicle + papers, someone with rides.verify checks them. Needs a current legal-check record (Admin → Ride vehicles → Legal check) before it can be switched on. Customers book only vehicle types switched on in Settings → Rides with a fare above 0.',
  },
  {
    key: 'rides_app',
    defaultOn: false,
    labelHi: 'सवारी (ऐप)',
    labelEn: 'Rides (Android app)',
    hintEn: 'Ride booking inside the Android app. Separate so the app can stay off while the website runs. Needs "Rides (website)" on too.',
  },
  {
    key: 'work_booking',
    defaultOn: false,
    labelHi: 'सेवाएँ — मिस्त्री, मज़दूर, बिजली, खेती का काम',
    labelEn: 'Services — mason, labour, electrician, farm work',
    hintEn: 'Workers list their jobs, a customer books at that price or agrees one in chat, and pays first. Kinds of work and listings: Admin → Services.',
  },
  {
    key: 'medstore',
    defaultOn: false,
    labelHi: 'मेडिकल स्टोर',
    labelEn: 'Medical stores',
    hintEn: 'Licensed medical stores register, list their medicines and take prescriptions customers upload; paid first. Papers, medicines and returns: Admin → Medical stores.',
  },
  {
    key: 'medstore_app',
    defaultOn: false,
    labelHi: 'मेडिकल स्टोर (ऐप)',
    labelEn: 'Medical stores (Android app)',
    hintEn: 'The same inside the Android app, on or off by itself.',
  },
  {
    key: 'labs',
    defaultOn: false,
    labelHi: 'जाँच केंद्र (पैथोलॉजी, एक्स-रे, अल्ट्रासाउंड)',
    labelEn: 'Test centres (pathology, X-ray, ultrasound)',
    hintEn: 'Registered pathology and diagnostic centres list their tests; customers book a time (sample at home, a visit, or picked up and dropped), pay first and get the report on the phone. Centres and bookings: Admin → Test centres.',
  },
  {
    key: 'labs_app',
    defaultOn: false,
    labelHi: 'जाँच केंद्र (ऐप)',
    labelEn: 'Test centres (Android app)',
    hintEn: 'The same inside the Android app, on or off by itself.',
  },
  {
    key: 'hospital',
    defaultOn: false,
    labelHi: 'अस्पताल',
    labelEn: 'Hospitals',
    hintEn: 'Registered hospitals list doctors, operations, beds, ICU and tests with charges; customers book a time or ask for the ambulance and pay first. Hospitals and bookings: Admin → Test centres and hospitals.',
  },
  {
    key: 'hospital_app',
    defaultOn: false,
    labelHi: 'अस्पताल (ऐप)',
    labelEn: 'Hospitals (Android app)',
    hintEn: 'The same inside the Android app, on or off by itself.',
  },
  {
    key: 'smart_shelf',
    defaultOn: false,
    labelHi: '"आपके लिए" शेल्फ़',
    labelEn: '"For you" shelf',
    hintEn: 'Home page row for a signed-in customer from his own past orders (due again, often bought, bought together, season). Worked out every night. Medicines are never shown.',
  },
  {
    key: 'list_shopping',
    defaultOn: false,
    labelHi: 'बोलकर / लिखकर लिस्ट से खरीदें',
    labelEn: 'Shop from a spoken / typed list',
    hintEn: '"2 kilo aloo, aadha kilo pyaaz" → the customer checks what was understood → cart. Nothing is added without his yes. Microphone: Settings → Catalog.',
  },
  {
    key: 'voice_guide',
    defaultOn: false,
    labelHi: 'बोलकर मदद और बोलकर "हाँ"',
    labelEn: 'Spoken help and a spoken "yes"',
    hintEn: 'A "Listen" button tells the customer what to do on each screen; he can switch on automatic speaking. Cash orders can be confirmed by saying "haan" after the total is read out (Settings → Orders). The phone speaks and listens; no sound reaches our server.',
  },
  {
    key: 'bulk_order',
    defaultOn: false,
    labelHi: 'शादी / पूजा का बड़ा ऑर्डर',
    labelEn: 'Big orders (wedding / puja)',
    hintEn: 'The customer sends a list and a date; you talk to him, send a final price, he pays it all first. Panel: Big orders. Works without the "list shopping" switch.',
  },
  {
    key: 'list_photo',
    defaultOn: false,
    labelHi: 'पर्ची की फ़ोटो से लिस्ट',
    labelEn: 'List from a photo',
    hintEn: 'On the list and big-order screens. The Android app reads a clear photo on the phone itself; other photos go to customer care (panel: List photos), who write the list for him. Needs list shopping or big orders.',
  },
  {
    key: 'other_bazaar',
    defaultOn: false,
    labelHi: 'दूसरे बाज़ार से खरीदें (लिंक)',
    labelEn: 'Shop at another bazaar (link out)',
    hintEn: 'Shows a "दूसरे बाज़ार से खरीदें" link on the website and app that sends people to the link set in Settings → Brand → "Another bazaar: link" (https only, owner only). Nothing is sold here; the page /dusra-bazaar only redirects.',
  },
  {
    key: 'pharmacy_app',
    defaultOn: false,
    labelHi: 'दवाइयाँ — पुरानी श्रेणी (ऐप)',
    labelEn: 'Old medicines category (Android app)',
    hintEn: 'Pharmacy categories inside the Android app (the website pharmacy follows its own vertical switch). Off until the Play health declaration is accepted.',
  },
  {
    key: 'farm_news',
    defaultOn: false,
    labelHi: 'खाद-गोदाम (किसान सूचना)',
    labelEn: 'Fertiliser news (farmers)',
    hintEn: 'Page /khad: anyone signed in tells where fertiliser or seed is given out today. Posts go by themselves after the days set in Settings → Content.',
  },
  {
    key: 'schemes',
    defaultOn: false,
    labelHi: 'सरकारी योजना',
    labelEn: 'Government schemes',
    hintEn: 'Page /yojana. Written only by an admin (board.manage), registered CSC centres and people you approved (Admin → Notice board → CSC). Every post carries the official link.',
  },
  {
    key: 'jobs',
    defaultOn: false,
    labelHi: 'नौकरी (सरकारी / प्राइवेट)',
    labelEn: 'Jobs (government / private)',
    hintEn: 'Page /naukri, written by the same people. Last date, exam, admit card and result stay in one post; it goes 30 days after the result.',
  },
  {
    key: 'lawyers',
    defaultOn: false,
    labelHi: 'वकील (सूची)',
    labelEn: 'Lawyers (directory)',
    hintEn: 'Page /vakil: a plain list a lawyer adds himself to; shown only after you check his Bar Council number. No rating, no fee, no "best" (Bar Council Rule 36). Take a lawyer\'s written advice before switching it on.',
  },
  {
    key: 'land',
    defaultOn: false,
    labelHi: 'खेत-ज़मीन (बेचना-खरीदना)',
    labelEn: 'Land for sale',
    hintEn: 'Page /zameen: the owner lists his land standing on it (the phone\'s GPS is taken). Buyer and seller write to each other inside the app; needs customer care chat on.',
  },
] as const;

export type FeatureKey = (typeof FEATURES)[number]['key'];

/**
 * C241 (owner 29 Dec) — health categories with one switch for the website and one for the Android app. Neither needs the
 * other: Google Play may ask for the app alone to drop one. The old medicines category (our own stock) is a vertical on
 * the website, so its website switch is that vertical's.
 */
export const SENSITIVE = [
  { key: 'medstore', labelHi: 'मेडिकल स्टोर', labelEn: 'Medical stores', web: 'feature_medstore_enabled', app: 'feature_medstore_app_enabled' },
  { key: 'labs', labelHi: 'जाँच केंद्र / लैब', labelEn: 'Test centres / labs', web: 'feature_labs_enabled', app: 'feature_labs_app_enabled' },
  { key: 'hospital', labelHi: 'अस्पताल', labelEn: 'Hospitals', web: 'feature_hospital_enabled', app: 'feature_hospital_app_enabled' },
  { key: 'doctor', labelHi: 'वीडियो डॉक्टर', labelEn: 'Video doctor', web: 'feature_doctor_enabled', app: 'feature_doctor_app_enabled' },
  { key: 'pharmacy', labelHi: 'दवाइयाँ (पुरानी श्रेणी, अपना स्टॉक)', labelEn: 'Old medicines category (our own stock)', web: 'vertical_PHARMACY_enabled', app: 'feature_pharmacy_app_enabled' },
] as const;
const TWIN: Partial<Record<FeatureKey, FeatureKey>> = { medstore: 'medstore_app', labs: 'labs_app', hospital: 'hospital_app', doctor: 'doctor_app' };
/** The server serves a feature while either door is open; each door looks at its own switch. */
export const appTwin = (k: FeatureKey): FeatureKey | undefined => TWIN[k];

export function featureSettingKey(k: FeatureKey): string {
  return `feature_${k}_enabled`;
}

/** Settings keys only the global admin may change: every feature flag and every vertical switch. */
/** Owner-only settings that are not feature switches. */
const GLOBAL_ONLY_KEYS: ReadonlySet<string> = new Set(['activity_log_retention_days']);

export function isGlobalOnlySetting(key: string): boolean {
  // v2 P2.6: the settings registry marks owner-only keys too (privacy switches, login lifetimes, maintenance…)
  return /^feature_[a-z0-9_]+_enabled$/.test(key) || /^vertical_[A-Z_]+_enabled$/.test(key) || GLOBAL_ONLY_KEYS.has(key) || settingSpec(key)?.globalOnly === true;
}

/** Read a flag from a settings map (public settings on the web, the full map on the API). */
export function isFeatureOn(settings: Readonly<Record<string, string | null | undefined>>, k: FeatureKey): boolean {
  const v = settings[featureSettingKey(k)];
  if (v === undefined || v === null || v === '') return FEATURES.find((f) => f.key === k)?.defaultOn ?? false;
  return v === '1' || v.toLowerCase() === 'true';
}

/** C308 — the small "log in with email" button: drawn, there but not seen (it still works), or absent. */
export type MailButton = 'SHOW' | 'INVISIBLE' | 'NONE';
export function mailButton(settings: Readonly<Record<string, string | null | undefined>>): MailButton {
  if (!isFeatureOn(settings, 'mail_login') || settings.mail_login_button_show === '0') return 'NONE';
  return settings.mail_login_button_invisible === '1' ? 'INVISIBLE' : 'SHOW';
}

/** v2 P9e (C160): the "another bazaar" link, or null when the switch is off or the link is not a plain https URL. */
export function otherBazaarLink(settings: Readonly<Record<string, string | null | undefined>>): { url: string; nameHi: string; nameEn: string } | null {
  if (!isFeatureOn(settings, 'other_bazaar')) return null;
  const url = (settings.other_bazaar_url ?? '').trim();
  if (!/^https:\/\/[^\s/?#@]+\.[^\s/?#@]+(?:[/?#]\S*)?$/.test(url)) return null;
  const nameHi = (settings.other_bazaar_name_hi ?? '').trim() || 'दूसरे बाज़ार से खरीदें';
  const nameEn = (settings.other_bazaar_name_en ?? '').trim() || 'Shop at another bazaar';
  return { url, nameHi: nameHi.slice(0, 40), nameEn: nameEn.slice(0, 40) };
}

/** v2 P10b (C163): vehicle kinds a customer can book now — switch `rides` on, the kind switched on, its fare > 0. */
export function rideKindsOn(settings: Readonly<Record<string, string | null | undefined>>): RideVehicleKind[] {
  if (!isFeatureOn(settings, 'rides')) return [];
  return RIDE_VEHICLE_KINDS.filter((k) => {
    const on = settings[`ride_${k.toLowerCase()}_enabled`];
    const rate = Number(settings[`ride_rate_${k.toLowerCase()}_per_km`] ?? 0);
    return (on === '1' || on === 'true') && Number.isFinite(rate) && rate > 0;
  });
}
