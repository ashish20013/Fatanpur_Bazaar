import type { Widen } from '../widen';

const hi = {
  home: 'होम',
  search: 'खोजें',
  cart: 'कार्ट',
  orders: 'ऑर्डर',
  account: 'खाता',
  categories: 'श्रेणियाँ',
  blog: 'लेख',
  help: 'मदद',
  login: 'लॉगिन',
  logout: 'लॉगआउट',
  myAccount: 'मेरा खाता',
  admin: 'एडमिन',
  supervisor: 'सुपरवाइज़र',
  delivery: 'डिलीवरी',
};

const en: Widen<typeof hi> = {
  home: 'Home',
  search: 'Search',
  cart: 'Cart',
  orders: 'Orders',
  account: 'Account',
  categories: 'Categories',
  blog: 'Articles',
  help: 'Help',
  login: 'Login',
  logout: 'Logout',
  myAccount: 'My account',
  admin: 'Admin',
  supervisor: 'Supervisor',
  delivery: 'Delivery',
};

export const nav = { hi, en };
