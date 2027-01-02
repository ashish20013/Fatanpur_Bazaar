import type { Widen } from '../widen';

const hi = {
  kicker: 'रानीगंज · फतनपुर · प्रतापगढ़',
  title: 'फतनपुर बाज़ार अब ऑनलाइन — फोन उठाइए, घर बैठे सामान मंगाइए',
  sub: (w: string): string =>
    `फतनपुर बाज़ार से ${w} में घर तक — किराना, फल-सब्ज़ी, मिठाई से लेकर डॉक्टर और भाड़ा गाड़ी तक।`,
  p1: 'बाज़ार का ही दाम',
  p2: 'तौल में कम तो पैसा कम',
  p3: 'कैश ऑन डिलीवरी / UPI',
  callCta: 'फ़ोन से ऑर्डर',
};

const en: Widen<typeof hi> = {
  kicker: 'Raniganj · Fatanpur · Pratapgarh',
  title: 'Your village bazaar, now at your door',
  sub: (w: string): string =>
    `From Fatanpur Bazaar to your home in ${w.replace('मिनट', 'min')} — groceries, fruit & vegetables, sweets, even doctors and vehicle hire.`,
  p1: 'Bazaar prices',
  p2: 'Weighs less? Pay less',
  p3: 'Cash on delivery / UPI',
  callCta: 'Order by phone',
};

export const hero = { hi, en };
