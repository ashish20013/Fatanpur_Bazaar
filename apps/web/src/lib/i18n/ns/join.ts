import type { Widen } from '../widen';

/** v2 P12c (C177) — registration, opened from the menu and the footer. The app has the same words (i18n/join.ts). */
const hi = {
  title: 'हमारे साथ जुड़ें',
  lead: 'अपनी श्रेणी चुनें — उसी का रजिस्ट्रेशन खुलेगा। हमारी टीम जाँच करके आपको सूचना देगी।',
  /** short names for the menu and the footer */
  role: { SELLER: 'दुकानदार / सेलर रजिस्ट्रेशन', DELIVERY_BOY: 'डिलीवरी बॉय / राइडर रजिस्ट्रेशन', WORKER: 'मिस्त्री / मज़दूर रजिस्ट्रेशन', DOCTOR: 'डॉक्टर रजिस्ट्रेशन', SCHOOL: 'स्कूल / कोचिंग जोड़ें', CSC: 'जन सेवा केंद्र (CSC) रजिस्ट्रेशन' },
  /** a kind of work no category carries right now */
  cta: { SELLER: 'दुकान रजिस्टर करें', DELIVERY_BOY: 'राइडर रजिस्ट्रेशन करें', WORKER: 'काम के लिए रजिस्टर करें', DOCTOR: 'डॉक्टर रजिस्ट्रेशन करें', SCHOOL: 'स्कूल / कोचिंग जोड़ें', CSC: 'जन सेवा केंद्र रजिस्टर करें' },
  /** under the categories: his is not among them */
  other: { SELLER: 'कोई और दुकान, व्यापार या सेवा', DELIVERY_BOY: 'सिर्फ़ डिलीवरी का काम', WORKER: 'कोई और काम', DOCTOR: 'सीधे फ़ॉर्म भरें', SCHOOL: 'स्कूल / कोचिंग जोड़ें', CSC: 'सीधे फ़ॉर्म भरें' },
  forCategory: (c: string) => `श्रेणी: ${c}`,
  rideAsk: 'कौन सा काम करेंगे?',
  rideBoth: 'सामान की डिलीवरी और सवारी, दोनों',
  rideOnly: 'राइडर: सिर्फ़ सवारी, अपने समय पर (बाइक, ऑटो, कार)',
  rideNeed: 'पहले बताएँ कि कौन सा काम करेंगे',
  otherWork: 'कुछ और बनना है? सभी रजिस्ट्रेशन देखें',
  /** the small button on a service's own page (C186) */
  small: { SELLER: 'रजिस्टर करें', DELIVERY_BOY: 'राइडर रजिस्ट्रेशन', WORKER: 'मिस्त्री / मज़दूर रजिस्ट्रेशन', DOCTOR: 'डॉक्टर रजिस्ट्रेशन', SCHOOL: 'स्कूल / कोचिंग रजिस्ट्रेशन', CSC: 'CSC रजिस्ट्रेशन' },
  mine: 'मेरे आवेदन देखें',
  none: 'अभी रजिस्ट्रेशन बंद है।',
};
const en: Widen<typeof hi> = {
  title: 'Join us',
  lead: 'Pick your category — its registration opens. Our team checks it and lets you know.',
  role: { SELLER: 'Shop / seller registration', DELIVERY_BOY: 'Delivery boy / rider registration', WORKER: 'Worker registration', DOCTOR: 'Doctor registration', SCHOOL: 'Add a school / coaching', CSC: 'CSC centre registration' },
  cta: { SELLER: 'Register your shop', DELIVERY_BOY: 'Register as a rider', WORKER: 'Register for work', DOCTOR: 'Register as a doctor', SCHOOL: 'Add a school / coaching', CSC: 'Register a CSC centre' },
  other: { SELLER: 'Another shop, business or service', DELIVERY_BOY: 'Delivery work only', WORKER: 'Another kind of work', DOCTOR: 'Go straight to the form', SCHOOL: 'Add a school / coaching', CSC: 'Go straight to the form' },
  forCategory: (c) => `Category: ${c}`,
  rideAsk: 'Which work will you do?',
  rideBoth: 'Deliveries and rides, both',
  rideOnly: 'Rider: only rides, in your own time (bike, auto, car)',
  rideNeed: 'First choose which work you will do',
  otherWork: 'Something else? See every registration',
  small: { SELLER: 'Register', DELIVERY_BOY: 'Rider registration', WORKER: 'Worker registration', DOCTOR: 'Doctor registration', SCHOOL: 'School / coaching registration', CSC: 'CSC registration' },
  mine: 'See my applications',
  none: 'Registration is closed right now.',
};
export const join = { hi, en };
