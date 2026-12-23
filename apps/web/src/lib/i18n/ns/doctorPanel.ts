import type { Widen } from '../widen';

// v2 P9d-1 — the doctor's panel (/doctor)
const hi = {
  title: 'डॉक्टर पैनल',
  verified: (council: string, reg: string) => `${council} · रजिस्ट्रेशन ${reg}`,
  hidden: 'अभी आपकी प्रोफ़ाइल मरीज़ों को नहीं दिख रही — एडमिन से बात करें।',
  available: 'आज परामर्श के लिए उपलब्ध हूँ',
  availableHint: 'बंद रहने पर आपके पास नई बुकिंग नहीं आएगी।',
  fee: 'परामर्श फ़ीस (₹)',
  feeHelp: (max: number, pct: string) => `अधिकतम ₹${max}। प्लेटफ़ॉर्म कमीशन ${pct}% — बाक़ी आपका।`,
  feeReason: 'फ़ीस क्यों बदली (ज़रूरी नहीं)',
  languages: 'भाषाएँ (जैसे हिंदी, अवधी)',
  about: 'अपने बारे में',
  aboutHelp: 'मोबाइल नंबर न लिखें — मरीज़ ऐप के अंदर ही बात करेंगे।',
  save: 'सेव करें',
  saved: 'सेव हो गया।',
  history: 'फ़ीस का इतिहास',
  byYou: 'आपने',
  byAdmin: (n: string | null) => `एडमिन${n ? ` (${n})` : ''} ने`,
  first: 'रजिस्ट्रेशन पर',
  soon: 'मरीज़ों की बुकिंग और वीडियो परामर्श जल्द यहीं दिखेंगे।',
};
const en: Widen<typeof hi> = {
  title: 'Doctor panel',
  verified: (council, reg) => `${council} · Registration ${reg}`,
  hidden: 'Your profile is not shown to patients right now — please talk to the admin.',
  available: 'Available for consultations today',
  availableHint: 'While off, no new bookings come to you.',
  fee: 'Consultation fee (₹)',
  feeHelp: (max, pct) => `Up to ₹${max}. Platform commission ${pct}% — the rest is yours.`,
  feeReason: 'Why the fee changed (optional)',
  languages: 'Languages (e.g. Hindi, Awadhi)',
  about: 'About you',
  aboutHelp: 'No phone numbers — patients talk inside the app.',
  save: 'Save',
  saved: 'Saved.',
  history: 'Fee history',
  byYou: 'You',
  byAdmin: (n) => `Admin${n ? ` (${n})` : ''}`,
  first: 'At registration',
  soon: 'Patient bookings and video consultations will show here soon.',
};
export const doctorPanel = { hi, en };
