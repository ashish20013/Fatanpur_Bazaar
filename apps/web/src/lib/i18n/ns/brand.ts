import type { Widen } from '../widen';

const hi = { name: 'फतनपुर बाज़ार', tagline: 'ताज़ा सामान, घर तक' };

const en: Widen<typeof hi> = { name: 'Fatanpur Bazaar', tagline: 'Fresh goods, home delivered' };

export const brand = { hi, en };
