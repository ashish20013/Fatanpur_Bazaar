import type { Widen } from '../widen';

/** v2 P12c (C177) — registration from every category, the menu and the footer. The app has the same words (i18n/join.ts). */
const hi = {
  title: 'हमारे साथ जुड़ें',
  lead: 'अपनी श्रेणी चुनें — उसी का रजिस्ट्रेशन खुलेगा। हमारी टीम जाँच करके आपको सूचना देगी।',
  menuAll: 'सभी श्रेणियाँ और सेवाएँ',
  more: 'और सेवाएँ',
  /** short names for the menu and the footer */
  role: { SELLER: 'दुकानदार / सेलर रजिस्ट्रेशन', DELIVERY_BOY: 'डिलीवरी बॉय / राइडर रजिस्ट्रेशन', WORKER: 'मिस्त्री / मज़दूर रजिस्ट्रेशन', DOCTOR: 'डॉक्टर रजिस्ट्रेशन', SCHOOL: 'स्कूल / कोचिंग जोड़ें' },
  /** the card on a category's own page */
  cardLead: {
    SELLER: (c: string) => `${c} का सामान या काम आप भी देते हैं? फतनपुर बाज़ार पर अपनी दुकान जोड़ें।`,
    DELIVERY_BOY: (c: string) => `बाइक, ऑटो या गाड़ी है? ${c} और डिलीवरी से कमाएँ।`,
    WORKER: (c: string) => `${c} का काम जानते हैं? घर बैठे बुकिंग पाएँ।`,
    DOCTOR: () => 'पंजीकृत डॉक्टर (MBBS / BAMS / BHMS आदि) फतनपुर बाज़ार पर गाँव के मरीज़ों को परामर्श दें।',
    SCHOOL: () => 'अपना स्कूल या कोचिंग यहाँ मुफ़्त जोड़ें।',
  },
  cardCta: { SELLER: 'दुकान रजिस्टर करें', DELIVERY_BOY: 'राइडर रजिस्ट्रेशन', WORKER: 'काम के लिए रजिस्टर करें', DOCTOR: 'डॉक्टर रजिस्ट्रेशन', SCHOOL: 'स्कूल / कोचिंग जोड़ें' },
  forCategory: (c: string) => `श्रेणी: ${c}`,
  otherWork: 'कुछ और बनना है? सभी रजिस्ट्रेशन देखें',
  none: 'अभी रजिस्ट्रेशन बंद है।',
};
const en: Widen<typeof hi> = {
  title: 'Join us',
  lead: 'Pick your category — its registration opens. Our team checks it and lets you know.',
  menuAll: 'All categories and services',
  more: 'More services',
  role: { SELLER: 'Shop / seller registration', DELIVERY_BOY: 'Delivery boy / rider registration', WORKER: 'Worker registration', DOCTOR: 'Doctor registration', SCHOOL: 'Add a school / coaching' },
  cardLead: {
    SELLER: (c) => `Do you sell or do ${c} work too? Add your shop to Fatanpur Bazaar.`,
    DELIVERY_BOY: (c) => `Have a bike, auto or car? Earn from ${c} and deliveries.`,
    WORKER: (c) => `Do you know ${c} work? Get bookings at home.`,
    DOCTOR: () => 'Registered doctors (MBBS / BAMS / BHMS…): see village patients on Fatanpur Bazaar.',
    SCHOOL: () => 'List your school or coaching here for free.',
  },
  cardCta: { SELLER: 'Register your shop', DELIVERY_BOY: 'Rider registration', WORKER: 'Register for work', DOCTOR: 'Doctor registration', SCHOOL: 'Add a school / coaching' },
  forCategory: (c) => `Category: ${c}`,
  otherWork: 'Something else? See every registration',
  none: 'Registration is closed right now.',
};
export const join = { hi, en };
