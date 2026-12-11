import type { Widen } from '../widen';

const hi = {
  // A30 — next to each village in the picker (never km to the customer — MASTER §7)
  atLeast: (min: number): string => (min >= 60 && min % 60 === 0 ? `कम से कम ${min / 60} घंटे` : min > 60 ? `कम से कम ${Math.floor(min / 60)} घंटे ${min % 60} मिनट` : `कम से कम ${min} मिनट`),
  aboveRs: (rs: string): string => `₹${rs} से ऊपर`,
  autoTitle: 'क्या आप यहीं हैं?',
  autoBody: (v: string): string => `आपकी लोकेशन से लगता है आप ${v} में हैं। सामान यहीं भेजें?`,
  autoYes: 'हाँ, यहीं भेजें',
  autoNo: 'नहीं, दूसरी जगह',
  autoOutside: 'आपकी लोकेशन हमारे डिलीवरी क्षेत्र से बाहर लग रही है — अपना गाँव चुन लीजिए।',
  pick: 'अपना क्षेत्र चुनें',
  picker: 'अपना गाँव चुनें',
  searchPlaceholder: 'गाँव का नाम लिखें…',
  useGps: 'मेरी लोकेशन से ढूंढें',
  notListed: 'मेरा गाँव इसमें नहीं है',
  serving: (v: string, mins: number): string => `${v} · लगभग ${mins} मिनट में डिलीवरी`,
  notServing: 'अभी हम आपके क्षेत्र में डिलीवरी नहीं करते',
  tellUs: 'हमें बताएं',
  change: 'बदलें',
  gpsWeak: 'लोकेशन साफ़ नहीं मिली — कृपया अपना गाँव चुनें',
  gpsDenied: 'लोकेशन की अनुमति नहीं मिली — कृपया अपना गाँव चुनें',
  nearest: 'आपके पास के गाँव',
  distanceKm: (km: number): string => `${km} किमी`,
};

const en: Widen<typeof hi> = {
  atLeast: (min: number): string => (min >= 60 && min % 60 === 0 ? `at least ${min / 60} h` : min > 60 ? `at least ${Math.floor(min / 60)} h ${min % 60} min` : `at least ${min} min`),
  aboveRs: (rs: string): string => `orders above ₹${rs}`,
  autoTitle: 'Are you here right now?',
  autoBody: (v: string): string => `Your location looks like ${v}. Deliver here?`,
  autoYes: 'Yes, deliver here',
  autoNo: 'No, somewhere else',
  autoOutside: 'Your location looks outside our delivery area — please pick your village.',
  pick: 'Choose your area',
  picker: 'Choose your village',
  searchPlaceholder: 'Type the village name…',
  useGps: 'Find with my location',
  notListed: 'My village is not in this list',
  serving: (v: string, mins: number): string => `${v} · delivery in about ${mins} minutes`,
  notServing: 'We do not deliver to your area yet',
  tellUs: 'Tell us',
  change: 'Change',
  gpsWeak: 'Could not get a clear location — please choose your village',
  gpsDenied: 'Location permission denied — please choose your village',
  nearest: 'Villages near you',
  distanceKm: (km: number): string => `${km} km`,
};

export const area = { hi, en };
