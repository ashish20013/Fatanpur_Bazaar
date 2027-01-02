import type { Widen } from '../widen';

const hi = {
  hello: (n: string): string => `नमस्ते, ${n}`,
  guest: 'नमस्ते!',
  guestHint: 'ऑर्डर के लिए लॉगिन करें',
  login: 'लॉगिन करें',
  plans: 'रोज़ का प्लान',
  bulk: 'पूजा-शादी (बड़े ऑर्डर की बुकिंग)',
  orders: 'मेरे ऑर्डर',
  addresses: 'पता-पुस्तिका',
  bag: 'मेरा थैला',
  wallet: 'वॉलेट',
  notifications: 'सूचनाएं',
  profile: 'प्रोफ़ाइल',
  support: 'कस्टमर केयर से बात करें',
  callUs: 'फ़ोन करें',
  whatsapp: 'WhatsApp पर लिखें',
  logout: 'लॉगआउट',
  close: 'बंद करें',
};

const en: Widen<typeof hi> = {
  hello: (n: string): string => `Hello, ${n}`,
  guest: 'Hello!',
  guestHint: 'Log in to see your orders and save addresses',
  login: 'Log in',
  plans: 'Daily plan',
  bulk: 'Puja / wedding (big order booking)',
  orders: 'My orders',
  addresses: 'Address book',
  bag: 'My bag',
  wallet: 'Wallet',
  notifications: 'Notifications',
  profile: 'Profile',
  support: 'Talk to customer care',
  callUs: 'Call us',
  whatsapp: 'Message on WhatsApp',
  logout: 'Log out',
  close: 'Close',
};

export const menu = { hi, en };
