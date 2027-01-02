import type { Widen } from '../widen';

const hi = {
  title: 'अब सारा सामान आपके गाँव में, घर तक',
  sub: 'फतनपुर बाज़ार से 6 किमी तक · 30–60 मिनट में',
};

const en: Widen<typeof hi> = {
  title: 'Everything you need, delivered to your village',
  sub: 'Up to 6 km from Fatanpur Bazaar — in 30–60 minutes',
};

export const strip = { hi, en };
