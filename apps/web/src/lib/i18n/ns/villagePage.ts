import type { Widen } from '../widen';

const hi = {
  title: (v: string): string => `${v} में ऑनलाइन सामान — घर तक डिलीवरी`,
  howToOrder: (v: string): string => `${v} से ऑर्डर कैसे करें`,
  step1: 'अपना गाँव चुनें',
  step2: 'सामान कार्ट में डालें',
  step3: 'पता भरें और ऑर्डर करें',
  popular: 'यहाँ लोकप्रिय सामान',
  deliveryFeeLabel: 'डिलीवरी शुल्क',
  etaLabel: 'डिलीवरी का समय',
  distanceLabel: 'फतनपुर बाज़ार से दूरी',
};

const en: Widen<typeof hi> = {
  title: (v: string): string => `Online groceries in ${v} — delivered home`,
  howToOrder: (v: string): string => `How to order from ${v}`,
  step1: 'Choose your village',
  step2: 'Add items to cart',
  step3: 'Fill address and place order',
  popular: 'Popular here',
  deliveryFeeLabel: 'Delivery fee',
  etaLabel: 'Delivery time',
  distanceLabel: 'Distance from Fatanpur Bazaar',
};

export const villagePage = { hi, en };
