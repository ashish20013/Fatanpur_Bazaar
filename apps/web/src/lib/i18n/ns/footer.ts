import type { Widen } from '../widen';

const hi = {
  about: 'हमारे बारे में',
  contact: 'संपर्क',
  privacy: 'प्राइवेसी',
  terms: 'शर्तें',
  refund: 'रिफंड नीति',
  shipping: 'डिलीवरी नीति',
  faq: 'सवाल-जवाब',
  areas: 'हमारे क्षेत्र',
  rights: (y: number): string => `© ${y} फतनपुर बाज़ार`,
  support: 'सहायता',
};

const en: Widen<typeof hi> = {
  about: 'About us',
  contact: 'Contact',
  privacy: 'Privacy',
  terms: 'Terms',
  refund: 'Refund policy',
  shipping: 'Delivery policy',
  faq: 'FAQ',
  areas: 'Areas we serve',
  rights: (y: number): string => `© ${y} Fatanpur Bazaar`,
  support: 'Support',
};

export const footer = { hi, en };
