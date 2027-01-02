import type { Widen } from '../widen';

const hi = {
  buy: 'खरीदें',
  book: 'बुक करें',
  view: 'देखें',
  howMuch: 'कितना चाहिए?',
  whichPack: 'कौन सा लेंगे?',
  pickOne: 'नीचे से एक चुनें',
  unitEach: (u: string): string => `एक = ${u}`,
  total: 'कुल',
  moreShopping: 'और सामान खरीदना है',
  proceed: 'बस इतना ही — आगे बढ़ें',
  added: 'थैले में रख दिया',
  inBag: (n: number): string => `थैले में ${n}`,
  max: (n: number): string => `एक बार में ज़्यादा से ज़्यादा ${n}`,
  rateOnCall: 'रेट बात करके तय',
};

const en: Widen<typeof hi> = {
  buy: 'Buy',
  book: 'Book',
  view: 'View',
  howMuch: 'How much do you need?',
  whichPack: 'Which one would you like?',
  pickOne: 'Choose one below',
  unitEach: (u: string): string => `One = ${u}`,
  total: 'Total',
  moreShopping: 'Buy more items',
  proceed: 'That’s all — continue',
  added: 'Added to your bag',
  inBag: (n: number): string => `${n} in bag`,
  max: (n: number): string => `Maximum ${n} per order`,
  rateOnCall: 'Rate fixed on call',
};

export const buy = { hi, en };
