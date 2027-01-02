/**
 * v2 P2.6 — MASTER §5: ONE registry for every Global Admin setting, used by the API (validation, who may change
 * it, secrets), the website and the app (the form draws itself from this: name hi/en, help, input, confirm).
 * A key the database has but this list does not still works (shown with its DB label) — nothing breaks.
 *
 * Flags:
 *  - secret     stored encrypted, write-only, never sent back (only "set / not set")
 *  - globalOnly only the owner (GLOBAL_ADMIN) may change it, even an ADMIN with settings.manage cannot
 *  - confirm    the screen asks "are you sure" (a wrong value can stop orders / payments / logins)
 *  - envOnly    shown, never changeable from the panel (lives in the server .env — MASTER §5.3, rule 6)
 *  - system     written by the system itself (e.g. the shop pin confirmation) — shown read-only
 */

import { YOUTUBE_LINK_PATTERN } from './how-videos';

export type SettingType = 'string' | 'int' | 'decimal' | 'bool' | 'time' | 'json';

export interface SettingSpec {
  group: SettingGroup;
  type: SettingType;
  labelHi: string;
  labelEn: string;
  helpHi?: string;
  helpEn?: string;
  min?: number;
  max?: number;
  /** allowed values for a string setting */
  options?: readonly string[];
  /** a string that must match (checked on save) */
  pattern?: string;
  secret?: boolean;
  globalOnly?: boolean;
  confirm?: boolean;
  envOnly?: boolean;
  system?: boolean;
}

export const SETTING_GROUPS = [
  'privacy',
  'brand',
  'order',
  'payment',
  'geo',
  'delivery',
  'tracking',
  'service',
  'rides',
  'catalog',
  'content',
  'communication',
  'integrations',
  'auth',
  'security',
  'system',
] as const;
export type SettingGroup = (typeof SETTING_GROUPS)[number] | 'feature' | 'vertical';

export const SETTING_GROUP_LABELS: Record<SettingGroup, { hi: string; en: string }> = {
  privacy: { hi: 'नंबर की गोपनीयता', en: 'Privacy — contact numbers' },
  brand: { hi: 'ब्रांड और संपर्क', en: 'Brand & contact' },
  order: { hi: 'ऑर्डर', en: 'Orders' },
  payment: { hi: 'भुगतान', en: 'Payments' },
  geo: { hi: 'डिलीवरी क्षेत्र', en: 'Service area' },
  delivery: { hi: 'लोकेशन और डिलीवरी', en: 'Location & delivery' },
  tracking: { hi: 'लाइव ट्रैकिंग', en: 'Live tracking' },
  service: { hi: 'सेवाएं (बुकिंग)', en: 'Services (booking)' },
  rides: { hi: 'सवारी (बाइक / ऑटो / टैक्सी)', en: 'Rides (bike / auto / taxi)' },
  catalog: { hi: 'सामान', en: 'Catalog' },
  content: { hi: 'वेबसाइट सामग्री', en: 'Website content' },
  communication: { hi: 'कस्टमर केयर / चैट', en: 'Customer care / chat' },
  integrations: { hi: 'जुड़ी सेवाएं', en: 'Integrations' },
  auth: { hi: 'लॉगिन', en: 'Login' },
  security: { hi: 'सुरक्षा', en: 'Security' },
  system: { hi: 'सिस्टम', en: 'System' },
  feature: { hi: 'फ़ीचर', en: 'Features' },
  vertical: { hi: 'श्रेणियाँ', en: 'Verticals' },
};

const S = (
  group: SettingGroup,
  type: SettingType,
  labelHi: string,
  labelEn: string,
  more: Partial<Omit<SettingSpec, 'group' | 'type' | 'labelHi' | 'labelEn'>> = {},
): SettingSpec => ({ group, type, labelHi, labelEn, ...more });

const HHMM = '^([01]\\d|2[0-3]):[0-5]\\d$';
const URL_HTTPS = '^(|https://\\S+)$';
const EMAIL = '^(|[^\\s@]+@[^\\s@]+\\.[^\\s@]+)$';
const PHONE10 = '^(|[6-9]\\d{9})$';

export const SETTINGS_REGISTRY: Readonly<Record<string, SettingSpec>> = {
  // ── privacy (owner, 17 Dec 2026, C75) ──
  show_support_phone: S('privacy', 'bool', 'दुकान का नंबर वेबसाइट/ऐप पर दिखाएं', 'Show the shop phone number on website/app', {
    helpHi: 'बंद = हेडर, कॉल पट्टी, माफ़ी स्क्रीन, ऑर्डर पेज, Google जानकारी — कहीं नंबर नहीं; ईमेल और WhatsApp दिखेंगे (MASTER §2)',
    helpEn: 'Off = no number anywhere (header, call strip, sorry screen, order page, Google data); email and WhatsApp shown instead',
    globalOnly: true,
    confirm: true,
  }),
  share_phone_rider_customer: S('privacy', 'bool', 'राइडर और ग्राहक एक-दूसरे का नंबर देखें', 'Rider and customer see each other’s number', {
    helpHi: 'अभी चालू — ऐप के अंदर कॉल (P6) चलने और जाँचने के बाद ही बंद करें। बंद = API से नंबर हट जाता है, सिर्फ़ छुपता नहीं',
    helpEn: 'Keep on until in-app calling (P6) works and is tested. Off = the number is removed from the API, not just hidden',
    globalOnly: true,
    confirm: true,
  }),

  // ── brand ──
  site_name: S('brand', 'string', 'साइट का नाम (English)', 'Site name (English)', { max: 80 }),
  site_name_hi: S('brand', 'string', 'साइट का नाम (हिंदी)', 'Site name (Hindi)', { max: 80 }),
  store_address: S('brand', 'string', 'दुकान का पता', 'Shop address', { max: 300, helpHi: 'Google Business जैसा पूरा पता', helpEn: 'Full address as on Google Business' }),
  email: S('brand', 'string', 'सहायता ईमेल', 'Support email', { pattern: EMAIL, helpHi: 'ग्राहक इसी पर लिखेंगे — हर जगह दिखता है', helpEn: 'Shown everywhere as the contact' }),
  whatsapp_number: S('brand', 'string', 'WhatsApp नंबर (10 अंक)', 'WhatsApp number (10 digits)', { pattern: PHONE10, helpHi: 'WhatsApp बटन के लिए', helpEn: 'For the WhatsApp button' }),
  support_phone: S('brand', 'string', 'दुकान का फ़ोन नंबर (10 अंक)', 'Shop phone number (10 digits)', {
    pattern: PHONE10,
    helpHi: 'तभी दिखेगा जब "दुकान का नंबर दिखाएं" चालू हो',
    helpEn: 'Shown only when "Show the shop phone number" is on',
  }),
  playstore_url: S('brand', 'string', 'Play Store लिंक', 'Play Store link', { pattern: URL_HTTPS }),
  android_cert_sha256: S('integrations', 'string', 'ऐप की signing SHA-256 (Play Console → App integrity)', 'Android app signing SHA-256 (Play Console → App integrity)', { max: 400, helpHi: 'इससे fatanpurbazaar.com/r/… वाला लिंक सीधे ऐप में खुलता है। कई हों तो कॉमा से अलग करें।', helpEn: 'Lets fatanpurbazaar.com/r/… links open the app (App Links). Several: comma-separated.' }),
  app_badge_enabled: S('brand', 'bool', 'ऐप डाउनलोड बैज दिखाएं', 'Show the app download badge'),
  home_banner_enabled: S('brand', 'bool', 'होम पर बैनर पट्टी', 'Home page banner strip'),
  home_banner_seconds: S('brand', 'int', 'हर बैनर कितने सेकंड', 'Seconds per banner', { min: 2, max: 30 }),
  footer_credit_name: S('brand', 'string', 'फ़ुटर क्रेडिट — नाम', 'Footer credit — name', { max: 80 }),
  footer_credit_email: S('brand', 'string', 'फ़ुटर क्रेडिट — ईमेल', 'Footer credit — email', { pattern: EMAIL }),
  footer_credit_url: S('brand', 'string', 'फ़ुटर क्रेडिट — वेबसाइट', 'Footer credit — website', { pattern: URL_HTTPS }),
  social_facebook_url: S('brand', 'string', 'Facebook पेज लिंक', 'Facebook page link', { pattern: URL_HTTPS }),
  social_instagram_url: S('brand', 'string', 'Instagram लिंक', 'Instagram link', { pattern: URL_HTTPS }),
  social_youtube_url: S('brand', 'string', 'YouTube लिंक', 'YouTube link', { pattern: URL_HTTPS }),
  other_bazaar_url: S('brand', 'string', 'दूसरा बाज़ार — लिंक', 'Another bazaar: link', { pattern: URL_HTTPS, max: 300, globalOnly: true, helpHi: 'सिर्फ़ https। स्विच "दूसरे बाज़ार से खरीदें" चालू हो तभी दिखता है।', helpEn: 'https only. Shown only when the "Shop at another bazaar" switch is on.' }),
  other_bazaar_name_hi: S('brand', 'string', 'दूसरा बाज़ार — बटन का शब्द (हिंदी)', 'Another bazaar: button text (Hindi)', { max: 40 }),
  other_bazaar_name_en: S('brand', 'string', 'दूसरा बाज़ार — बटन का शब्द (English)', 'Another bazaar: button text (English)', { max: 40 }),

  // ── orders ──
  min_order: S('order', 'decimal', 'कम से कम ऑर्डर (₹)', 'Minimum order (₹)', { min: 0, max: 100000, helpHi: 'गाँव/इलाके का नियम इसके ऊपर जीतता है', helpEn: 'A village/locality rule wins over this' }),
  delivery_fee: S('order', 'decimal', 'डिलीवरी शुल्क (₹)', 'Delivery fee (₹)', { min: 0, max: 10000 }),
  free_delivery_above: S('order', 'decimal', 'इससे ऊपर डिलीवरी मुफ़्त (₹)', 'Free delivery above (₹)', { min: 0, max: 100000 }),
  bulk_contact_hours: S('order', 'int', 'बड़े ऑर्डर पर इतने घंटे में ग्राहक से बात (फिर अलर्ट)', 'Contact the customer about a big order within (hours) — then an alert', { min: 1, max: 72 }),
  bulk_min_days: S('order', 'int', 'बड़ा ऑर्डर कम से कम इतने दिन पहले', 'A big order needs at least this many days', { min: 0, max: 60 }),
  bulk_advance_percent: S('order', 'int', 'बड़े ऑर्डर में एडवांस (दाम का %) — बाकी डिलीवरी पर। 100 = पूरा पहले', 'Big order: advance (% of the price) — the rest at delivery. 100 = all of it first', { min: 1, max: 100 }),
  bulk_quote_days: S('order', 'int', 'बड़े ऑर्डर का दाम इतने दिन पक्का', 'A big order price stays valid for (days)', { min: 1, max: 30 }),
  voice_order_enabled: S('order', 'bool', 'COD ऑर्डर बोलकर "हाँ" से पक्का हो सके', 'Cash orders can be confirmed by saying "yes"', { helpEn: 'Needs the feature "Spoken help". Online payment is never made by voice.' }),
  default_eta_minutes: S('order', 'int', 'डिलीवरी का सामान्य समय (मिनट)', 'Default delivery time (min)', { min: 10, max: 1440 }),
  delivery_window_label: S('order', 'string', 'हेडर में डिलीवरी का वादा', 'Delivery promise in the header', { max: 60 }),
  delivery_timer_minutes: S('order', 'int', 'ऑर्डर टाइमर (मिनट)', 'Order timer (min)', { min: 5, max: 600 }),
  eta_buffer_minutes: S('order', 'int', 'समय में अतिरिक्त मिनट', 'ETA buffer (min)', { min: 0, max: 240 }),
  prep_minutes: S('order', 'int', 'पैकिंग का समय (मिनट)', 'Packing time (min)', { min: 0, max: 240 }),
  // C299 (owner 31 Dec) — how often a request rings before the admin is asked
  ring_times: S('order', 'int', 'जवाब न मिले तो कितनी बार घंटी, फिर एडमिन के पास', 'No answer: ring this many times, then the admin', { min: 1, max: 10, helpHi: 'ऑर्डर, दुकान, मिस्त्री, मेडिकल, जाँच केंद्र: सब पर। घंटियाँ उनके अपने समय में बराबर बँट जाती हैं। सवारी की घंटी "सवारी" वाले हिस्से में है।', helpEn: 'Orders, shops, workers, medical stores, test centres. The rings are spread evenly over the minutes each one has. Rides have their own numbers under Rides.' }),
  ring_times_order: S('order', 'int', 'सिर्फ़ डिलीवरी ऑर्डर: कितनी बार (0 = ऊपर वाला)', 'Delivery orders only: how many rings (0 = as above)', { min: 0, max: 10 }),
  ring_times_seller: S('order', 'int', 'सिर्फ़ दुकान: कितनी बार (0 = ऊपर वाला)', 'Shops only: how many rings (0 = as above)', { min: 0, max: 10 }),
  ring_times_worker: S('order', 'int', 'सिर्फ़ मिस्त्री-मज़दूर: कितनी बार (0 = ऊपर वाला)', 'Workers only: how many rings (0 = as above)', { min: 0, max: 10 }),
  ring_times_medical: S('order', 'int', 'सिर्फ़ मेडिकल, जाँच, अस्पताल: कितनी बार (0 = ऊपर वाला)', 'Medical stores, centres, hospitals only: how many rings (0 = as above)', { min: 0, max: 10 }),
  seller_accept_minutes: S('order', 'int', 'दुकान इतने मिनट में पैकिंग शुरू करे (फिर कस्टमर केयर को अलर्ट)', 'Shop must start packing within (min) — then customer care is alerted', { min: 2, max: 240 }),
  // v2 P9c-2 (C156, owner 22 Dec) — worker booking
  worker_accept_minutes: S('order', 'int', 'मज़दूर/कारीगर इतने मिनट में बुकिंग ले (फिर एडमिन को अलर्ट)', 'A worker must take a booking within (min) — then the admin is alerted', { min: 5, max: 720 }),
  // v2 P14e — services (mason, electrician, farm work …)
  work_reply_minutes: S('order', 'int', 'सेवा: मिस्त्री इतने मिनट में दाम का जवाब न दे तो एडमिन को बताएँ', 'Services: tell the admin when a worker has not answered a price within (min)', { min: 5, max: 1440 }),
  work_max_price: S('order', 'int', 'सेवा: एक बुकिंग का सबसे ज़्यादा दाम (₹)', 'Services: highest price of one booking (₹)', { min: 100, max: 500000 }),
  rider_docs_required: S('order', 'string', 'राइडर: मंज़ूरी से पहले ज़रूरी काग़ज़', 'Delivery riders: papers needed before approval', { max: 60, helpEn: 'AADHAAR, PAN — comma between them; NONE = no paper. A photo of each, with its number (Aadhaar: masked card, last 4 digits).' }),
  shop_docs_required: S('order', 'string', 'दुकान: मंज़ूरी से पहले ज़रूरी काग़ज़', 'Shops: papers needed before approval', { max: 80, helpEn: 'SHOP_PHOTO, PAN, GST, FSSAI, BANK_PROOF — comma between them; NONE = no paper. Medical stores, centres and hospitals have their own list.' }),
  work_docs_required: S('order', 'string', 'सेवा: काम दिखने से पहले ज़रूरी काग़ज़', 'Services: papers needed before a worker is shown', { max: 60, helpEn: 'AADHAAR, PAN — comma between them. A photo of each, with its number (Aadhaar: masked card, last 4 digits).' }),
  med_docs_required: S('order', 'string', 'मेडिकल स्टोर: मंज़ूरी से पहले ज़रूरी काग़ज़', 'Medical stores: papers needed before approval', { max: 120, helpEn: 'DRUG_LICENCE, PHARMACIST, SHOP_PHOTO, PAN, AADHAAR, GST — comma separated' }),
  med_commission_pct: S('order', 'decimal', 'मेडिकल स्टोर: नई दुकान का कमीशन %', 'Medical stores: commission % of a new store', { min: 0, max: 50, helpEn: 'Applies to stores approved from now on; change one store in Sellers.' }),
  med_accept_minutes: S('order', 'int', 'मेडिकल स्टोर: इतने मिनट में जवाब न मिले तो एडमिन को बताएँ', 'Medical stores: tell the admin when nobody answers for (minutes)', { min: 3, max: 240 }),
  med_quote_minutes: S('order', 'int', 'मेडिकल स्टोर: पर्ची लेकर बिल न भेजे तो बाकी दुकानों को दें (मिनट)', 'Medical stores: prescription taken but no bill sent, give it to the others after (minutes)', { min: 5, max: 240 }),
  med_pay_minutes: S('order', 'int', 'मेडिकल स्टोर: पर्ची के बिल का भुगतान इतने मिनट में', 'Medical stores: a prescription bill must be paid within (minutes)', { min: 15, max: 1440 }),
  pool_outside_minutes: S('order', 'int', 'अपना डिलीवरी बॉय न ले तो इतने मिनट बाद बाहर वाले राइडर को ऑर्डर दें (0 = कभी नहीं)', 'None of our delivery boys took the order: ring the outside riders after (minutes, 0 = never)', { min: 0, max: 60 }),
  med_delivery_by: S('order', 'string', 'दवा कौन पहुँचाए', 'Medicines are brought by', { options: ['RIDER', 'STORE'], helpEn: 'RIDER = our delivery riders (then ride-only riders, then you are told). STORE = the medical store itself. Orders already placed keep their way.' }),
  med_delivery_fee: S('order', 'decimal', 'दवा का डिलीवरी चार्ज (हमारा राइडर, ₹)', 'Medicines: delivery charge when our rider brings them (₹)', { min: 0, max: 500 }),
  med_return_hours: S('order', 'int', 'मेडिकल स्टोर: डिलीवरी के इतने घंटे तक वापसी', 'Medical stores: returns allowed for (hours) after delivery', { min: 0, max: 168 }),
  med_min_expiry_days: S('order', 'int', 'मेडिकल स्टोर: दवा में कम से कम इतने दिन बाकी हों', 'Medical stores: a medicine must have at least (days) left', { min: 1, max: 365 }),
  med_max_delivery_fee: S('order', 'int', 'मेडिकल स्टोर: सबसे ज़्यादा डिलीवरी चार्ज (₹)', 'Medical stores: highest delivery charge (₹)', { min: 0, max: 500 }),
  med_blocked_words: S('order', 'string', 'मेडिकल स्टोर: ये दवाएँ नहीं बिकेंगी (नाम या साल्ट, कॉमा से)', 'Medical stores: medicines that may not be sold here (name or salt, comma separated)', { max: 1500 }),
  care_docs_required: S('order', 'string', 'जाँच केंद्र: मंज़ूरी से पहले ज़रूरी काग़ज़', 'Test centres: papers needed before approval', { max: 120, helpEn: 'CLINIC_REG, REGISTRATION (doctor in charge), SHOP_PHOTO, PAN, AADHAAR, GST — comma separated. PCPNDT is always asked for ultrasound and AERB for X-ray and CT.' }),
  care_commission_pct: S('order', 'decimal', 'जाँच केंद्र: नए केंद्र का कमीशन %', 'Test centres: commission % of a new centre', { min: 0, max: 50, helpEn: 'Applies to centres approved from now on; change one centre in Sellers.' }),
  care_accept_minutes: S('order', 'int', 'जाँच केंद्र: इतने मिनट में जवाब न मिले तो एडमिन को बताएँ', 'Test centres: tell the admin when a paid booking has no answer for (minutes)', { min: 3, max: 240 }),
  care_lead_minutes: S('order', 'int', 'जाँच केंद्र: कम से कम इतने मिनट बाद का समय', 'Test centres: earliest time to book (minutes from now)', { min: 0, max: 1440 }),
  care_days_ahead: S('order', 'int', 'जाँच केंद्र: कितने दिन आगे तक बुकिंग', 'Test centres: bookings this many days ahead', { min: 1, max: 30 }),
  care_max_trip_fee: S('order', 'int', 'जाँच केंद्र: घर आने या गाड़ी का सबसे ज़्यादा चार्ज (₹)', 'Test centres: highest charge for coming home or the vehicle (₹)', { min: 0, max: 5000 }),
  care_blocked_words: S('order', 'string', 'जाँच केंद्र: जाँच के नाम में ये शब्द नहीं (कॉमा से)', 'Test centres: words not allowed in the name of a test (comma separated)', { max: 1500 }),
  hospital_docs_required: S('order', 'string', 'अस्पताल: मंज़ूरी से पहले ज़रूरी काग़ज़', 'Hospitals: papers needed before approval', { max: 160, helpEn: 'CLINIC_REG, REGISTRATION (doctor in charge), FIRE_NOC, BMW (bio-medical waste), SHOP_PHOTO, PAN, AADHAAR — comma separated. PCPNDT is always asked for ultrasound, AERB for X-ray and CT, AMBULANCE before an ambulance is offered.' }),
  hospital_commission_pct: S('order', 'decimal', 'अस्पताल: नए अस्पताल का कमीशन %', 'Hospitals: commission % of a new hospital', { min: 0, max: 50, helpEn: 'Applies to hospitals approved from now on; change one in Sellers.' }),
  care_ambulance_minutes: S('order', 'int', 'अस्पताल: "अभी" वाली गाड़ी इतने मिनट में न निकले तो एडमिन को बताएँ', 'Hospitals: vehicle asked for now has not left, tell the admin after (minutes)', { min: 2, max: 60 }),
  care_max_ambulance_fee: S('order', 'int', 'अस्पताल: एम्बुलेंस का सबसे ज़्यादा चार्ज (₹)', 'Hospitals: highest ambulance charge (₹)', { min: 0, max: 20000 }),
  doctor_docs_required: S('order', 'string', 'डॉक्टर: मंज़ूरी से पहले ज़रूरी काग़ज़', 'Doctors: papers needed before approval', { max: 80, helpEn: 'REGISTRATION, DEGREE, PAN, AADHAAR — comma between them. Each is a photo with its number (Aadhaar: masked card, last 4 digits).' }),
  doctor_slot_minutes: S('order', 'int', 'डॉक्टर परामर्श का एक स्लॉट (मिनट)', 'Doctor consultation slot length (min)', { min: 5, max: 60 }),
  consult_pay_minutes: S('order', 'int', 'परामर्श का भुगतान इतने मिनट में (फिर स्लॉट खुल जाता है)', 'Time to pay for a consultation (min) — then the slot is freed', { min: 5, max: 60 }),
  consult_cancel_hours: S('order', 'int', 'मरीज़ इतने घंटे पहले तक परामर्श रद्द कर सके', 'Patient may cancel up to (hours before)', { min: 0, max: 48 }),
  consult_overdue_hours: S('order', 'int', 'स्लॉट के इतने घंटे बाद भी परामर्श पूरा न हो तो एडमिन को अलर्ट', 'Admin alert when a consultation is not finished this long after its slot (h)', { min: 1, max: 48 }),
  consult_join_before_min: S('order', 'int', 'परामर्श से इतने मिनट पहले वीडियो कॉल खुले', 'Video call opens (min before the consultation)', { min: 0, max: 60 }),
  consult_join_after_min: S('order', 'int', 'स्लॉट ख़त्म होने के इतने मिनट बाद तक वीडियो कॉल', 'Video call stays open (min after the slot)', { min: 0, max: 180 }),
  rx_edit_hours: S('order', 'int', 'डॉक्टर इतने घंटे तक पर्ची बदल सके', 'Doctor may change a prescription for (hours)', { min: 1, max: 72 }),
  payout_remind_hours: S('order', 'int', 'साथी का पैसा इतने घंटे बाकी रहे तो याद दिलाएँ', 'Remind admin when a partner payout waits (hours)', { min: 1, max: 240 }),
  payout_alert_hours: S('order', 'int', 'इतने घंटे बाकी रहे तो लाल अलर्ट', 'Red alert when a partner payout waits (hours)', { min: 1, max: 240 }),
  complaint_window_min: S('order', 'int', 'डिलीवरी के बाद शिकायत का समय (मिनट)', 'Complaint window after delivery (min)', { min: 0, max: 1440 }),
  complaint_max_per_month: S('order', 'int', '30 दिन में इतनी शिकायतों के बाद जाँच', 'Complaints in 30 days before a review flag', { min: 1, max: 50 }),
  complaint_policy_hi: S('order', 'string', 'वापसी/शिकायत नीति (हिंदी)', 'Returns policy (Hindi)', { max: 600 }),
  complaint_policy_en: S('order', 'string', 'वापसी/शिकायत नीति (English)', 'Returns policy (English)', { max: 600 }),
  minutes_per_km: S('order', 'int', 'प्रति किमी मिनट', 'Minutes per km', { min: 1, max: 60 }),
  store_open_time: S('order', 'string', 'दुकान खुलने का समय', 'Shop opens at', { pattern: HHMM }),
  store_close_time: S('order', 'string', 'दुकान बंद होने का समय', 'Shop closes at', { pattern: HHMM }),
  accept_orders_when_closed: S('order', 'bool', 'दुकान बंद होने पर भी ऑर्डर लें', 'Take orders while the shop is closed'),
  order_auto_cancel_min: S('order', 'int', 'पक्का न हो तो अपने-आप रद्द (मिनट)', 'Auto-cancel if not confirmed (min)', { min: 0, max: 1440, confirm: true }),
  order_adjust_enabled: S('order', 'bool', 'तौल/स्टॉक बदलाव की अनुमति', 'Allow weight/stock adjustment'),
  adjust_cancel_window_min: S('order', 'int', 'बदलाव के बाद रद्द करने का समय (मिनट)', 'Cancel window after adjustment (min)', { min: 0, max: 240 }),
  cod_unverified_limit: S('order', 'decimal', 'बिना पुष्टि वाले ग्राहक की COD सीमा (₹)', 'COD limit for unverified customers (₹)', { min: 0, max: 100000 }),
  trust_orders_needed: S('order', 'int', 'भरोसेमंद होने के लिए डिलीवर ऑर्डर', 'Delivered orders to become trusted', { min: 0, max: 100 }),
  low_stock_digest: S('order', 'bool', 'कम स्टॉक की रोज़ की सूची', 'Daily low-stock digest'),
  referral_reward: S('order', 'decimal', 'रेफ़रल इनाम (₹)', 'Referral reward (₹)', { min: 0, max: 1000 }),
  referral_min_order: S('order', 'decimal', 'रेफ़रल के लिए कम से कम ऑर्डर (₹)', 'Referral minimum order (₹)', { min: 0, max: 10000 }),
  referral_daily_cap: S('order', 'int', 'रेफ़रल रोज़ की सीमा', 'Referral daily cap', { min: 0, max: 1000 }),
  review_request_delay_min: S('order', 'int', 'डिलीवरी के बाद रिव्यू माँगने में देर (मिनट)', 'Review request delay (min)', { min: 0, max: 10080 }),
  rider_per_delivery: S('order', 'decimal', 'राइडर कमाई प्रति डिलीवरी (₹)', 'Rider earning per delivery (₹)', { min: 0, max: 1000 }),
  rx_pending_timeout_hours: S('order', 'int', 'पर्ची जाँच का इंतज़ार (घंटे)', 'Prescription review wait (h)', { min: 1, max: 168 }),

  // ── payments ──
  cod_enabled: S('payment', 'bool', 'कैश ऑन डिलीवरी (COD)', 'Cash on delivery (COD)', { confirm: true }),
  upi_enabled: S('payment', 'bool', 'UPI (पुराना सीधा तरीका)', 'UPI (old direct method)', { confirm: true }),
  upi_vpa: S('payment', 'string', 'UPI ID', 'UPI ID', { max: 100, confirm: true, helpHi: 'ग्राहक को दिखती है — ऐसी ID रखें जिसमें मोबाइल नंबर न हो (जैसे नाम@बैंक)', helpEn: 'Customers see it — use an ID without a mobile number in it (e.g. name@bank)' }),
  upi_payee_name: S('payment', 'string', 'UPI में दिखने वाला नाम', 'UPI payee name', { max: 100 }),
  upi_auto_accept_limit: S('payment', 'decimal', 'इससे ऊपर एडमिन जाँच ज़रूरी (₹)', 'Above this, admin must verify (₹)', { min: 0, max: 100000 }),
  gateway_enabled: S('payment', 'bool', 'ऑनलाइन भुगतान (गेटवे)', 'Online payment (gateway)', { confirm: true }),
  gateway_driver: S('payment', 'string', 'गेटवे', 'Gateway', { options: ['', 'cashfree'] }),
  payment_gateway_driver: S('payment', 'string', 'गेटवे (पुराना नाम)', 'Gateway (old key)', { options: ['', 'cashfree', 'razorpay'] }),
  cashfree_mode: S('payment', 'string', 'Cashfree मोड', 'Cashfree mode', { options: ['TEST', 'PROD'], confirm: true }),
  cashfree_app_id: S('payment', 'string', 'Cashfree App ID', 'Cashfree App ID', { max: 200 }),
  cashfree_secret_key: S('payment', 'string', 'Cashfree Secret Key', 'Cashfree Secret Key', { secret: true, confirm: true }),
  cashfree_webhook_secret: S('payment', 'string', 'Cashfree Webhook Secret (वैकल्पिक)', 'Cashfree webhook secret (optional)', { secret: true, confirm: true, helpHi: 'खाली छोड़ें — Cashfree webhook को Secret Key से ही साइन करता है', helpEn: 'Leave empty — Cashfree signs webhooks with the Secret Key' }),
  wallet_withdraw_enabled: S('payment', 'bool', 'वॉलेट का पैसा बैंक में मंगाना', 'Wallet money to the bank on request', { helpHi: 'इनाम और कैशबैक के पैसे बैंक में नहीं जाते', helpEn: 'Rewards and cashback cannot be cashed' }),
  wallet_withdraw_min: S('payment', 'decimal', 'बैंक में कम से कम (₹)', 'Smallest request (₹)'),
  pay_opt_upi: S('payment', 'bool', 'ऑनलाइन: UPI (ऐप + QR)', 'Online: UPI (apps + QR)', { helpHi: 'Cashfree पेज पर UPI ऐप और QR दोनों इसी से', helpEn: 'UPI apps and QR on the Cashfree page' }),
  pay_opt_card: S('payment', 'bool', 'ऑनलाइन: डेबिट / क्रेडिट कार्ड', 'Online: debit / credit card'),
  pay_opt_netbanking: S('payment', 'bool', 'ऑनलाइन: नेटबैंकिंग', 'Online: netbanking'),
  pay_opt_wallet: S('payment', 'bool', 'ऑनलाइन: वॉलेट (Paytm, PhonePe आदि)', 'Online: wallets'),
  // only the version this code is tested with: a date Cashfree does not know stops every online payment
  cashfree_api_version: S('payment', 'string', 'Cashfree API version', 'Cashfree API version', { options: ['2025-01-01'], globalOnly: true, helpHi: 'बिना ज़रूरत न बदलें (अभी 2025-01-01)', helpEn: 'Do not change without need (2025-01-01)' }),
  upi_direct_keep_after_live: S('payment', 'bool', 'Cashfree चालू होने के बाद भी पुराना UPI (UTR) रखें', 'Keep old UPI (UTR) after Cashfree is live', { confirm: true, helpHi: 'मालिक का फ़ैसला: Cashfree (PROD) चालू होते ही पुराना UPI बंद। पुराने UPI ऑर्डर की जाँच स्क्रीन रहेगी', helpEn: "Owner's decision: old UPI closes once Cashfree (PROD) is live. Old UPI orders keep their check screen" }),
  cashfree_return_url: S('payment', 'string', 'भुगतान के बाद वापसी लिंक', 'Return link after payment', { pattern: URL_HTTPS }),
  prepaid_required_before_pickup: S('payment', 'bool', 'ऑनलाइन ऑर्डर: पिकअप से पहले भुगतान पक्का', 'Online orders: paid before pickup'),
  cod_alert_amount: S('payment', 'decimal', 'राइडर के पास इतना नकद हो तो अलर्ट (₹)', 'Alert when a rider holds this much cash (₹)', { min: 0, max: 1000000 }),
  cod_alert_days: S('payment', 'int', 'इतने दिन पुराना नकद हो तो अलर्ट', 'Alert when cash is this many days old', { min: 1, max: 60 }),

  // ── plans (P5d) ──
  support_welcome_hi: S('communication', 'string', 'चैट: पहली लाइन (हिंदी)', 'Chat: first line (Hindi)', { max: 200 }),
  support_welcome_en: S('communication', 'string', 'चैट: पहली लाइन (English)', 'Chat: first line (English)', { max: 200 }),
  support_hours_label: S('communication', 'string', 'चैट: जवाब का समय', 'Chat: answering hours', { max: 80 }),
  support_retention_days: S('communication', 'int', 'चैट: इतने दिन पुराने संदेश हटें', 'Chat: delete messages older than (days)', { min: 30, max: 3650 }),
  chat_offline_send_enabled: S('communication', 'bool', 'चैट: सामने वाला ऑफ़लाइन हो तब भी भेजें', 'Chat: allow sending while the other side is offline', { helpHi: 'बंद = सिर्फ़ ऑनलाइन होने पर चैट/कॉल (मालिक 19 Dec)', helpEn: 'Off = chat/call only while online (owner, 19 Dec)' }),
  list_photo_minutes: S('communication', 'int', 'पर्ची की फ़ोटो का जवाब इतने मिनट में (फिर अलर्ट)', 'Answer a list photo within (minutes) — then an alert', { min: 5, max: 1440 }),
  list_photo_days: S('communication', 'int', 'पर्ची की फ़ोटो इतने दिन बाद हटें', 'Delete list photos after (days)', { min: 1, max: 365 }),
  how_videos_enabled: S('content', 'bool', '"ऑर्डर कैसे करें" के नीचे वीडियो दिखाएं', 'Show videos under "How to order"', { helpHi: 'वेबसाइट और ऐप दोनों के होम पर। जिस वीडियो का लिंक भरा है वही दिखेगा', helpEn: 'On the home page of the website and the app. Only the videos with a link are shown' }),
  how_video_1_url: S('content', 'string', 'वीडियो 1: YouTube लिंक', 'Video 1: YouTube link', { max: 200, pattern: YOUTUBE_LINK_PATTERN, helpHi: 'YouTube → Share → Copy link, यहाँ चिपकाएँ। खाली = यह वीडियो नहीं दिखेगा', helpEn: 'YouTube → Share → Copy link, paste here. Empty = not shown' }),
  how_video_1_title_hi: S('content', 'string', 'वीडियो 1: नाम (हिंदी)', 'Video 1: title (Hindi)', { max: 80 }),
  how_video_1_title_en: S('content', 'string', 'वीडियो 1: नाम (English)', 'Video 1: title (English)', { max: 80 }),
  how_video_2_url: S('content', 'string', 'वीडियो 2: YouTube लिंक', 'Video 2: YouTube link', { max: 200, pattern: YOUTUBE_LINK_PATTERN, helpHi: 'YouTube → Share → Copy link, यहाँ चिपकाएँ। खाली = यह वीडियो नहीं दिखेगा', helpEn: 'YouTube → Share → Copy link, paste here. Empty = not shown' }),
  how_video_2_title_hi: S('content', 'string', 'वीडियो 2: नाम (हिंदी)', 'Video 2: title (Hindi)', { max: 80 }),
  how_video_2_title_en: S('content', 'string', 'वीडियो 2: नाम (English)', 'Video 2: title (English)', { max: 80 }),
  how_video_3_url: S('content', 'string', 'वीडियो 3: YouTube लिंक', 'Video 3: YouTube link', { max: 200, pattern: YOUTUBE_LINK_PATTERN, helpHi: 'YouTube → Share → Copy link, यहाँ चिपकाएँ। खाली = यह वीडियो नहीं दिखेगा', helpEn: 'YouTube → Share → Copy link, paste here. Empty = not shown' }),
  how_video_3_title_hi: S('content', 'string', 'वीडियो 3: नाम (हिंदी)', 'Video 3: title (Hindi)', { max: 80 }),
  how_video_3_title_en: S('content', 'string', 'वीडियो 3: नाम (English)', 'Video 3: title (English)', { max: 80 }),
  board_khad_days: S('content', 'int', 'खाद-गोदाम: पोस्ट इतने दिन बाद अपने-आप हटे', 'Fertiliser news: a post goes after (days)', { min: 1, max: 90 }),
  board_land_days: S('content', 'int', 'खेत-ज़मीन: पोस्ट इतने दिन बाद हटे (0 = कभी नहीं)', 'Land: a post goes after (days, 0 = never)', { min: 0, max: 730 }),
  board_result_days: S('content', 'int', 'नौकरी: परिणाम के इतने दिन बाद पोस्ट हटे', 'Jobs: a post goes this many days after the result', { min: 1, max: 180 }),
  board_posts_per_day: S('content', 'int', 'खाद और ज़मीन: एक आदमी दिन में कितनी पोस्ट', 'Fertiliser and land: posts per person per day', { min: 1, max: 50 }),
  board_report_limit: S('content', 'int', 'कितने लोग "ग़लत है" दबाएँ तो पोस्ट छिपकर एडमिन के पास आए', 'Reports ("this is wrong") that hide a post and bring it to the admin', { min: 1, max: 50 }),
  board_land_accuracy_m: S('content', 'int', 'ज़मीन: GPS कितने मीटर तक सही होना चाहिए', 'Land: GPS must be right to within (metres)', { min: 10, max: 500 }),
  board_link_hosts: S('content', 'string', 'योजना/नौकरी: किन वेबसाइटों के लिंक चलेंगे (नाम का आख़िरी हिस्सा, कॉमा से)', 'Schemes / jobs: website endings allowed in links (comma separated)', { max: 500, pattern: '^[a-z0-9.,\\- ]+$' }),
  board_csc_docs_required: S('content', 'string', 'CSC केंद्र: मंज़ूरी से पहले ज़रूरी काग़ज़ (NONE = कोई नहीं)', 'CSC centre: papers needed before approval (NONE = none)', { max: 60, helpEn: 'From CSC_ID, BAR_ID, AADHAAR, with a comma between them. NONE = no paper asked.', helpHi: 'CSC_ID, BAR_ID, AADHAAR में से, बीच में कॉमा। NONE = कोई काग़ज़ नहीं।' }),
  board_other_docs_required: S('content', 'string', 'दूसरे व्यक्ति: मंज़ूरी से पहले ज़रूरी काग़ज़', 'Other posters: papers needed before approval', { max: 60, helpEn: 'From CSC_ID, BAR_ID, AADHAAR, with a comma between them. NONE = no paper asked.', helpHi: 'CSC_ID, BAR_ID, AADHAAR में से, बीच में कॉमा। NONE = कोई काग़ज़ नहीं।' }),
  board_lawyer_docs_required: S('content', 'string', 'वकील: मंज़ूरी से पहले ज़रूरी काग़ज़', 'Lawyer: papers needed before approval', { max: 60, helpEn: 'From CSC_ID, BAR_ID, AADHAAR, with a comma between them. NONE = no paper asked.', helpHi: 'CSC_ID, BAR_ID, AADHAAR में से, बीच में कॉमा। NONE = कोई काग़ज़ नहीं।' }),
  chat_nudge_minutes: S('communication', 'int', 'चैट: जवाब न आए तो सामने वाले को दोबारा याद दिलाएँ (मिनट)', 'Chat: no answer, remind the other side after (minutes)', { min: 1, max: 60 }),
  chat_escalate_minutes: S('communication', 'int', 'चैट: जवाब न आए तो कस्टमर केयर को भेजें (मिनट)', 'Chat: no answer, bring it to customer care after (minutes)', { min: 2, max: 240, helpEn: 'Customer care then sees the whole conversation and can answer in it.' }),
  presence_timeout_sec: S('communication', 'int', 'ऑनलाइन: आख़िरी संकेत के बाद कितने सेकंड', 'Online: seconds since the last sign of life', { min: 30, max: 600 }),
  call_max_seconds: S('communication', 'int', 'कॉल: अधिकतम लंबाई (सेकंड)', 'Voice call: maximum length (seconds)', { min: 30, max: 1800 }),
  doctor_call_max_seconds: S('communication', 'int', 'डॉक्टर वीडियो कॉल: अधिकतम लंबाई (सेकंड)', 'Doctor video call: maximum length (seconds)', { min: 60, max: 1800 }),
  call_ring_seconds: S('communication', 'int', 'कॉल: कितनी देर घंटी', 'Voice call: ring time (seconds)', { min: 10, max: 90 }),
  plan_gap_options: S('order', 'string', 'प्लान: कितने दिन में एक डिलीवरी — ग्राहक के विकल्प', 'Plan: delivery every N days — customer choices', { pattern: '^[1-7](,[1-7]){0,6}$', helpHi: 'जैसे 1,2,3 = रोज़ / एक दिन छोड़कर / दो दिन छोड़कर', helpEn: 'e.g. 1,2,3 = daily / every 2nd day / every 3rd day' }),
  plan_morning_label: S('order', 'string', 'प्लान: सुबह का समय (ग्राहक को दिखे)', 'Plan: morning slot label', { max: 60 }),
  plan_evening_label: S('order', 'string', 'प्लान: शाम का समय (ग्राहक को दिखे)', 'Plan: evening slot label', { max: 60 }),
  plan_morning_create_at: S('order', 'string', 'प्लान: सुबह के ऑर्डर कब बनें (IST)', 'Plan: morning orders made at (IST)', { pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
  plan_evening_create_at: S('order', 'string', 'प्लान: शाम के ऑर्डर कब बनें (IST)', 'Plan: evening orders made at (IST)', { pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
  plan_morning_by: S('order', 'string', 'प्लान: सुबह डिलीवरी इतने बजे तक', 'Plan: morning delivery by', { pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
  plan_evening_by: S('order', 'string', 'प्लान: शाम डिलीवरी इतने बजे तक', 'Plan: evening delivery by', { pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),

  // ── service area ──
  boundary_mode: S('geo', 'string', 'क्षेत्र का नियम', 'Boundary rule', { options: ['VILLAGE_ONLY', 'ZONE_ONLY', 'VILLAGE_PLUS_ZONE'], confirm: true }),
  service_radius_km: S('geo', 'decimal', 'डिलीवरी का दायरा (किमी)', 'Delivery radius (km)', { min: 1, max: 50, confirm: true }),
  center_lat: S('geo', 'decimal', 'दुकान अक्षांश', 'Shop latitude', { min: 6, max: 37.5, helpHi: 'Admin → Locations से नक्शे पर बदलें', helpEn: 'Change on the map in Admin → Locations', system: true }),
  center_lng: S('geo', 'decimal', 'दुकान देशांतर', 'Shop longitude', { min: 68, max: 97.5, helpHi: 'Admin → Locations से नक्शे पर बदलें', helpEn: 'Change on the map in Admin → Locations', system: true }),
  require_location: S('geo', 'bool', 'पते के लिए जगह ज़रूरी', 'Location required for an address'),
  gps_accuracy_threshold_m: S('geo', 'int', 'GPS इससे कमज़ोर हो तो न लें (मीटर)', 'Ignore GPS worse than (m)', { min: 20, max: 5000 }),
  allow_unlisted_inside_zone: S('geo', 'bool', 'क्षेत्र के अंदर पर सूची से बाहर का गाँव — ऑर्डर लें', 'Allow unlisted village inside the zone'),
  area_lead_capture: S('geo', 'bool', 'बाहर वालों का नंबर लें (विस्तार सूची)', 'Collect numbers from outside the area'),
  block_outside_hard: S('geo', 'bool', 'बाहर वालों को चेकआउट पर रोकें', 'Hard block outside at checkout', { confirm: true }),
  default_district: S('geo', 'string', 'पते का डिफ़ॉल्ट ज़िला', 'Default district', { max: 80 }),
  default_pincode: S('geo', 'string', 'पते का डिफ़ॉल्ट पिनकोड', 'Default pincode', { pattern: '^(|\\d{6})$' }),

  // ── location & delivery ──
  gps_max_age_sec: S('delivery', 'int', 'GPS रीडिंग कितनी पुरानी तक मानें (सेकंड)', 'Max GPS reading age (s)', { min: 10, max: 600 }),
  gps_readings: S('delivery', 'int', 'पिन के लिए GPS रीडिंग', 'GPS readings for a pin', { min: 1, max: 10 }),
  store_pin_source: S('delivery', 'string', 'दुकान पिन कैसे पक्का हुआ', 'How the shop pin was confirmed', { system: true }),
  store_pin_confirmed_at: S('delivery', 'string', 'दुकान पिन की पुष्टि कब', 'Shop pin confirmed at', { system: true }),
  store_pin_confirmed_by: S('delivery', 'string', 'दुकान पिन की पुष्टि किसने', 'Shop pin confirmed by', { system: true }),

  // ── tracking ──
  tracking_ping_seconds: S('tracking', 'int', 'राइडर लोकेशन हर (सेकंड)', 'Rider ping every (s)', { min: 5, max: 120 }),
  tracking_stale_seconds: S('tracking', 'int', 'इससे पुरानी लोकेशन = पुरानी (सेकंड)', 'Older location = stale (s)', { min: 10, max: 600 }),
  tracking_offline_seconds: S('tracking', 'int', 'इतनी देर कोई लोकेशन नहीं = संपर्क टूटा (सेकंड)', 'No ping for = offline (s)', { min: 30, max: 1800 }),
  tracking_persist_meters: S('tracking', 'int', 'इतना हिले तभी सहेजें (मीटर)', 'Save only after moving (m)', { min: 5, max: 500 }),
  tracking_auto_end_min: S('tracking', 'int', 'इतनी देर बाद ट्रैकिंग बंद (मिनट)', 'Auto-end tracking after (min)', { min: 10, max: 600 }),

  // ── services ──
  service_open_time: S('service', 'string', 'सेवा दिन की शुरुआत', 'Service day starts', { pattern: HHMM }),
  service_close_time: S('service', 'string', 'सेवा दिन का अंत', 'Service day ends', { pattern: HHMM }),
  service_slot_minutes: S('service', 'int', 'एक स्लॉट (मिनट)', 'Slot length (min)', { min: 15, max: 480 }),
  max_reschedules: S('service', 'int', 'ज़्यादा से ज़्यादा बार समय बदलना', 'Max reschedules', { min: 0, max: 10 }),
  reschedule_cutoff_hours: S('service', 'int', 'स्लॉट से कितने घंटे पहले तक बदलाव', 'Reschedule up to (h before)', { min: 0, max: 72 }),

  // ── catalog / content ──
  show_upcoming_categories: S('catalog', 'bool', 'आने वाली श्रेणियाँ "जल्द" के साथ दिखाएं', 'Show upcoming categories as “soon”'),
  best_seller_w_stock: S('catalog', 'decimal', 'बेस्ट सेलर — स्टॉक का वज़न', 'Best seller weight — stock', { min: 0, max: 1, helpHi: '0 से 1. जितना बड़ा, उतना ज़्यादा असर', helpEn: '0 to 1. Bigger = counts more' }),
  best_seller_w_speed: S('catalog', 'decimal', 'बेस्ट सेलर — पैकिंग की तेज़ी का वज़न', 'Best seller weight — packing speed', { min: 0, max: 1, helpHi: '0 से 1. जितना बड़ा, उतना ज़्यादा असर', helpEn: '0 to 1. Bigger = counts more' }),
  best_seller_w_price: S('catalog', 'decimal', 'बेस्ट सेलर — कम दाम का वज़न', 'Best seller weight — low price', { min: 0, max: 1, helpHi: '0 से 1. जितना बड़ा, उतना ज़्यादा असर', helpEn: '0 to 1. Bigger = counts more' }),
  best_seller_w_rating: S('catalog', 'decimal', 'बेस्ट सेलर — रेटिंग का वज़न', 'Best seller weight — rating', { min: 0, max: 1, helpHi: '0 से 1. जितना बड़ा, उतना ज़्यादा असर', helpEn: '0 to 1. Bigger = counts more' }),
  shop_strip_enabled: S('catalog', 'bool', 'दुकान पट्टी दिखाएं (footer के ऊपर)', 'Show the shop strip (above the footer)', { helpHi: 'अपने-आप चलती पट्टी, दबाने पर दुकान का पेज', helpEn: 'Auto-scrolling strip; tap opens the shop page' }),
  testimonials_enabled: S('brand', 'bool', 'ग्राहकों की बातें दिखाएं', 'Show customer testimonials', { helpHi: 'Admin → Testimonials में जोड़ें/बंद करें', helpEn: 'Add or switch off in Admin → Testimonials' }),
  product_images_max: S('catalog', 'int', 'एक सामान की कितनी फ़ोटो (1–6)', 'Photos allowed per product (1–6)', { min: 1, max: 6, globalOnly: true, helpHi: 'मालिक का नियम: 1 फ़ोटो। हर फ़ोटो 600×600, 15–20 KB बनती है', helpEn: "Owner's rule: 1 photo. Each is made 600×600, 15–20 KB" }),
  seller_photo_required: S('catalog', 'bool', 'दुकान के नए सामान में फ़ोटो ज़रूरी', "A shop's new item needs a photo", { helpHi: 'चालू हो तो बिना फ़ोटो वाला नया सामान मंज़ूर नहीं होता', helpEn: 'On: a new item without a photo cannot be approved' }),
  service_video_enabled: S('catalog', 'bool', 'सेवाओं और दवाओं पर वीडियो', 'Videos on services and medicines', { helpHi: 'YouTube लिंक, जाँच के बाद ही दिखता है', helpEn: 'YouTube link, shown only after review' }),
  seller_video_enabled: S('catalog', 'bool', 'दुकान का वीडियो दिखाएं', "Show a shop's video", { helpHi: 'YouTube, सिर्फ़ दबाने पर लोड (youtube-nocookie)', helpEn: 'YouTube, loads only when tapped (youtube-nocookie)' }),
  seller_commission_pct: S('catalog', 'decimal', 'नए विक्रेता का कमीशन (%)', 'Commission for a new seller (%)', { min: 0, max: 50, helpHi: 'हर विक्रेता का अपना % उसके पेज पर बदल सकते हैं', helpEn: 'Each seller can have their own % on their page' }),
  worker_commission_pct: S('catalog', 'decimal', 'मज़दूर/कारीगर बुकिंग पर कमीशन (%)', 'Commission on worker bookings (%)', { min: 0, max: 50, helpHi: 'ख़ाली या 0 = कोई कमीशन नहीं', helpEn: 'Empty or 0 = no commission' }),
  doctor_commission_pct: S('catalog', 'decimal', 'डॉक्टर परामर्श पर कमीशन (%)', 'Commission on doctor consultations (%)', { min: 0, max: 50, helpHi: 'ख़ाली या 0 = कोई कमीशन नहीं', helpEn: 'Empty or 0 = no commission' }),
  // ── rides (v2 P10, C161) ──
  list_voice_enabled: S('catalog', 'bool', 'लिस्ट स्क्रीन पर माइक दिखाएं', 'Show the microphone on the list screen'),
  shelf_items: S('catalog', 'int', '"आपके लिए" में कितने सामान', 'Items in the "For you" row', { min: 3, max: 12 }),
  shelf_history_days: S('catalog', 'int', '"आपके लिए": कितने दिन के ऑर्डर देखें', '"For you": days of past orders to look at', { min: 14, max: 365 }),
  ride_bike_enabled: S('rides', 'bool', 'बाइक सवारी चालू', 'Bike rides on', { globalOnly: true, helpHi: 'किराया > 0 और फ़ीचर "सवारी" चालू हो तभी ग्राहक को दिखेगा', helpEn: 'Customers see it only with a fare above 0 and the "Rides" feature on' }),
  ride_auto_enabled: S('rides', 'bool', 'ऑटो सवारी चालू', 'Auto rides on', { globalOnly: true }),
  ride_scooty_enabled: S('rides', 'bool', 'स्कूटी सवारी चालू', 'Scooty rides on', { globalOnly: true }),
  ride_erickshaw_enabled: S('rides', 'bool', 'बैटरी रिक्शा चालू', 'Battery rickshaw rides on', { globalOnly: true }),
  ride_taxi_enabled: S('rides', 'bool', 'कार सवारी चालू', 'Car rides on', { globalOnly: true }),
  ride_bolero_enabled: S('rides', 'bool', 'बोलेरो सवारी चालू', 'Bolero rides on', { globalOnly: true }),
  ride_rate_bike_per_km: S('rides', 'decimal', 'बाइक किराया प्रति km (₹)', 'Bike fare per km (₹)', { min: 0, max: 200 }),
  ride_rate_auto_per_km: S('rides', 'decimal', 'ऑटो किराया प्रति km (₹)', 'Auto fare per km (₹)', { min: 0, max: 200 }),
  ride_rate_scooty_per_km: S('rides', 'decimal', 'स्कूटी किराया प्रति km (₹)', 'Scooty fare per km (₹)', { min: 0, max: 200 }),
  ride_rate_erickshaw_per_km: S('rides', 'decimal', 'बैटरी रिक्शा किराया प्रति km (₹)', 'Battery rickshaw fare per km (₹)', { min: 0, max: 200 }),
  ride_rate_taxi_per_km: S('rides', 'decimal', 'कार किराया प्रति km (₹)', 'Car fare per km (₹)', { min: 0, max: 200 }),
  ride_rate_bolero_per_km: S('rides', 'decimal', 'बोलेरो किराया प्रति km (₹)', 'Bolero fare per km (₹)', { min: 0, max: 200 }),
  ride_docs_bike: S('rides', 'string', 'बाइक के ज़रूरी काग़ज़', 'Papers a bike needs', { pattern: '^[A-Z]+(,[A-Z]+)*$', max: 80, helpHi: 'कॉमा से: RC, INSURANCE, LICENCE, PAN, AADHAAR, PERMIT, FITNESS, PUC', helpEn: 'Comma-separated: RC, INSURANCE, LICENCE, PAN, AADHAAR, PERMIT, FITNESS, PUC' }),
  ride_docs_auto: S('rides', 'string', 'ऑटो के ज़रूरी काग़ज़', 'Papers an auto needs', { pattern: '^[A-Z]+(,[A-Z]+)*$', max: 80 }),
  ride_docs_taxi: S('rides', 'string', 'कार के ज़रूरी काग़ज़', 'Papers a car needs', { pattern: '^[A-Z]+(,[A-Z]+)*$', max: 80 }),
  ride_docs_scooty: S('rides', 'string', 'स्कूटी के ज़रूरी काग़ज़', 'Papers a scooty needs', { pattern: '^[A-Z]+(,[A-Z]+)*$', max: 80 }),
  ride_docs_erickshaw: S('rides', 'string', 'बैटरी रिक्शा के ज़रूरी काग़ज़', 'Papers a battery rickshaw needs', { pattern: '^[A-Z]+(,[A-Z]+)*$', max: 80 }),
  ride_docs_bolero: S('rides', 'string', 'बोलेरो के ज़रूरी काग़ज़', 'Papers a Bolero needs', { pattern: '^[A-Z]+(,[A-Z]+)*$', max: 80 }),
  ride_min_fare: S('rides', 'decimal', 'कम से कम किराया (₹)', 'Lowest fare (₹)', { min: 0, max: 1000 }),
  ride_detour_factor: S('rides', 'decimal', 'सीधी दूरी × (जब सड़क का रास्ता न मिले)', 'Straight line × (when no road route)', { min: 1, max: 3, helpHi: 'रूटिंग सर्वर न हो तो सीधी दूरी को इससे गुणा करके किराया बनता है', helpEn: 'Without the routing service the straight distance is multiplied by this' }),
  ride_max_km: S('rides', 'int', 'सबसे लंबी सवारी (km)', 'Longest ride (km)', { min: 1, max: 300 }),
  ride_pickup_village_km: S('rides', 'decimal', 'पिकअप पिन चुने गाँव से कितनी दूर तक चलेगा (km)', 'Pickup pin may be this far from the chosen village (km)', { min: 0, max: 30 }),
  ride_ring_delivery_times: S('rides', 'int', 'पहले अपने डिलीवरी बॉय को कितनी बार घंटी', 'First ring our own delivery boys this many times', { min: 0, max: 5 }),
  ride_ring_delivery_gap: S('rides', 'int', 'इन घंटियों के बीच कितने मिनट', 'Minutes between those rings', { min: 1, max: 15 }),
  ride_ring_only_times: S('rides', 'int', 'फिर बाहर वाले राइडर को कितनी बार घंटी', 'Then ring the outside riders this many times', { min: 0, max: 10 }),
  ride_ring_only_gap: S('rides', 'int', 'इन घंटियों के बीच कितने मिनट (फिर एडमिन के पास)', 'Minutes between those rings (then the admin)', { min: 1, max: 15 }),
  ride_cancel_fee: S('rides', 'decimal', 'राइडर के लेने के बाद रद्द करने का शुल्क (₹)', 'Cancel fee after a rider took it (₹)', { min: 0, max: 500, helpHi: 'यह राइडर को मिलता है; 0 = पूरा पैसा वापस', helpEn: 'Goes to the rider; 0 = full refund' }),
  ride_commission_pct: S('rides', 'decimal', 'सवारी पर कमीशन (%)', 'Commission on rides (%)', { min: 0, max: 50, helpHi: 'खाली या 0 = कोई कमीशन नहीं', helpEn: 'Empty or 0 = no commission' }),
  ride_pay_minutes: S('rides', 'int', 'ऑनलाइन भुगतान का इंतज़ार (मिनट)', 'Wait for online payment (min)', { min: 5, max: 60 }),
  ride_days_ahead: S('rides', 'int', 'सवारी कितने दिन आगे तक बुक हो (0 = सिर्फ़ अभी)', 'A ride may be booked this many days ahead (0 = only now)', { min: 0, max: 60 }),
  ride_lead_minutes: S('rides', 'int', 'आगे की सवारी: राइडर कितने मिनट पहले से उसी काम पर', 'Booked ride: the rider is on it this many minutes before', { min: 10, max: 180 }),
  ride_later_enabled: S('rides', 'bool', 'आगे के लिए गाड़ी बुक (चैट में दाम तय)', 'Book a vehicle for later (price agreed in chat)', { globalOnly: true }),
  deal_max_price: S('rides', 'int', 'चैट में ज़्यादा से ज़्यादा कितना दाम तय हो सकता है (₹)', 'Highest price that can be agreed in chat (₹)', { min: 100, max: 500000 }),
  deal_days_ahead: S('rides', 'int', 'कितने दिन आगे तक की बुकिंग', 'Book this many days ahead', { min: 1, max: 365 }),
  ride_doc_warn_days: S('rides', 'int', 'काग़ज़ की मियाद ख़त्म होने से कितने दिन पहले याद दिलाएँ', 'Warn this many days before a paper expires', { min: 1, max: 90 }),
  doctor_fee_max: S('catalog', 'int', 'डॉक्टर अधिकतम कितनी फ़ीस रख सकता है (₹)', 'Highest consultation fee a doctor may set (₹)', { min: 50, max: 20000 }),
  blog_enabled: S('content', 'bool', 'ब्लॉग', 'Blog'),
  reviews_enabled: S('content', 'bool', 'रिव्यू', 'Reviews'),
  strip_enabled: S('content', 'bool', 'होम की सूचना पट्टी', 'Home notice strip'),
  strip_title: S('content', 'string', 'पट्टी का शीर्षक', 'Strip title', { max: 120 }),
  strip_subtitle: S('content', 'string', 'पट्टी की दूसरी लाइन', 'Strip subtitle', { max: 160 }),
  strip_image_url: S('content', 'string', 'पट्टी की तस्वीर (लिंक)', 'Strip image (link)', { pattern: '^(|https://\\S+|/\\S+)$' }),

  // ── integrations (MASTER §5.2; status block on the same page) ──
  map_tile_url: S('integrations', 'string', 'नक्शे की टाइल का लिंक', 'Map tile URL', {
    pattern: '^https://\\S*\\{z\\}\\S*\\{x\\}\\S*\\{y\\}\\S*$',
    helpHi: '{z}/{x}/{y} वाला https लिंक। नया होस्ट हो तो वेबसाइट build में MAP_TILE_ORIGIN भी बदलें',
    helpEn: 'An https URL with {z}/{x}/{y}. A new host also needs MAP_TILE_ORIGIN in the website build',
    confirm: true,
  }),
  // C253 — Google first, our own setup when its free share is nearly used; never both at once
  map_mode: S('integrations', 'string', 'नक्शा: Google या अपना', 'Map: Google or our own', {
    options: ['AUTO', 'OSM'], globalOnly: true,
    helpHi: 'AUTO = Google, और मुफ़्त सीमा पास आते ही सब कुछ अपने-आप OpenStreetMap पर। OSM = Google बंद',
    helpEn: 'AUTO = Google, and everything moves to OpenStreetMap by itself before the free share ends. OSM = Google off',
  }),
  google_maps_web_key: S('integrations', 'string', 'Google Maps key: वेबसाइट', 'Google Maps key: website', {
    pattern: '^(|[A-Za-z0-9_.-]{30,100})$', globalOnly: true, confirm: true,
    helpHi: 'Google Cloud में सिर्फ़ Maps JavaScript API और सिर्फ़ अपनी वेबसाइट के पते पर बंद करें',
    helpEn: 'In Google Cloud lock it to Maps JavaScript API and to the address of this website',
  }),
  google_maps_android_key: S('integrations', 'string', 'Google Maps key: Android ऐप', 'Google Maps key: Android app', {
    pattern: '^(|[A-Za-z0-9_.-]{30,100})$', globalOnly: true, confirm: true,
    helpHi: 'सिर्फ़ Maps SDK for Android, और ऐप के package नाम + SHA-1 पर बंद। अगला APK बनाते समय अपने-आप लग जाती है',
    helpEn: 'Lock it to Maps SDK for Android and to the app package + SHA-1. The next APK build picks it up by itself',
  }),
  google_maps_server_key: S('integrations', 'string', 'Google Maps key: सर्वर (रास्ता)', 'Google Maps key: server (routes)', {
    secret: true, globalOnly: true, confirm: true,
    helpHi: 'सिर्फ़ Routes API, और सर्वर के IP पर बंद करें', helpEn: 'Lock it to Routes API and to the IP of the server',
  }),
  map_switch_percent: S('integrations', 'int', 'मुफ़्त सीमा के कितने % पर बदलें', 'Switch at this % of the free share', {
    min: 10, max: 90, globalOnly: true, helpHi: '90 से ऊपर नहीं, ताकि बिल न बने। सब प्रोजेक्ट में सबसे कम वाला लागू', helpEn: 'Never above 90, so there is no bill. The lowest of all projects counts',
  }),
  map_day_limit: S('integrations', 'int', 'Google: एक दिन की सीमा', 'Google: limit for one day', {
    min: 10, max: 2000, globalOnly: true, helpHi: 'Google Cloud में रोज़ का quota 2000 रखें, यहाँ उससे कम', helpEn: 'Keep the daily quota in Google Cloud at 2000 and this one below it',
  }),
  map_switch_url: S('integrations', 'string', 'नक्शा गिनती सेवा का अंदरूनी लिंक', 'Map counter internal URL', {
    pattern: '^https?://[a-z0-9.-]+(:\\d+)?$', globalOnly: true, confirm: true, helpHi: 'साझा सेवा: http://mapswitch:8010', helpEn: 'Shared service: http://mapswitch:8010',
  }),
  routing_provider: S('integrations', 'string', 'सड़क का रास्ता (जब Google न हो)', 'Road routing (when Google is off)', {
    options: ['STRAIGHT', 'VALHALLA'], globalOnly: true, confirm: true,
    helpHi: 'STRAIGHT = सीधी रेखा का अनुमान (कोई सर्वर नहीं)। VALHALLA = VPS की साझा सड़क-रास्ता सेवा (पूरा भारत) — georoute.sh install के बाद चुनें',
    helpEn: 'STRAIGHT = straight-line estimate (no server). VALHALLA = the VPS-wide road routing service (all India) — pick it after georoute.sh install',
  }),
  routing_url: S('integrations', 'string', 'रास्ता सेवा का अंदरूनी लिंक', 'Routing service internal URL', {
    pattern: '^(|https?://[^\\s/]+(:\\d+)?(/\\S*)?)$', globalOnly: true, confirm: true,
    helpHi: 'साझा सेवा: http://georoute:8002 (सिर्फ़ अंदरूनी नेटवर्क)', helpEn: 'Shared service: http://georoute:8002 (internal network only)',
  }),
  routing_timeout_ms: S('integrations', 'int', 'रास्ता सेवा: इंतज़ार (ms)', 'Routing: timeout (ms)', { min: 300, max: 10000, globalOnly: true }),
  routing_cache_sec: S('integrations', 'int', 'रास्ता याद रखें (सेकंड)', 'Routing: cache (seconds)', { min: 0, max: 86400, globalOnly: true }),
  map_tile_attribution: S('integrations', 'string', 'नक्शे पर क्रेडिट', 'Map credit', { max: 120 }),
  vapid_public_key: S('integrations', 'string', 'वेब पुश — Public key', 'Web Push — public key', { max: 200, helpHi: 'खाली = सर्वर .env वाली चाबी', helpEn: 'Empty = the key from the server .env' }),
  stun_urls: S('integrations', 'string', 'STUN सर्वर', 'STUN URLs (comma separated)', { globalOnly: true }),
  vapid_private_key: S('integrations', 'string', 'वेब पुश — Private key', 'Web Push — private key', { secret: true, confirm: true }),
  fcm_service_account: S('integrations', 'json', 'Firebase (ऐप पुश) — Service account JSON', 'Firebase (app push) — service account JSON', {
    secret: true,
    confirm: true,
    helpHi: 'खाली = सर्वर .env वाला। पूरा JSON चिपकाएं',
    helpEn: 'Empty = the one in the server .env. Paste the whole JSON',
  }),
  smtp_host: S('integrations', 'string', 'ईमेल (SMTP) सर्वर', 'Email (SMTP) host', { max: 200, globalOnly: true, pattern: '^(|[a-z0-9-]+(\\.[a-z0-9-]+)+)$', helpHi: 'इसी से लॉगिन कोड की ईमेल जाती है। Zoho का भारत वाला खाता: smtppro.zoho.in (मुफ़्त प्लान: smtp.zoho.in)', helpEn: 'Login codes go out through it. Zoho account in India: smtppro.zoho.in (free plan: smtp.zoho.in)' }),
  smtp_port: S('integrations', 'int', 'ईमेल (SMTP) पोर्ट', 'Email (SMTP) port', { min: 1, max: 65535, globalOnly: true, helpHi: '465 या 587', helpEn: '465 or 587' }),
  smtp_user: S('integrations', 'string', 'ईमेल (SMTP) यूज़र', 'Email (SMTP) user', { max: 200, globalOnly: true }),
  smtp_password: S('integrations', 'string', 'ईमेल (SMTP) पासवर्ड', 'Email (SMTP) password', { secret: true, globalOnly: true, helpHi: 'Zoho में दो-चरण वाला लॉगिन चालू हो तो App Password डालें, अपना आम पासवर्ड नहीं', helpEn: 'With two-step login on in Zoho, use an App Password, not the usual one' }),
  smtp_from: S('integrations', 'string', 'ईमेल किस पते से जाए', 'Email from address', { pattern: EMAIL, globalOnly: true }),
  turn_url: S('integrations', 'string', 'कॉल सर्वर (TURN) लिंक', 'Call relay (TURN) URL', { pattern: '^(|turns?:\\S+)$', globalOnly: true, helpHi: 'साझा कॉल सर्वर, जैसे turn:turn.shrigwal.com:3478?transport=udp,turn:turn.shrigwal.com:3478?transport=tcp', helpEn: 'Shared call relay, e.g. turn:turn.shrigwal.com:3478?transport=udp,turn:turn.shrigwal.com:3478?transport=tcp' }),
  turn_tenant: S('integrations', 'string', 'कॉल सर्वर पर इस प्रोजेक्ट का नाम', 'Call relay: tenant name of this site', { pattern: '^[a-z0-9]{1,24}$', globalOnly: true, helpHi: 'हर प्रोजेक्ट और हर माहौल का अलग — जैसे fbprod, fbstaging', helpEn: 'One per project AND environment — e.g. fbprod, fbstaging' }),
  turn_secret: S('integrations', 'string', 'कॉल सर्वर (TURN) secret', 'Call relay (TURN) secret', { secret: true, globalOnly: true, confirm: true, helpHi: 'इसी tenant का secret (callrelay.sh add-tenant से) — staging और live के अलग', helpEn: "This tenant's secret (from callrelay.sh add-tenant) — staging and live differ" }),

  // ── login ──
  otp_driver: S('auth', 'string', 'OTP भेजने का तरीका', 'OTP sending method', { envOnly: true }),
  otp_length: S('auth', 'int', 'OTP अंक', 'OTP digits', { envOnly: true }),
  otp_ttl_seconds: S('auth', 'int', 'OTP कितनी देर मान्य (सेकंड)', 'OTP valid for (s)', { envOnly: true }),
  otp_max_attempts: S('auth', 'int', 'OTP ग़लत कोशिश की सीमा', 'OTP wrong-attempt limit', { envOnly: true }),
  otp_resend_cooldown_sec: S('auth', 'int', 'दोबारा OTP भेजने का इंतज़ार (सेकंड)', 'OTP resend wait (s)', { envOnly: true }),
  mail_login_button_show: S('auth', 'bool', '"ईमेल से लॉगिन" बटन दिखाएँ', 'Show the "Login with email" button', { helpHi: 'बंद करने पर बटन वेबसाइट और ऐप दोनों से पूरी तरह हट जाता है। ईमेल से लॉगिन खुद Features में चालू होना चाहिए', helpEn: 'Off: the button is gone from the website and the app. Login with email itself must be on in Features' }),
  mail_login_button_invisible: S('auth', 'bool', '"ईमेल से लॉगिन" बटन अदृश्य रखें', 'Keep the "Login with email" button invisible', { helpHi: 'चालू करने पर बटन अपनी जगह पर रहता है और दबाने पर काम करता है, पर किसी को दिखता नहीं। "बटन दिखाएँ" बंद हो तो बटन रहता ही नहीं', helpEn: 'On: the button stays in its place and works when tapped, but nobody can see it. While "Show the button" is off there is no button at all' }),
  mail_otp_daily_max: S('auth', 'int', 'ईमेल से एक दिन में ज़्यादा से ज़्यादा कितने कोड', 'Email codes per day, at most', { min: 10, max: 5000, helpHi: 'Zoho की सीमा से कम रखें। पूरा होने पर ग्राहक को मोबाइल नंबर से लॉगिन करने को कहा जाता है', helpEn: 'Keep it below what the mail service allows. When it is reached, people are asked to use their mobile number' }),
  access_token_ttl_min: S('auth', 'int', 'लॉगिन टोकन (मिनट)', 'Access token (min)', { min: 5, max: 60, globalOnly: true, confirm: true }),
  refresh_token_ttl_days: S('auth', 'int', 'लॉगिन याद रखने के दिन', 'Stay signed in (days)', { min: 1, max: 365, globalOnly: true, confirm: true }),
  allow_admin_creation: S('auth', 'bool', 'नया ADMIN बनाने की अनुमति', 'Allow creating new ADMINs', { globalOnly: true, confirm: true }),

  // ── security / system ──
  staff_mfa_required: S('security', 'string', 'दूसरा ताला (ऐप का कोड) किसके लिए ज़रूरी', 'Second lock (app code) is compulsory for', {
    options: ['OFF', 'ADMIN', 'STAFF'], globalOnly: true, confirm: true,
    helpHi: 'OFF = जो चाहे वह चालू करे। ADMIN = हर एडमिन के लिए ज़रूरी। STAFF = एडमिन और सुपरवाइज़र दोनों के लिए। अगले लॉगिन पर लगाना पड़ेगा',
    helpEn: 'OFF = each person may turn it on. ADMIN = compulsory for admins. STAFF = for admins and supervisors. Asked for at the next login',
  }),
  activity_log_retention_days: S('security', 'int', 'गतिविधि रिकॉर्ड कितने दिन रखें', 'Keep activity records (days)', { min: 30, max: 730, globalOnly: true }),
  maintenance_mode: S('system', 'bool', 'रखरखाव मोड (दुकान बंद)', 'Maintenance mode (shop closed)', { globalOnly: true, confirm: true }),
  // C293 — the night is quiet for everybody: customers, partners and staff
  quiet_hours_enabled: S('system', 'bool', 'रात में सूचना और कॉल बंद', 'Night: no notifications and no calls', { globalOnly: true, helpHi: 'इस समय किसी के फ़ोन पर सूचना, घंटी या कॉल नहीं जाती। सूचनाएं ऐप की घंटी वाली सूची में मिलती हैं। सवारी का SOS और डॉक्टर की पहले से बुक वीडियो कॉल चलती रहती है', helpEn: 'No phone gets a push, a ring or a call in these hours. Notices wait in the bell list. A ride SOS and a booked doctor video call still get through' }),
  quiet_hours_from: S('system', 'string', 'रात कब से', 'Night starts', { pattern: HHMM, globalOnly: true, helpHi: '24 घंटे वाली घड़ी, जैसे 23:00', helpEn: '24-hour clock, e.g. 23:00' }),
  quiet_hours_till: S('system', 'string', 'रात कब तक', 'Night ends', { pattern: HHMM, globalOnly: true, helpHi: 'जैसे 04:00', helpEn: 'e.g. 04:00' }),
  push_enabled: S('system', 'bool', 'पुश सूचनाएं', 'Push notifications'),
  rx_retention_days: S('system', 'int', 'पर्ची कितने दिन रखें', 'Keep prescriptions (days)', { min: 30, max: 3650, globalOnly: true }),
  global_admin_phone: S('system', 'string', 'मुख्य एडमिन का नंबर', 'Owner phone', { envOnly: true }),
};

export function settingSpec(key: string): SettingSpec | undefined {
  return Object.prototype.hasOwnProperty.call(SETTINGS_REGISTRY, key) ? SETTINGS_REGISTRY[key] : undefined;
}

/**
 * Value check from the registry (on top of the type check). Returns null when fine, else a short
 * reason in both languages. Empty string is always allowed for a string (= "not set").
 */
export function checkSettingValue(key: string, value: string): { hi: string; en: string } | null {
  const s = settingSpec(key);
  if (!s) return null;
  if ((s.type === 'int' || s.type === 'decimal') && value !== '') {
    const n = Number(value);
    if (s.min !== undefined && n < s.min) return { hi: `कम से कम ${s.min}`, en: `At least ${s.min}` };
    if (s.max !== undefined && n > s.max) return { hi: `ज़्यादा से ज़्यादा ${s.max}`, en: `At most ${s.max}` };
  }
  if (s.type === 'string') {
    if (s.options && !s.options.includes(value)) return { hi: `इनमें से एक: ${s.options.filter(Boolean).join(', ')}`, en: `One of: ${s.options.filter(Boolean).join(', ')}` };
    if (s.max !== undefined && value.length > s.max) return { hi: `ज़्यादा से ज़्यादा ${s.max} अक्षर`, en: `At most ${s.max} characters` };
    if (s.pattern && !new RegExp(s.pattern).test(value)) return { hi: 'सही रूप में लिखें', en: 'Not in the right format' };
  }
  return null;
}

/** Rows that older versions wrote and nothing reads any more (a live row is never deleted). C253: map_mode took over. */
export const RETIRED_SETTINGS: readonly string[] = ['app_map_provider'];
