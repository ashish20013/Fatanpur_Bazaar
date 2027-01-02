import type { Widen } from '../widen';

const hi = {
  offersStrip: 'ऑफ़र',
  offerN: (n: number, total: number): string => `ऑफ़र ${n} / ${total}`,
  deliveryStrip: (km: number): string => `${km} किमी तक डिलीवरी`,
  popular: 'सबसे ज़्यादा मंगाया जाने वाला',
  categories: 'श्रेणियाँ',
  newArrivals: 'नया आया',
  services: 'सेवाएं',
  blog: 'पढ़ें और जानें',
  trust1: 'बाज़ार का दाम',
  trust2: 'तौल में कम तो पैसा कम',
  trust3: 'कैश ऑन डिलीवरी',
};

const en: Widen<typeof hi> = {
  offersStrip: 'Offers',
  offerN: (n: number, total: number): string => `Offer ${n} of ${total}`,
  deliveryStrip: (km: number): string => `Delivery up to ${km} km`,
  popular: 'Most ordered',
  categories: 'Categories',
  newArrivals: 'New arrivals',
  services: 'Services',
  blog: 'Read and learn',
  trust1: 'Market price',
  trust2: 'Weighs less, pay less',
  trust3: 'Cash on delivery',
};

export const home = { hi, en };
