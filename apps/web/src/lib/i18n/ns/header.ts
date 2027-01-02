import type { Widen } from '../widen';

const hi = {
  deliveryIn: (w: string): string => `${w} में डिलीवरी`,
  chooseAddress: 'अपना पता चुनें',
  deliverTo: 'डिलीवरी यहाँ',
  searchPlaceholder: 'सामान खोजें',
  searchShort: 'सामान खोजें',
  find: 'खोजें',
  shut: 'खोज बंद करें',
  voice: 'बोलकर खोजें',
  langTitle: 'भाषा चुनें',
  bag: 'थैला',
  menu: 'मेनू',
};

const en: Widen<typeof hi> = {
  deliveryIn: (w: string): string => `Delivery in ${w.replace('मिनट', 'min')}`,
  chooseAddress: 'Choose your address',
  deliverTo: 'Deliver to',
  searchPlaceholder: 'Search products',
  searchShort: 'Search',
  find: 'Search',
  shut: 'Close search',
  voice: 'Search by voice',
  langTitle: 'Choose language',
  bag: 'Bag',
  menu: 'Menu',
};

export const header = { hi, en };
