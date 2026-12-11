import type { Widen } from '../widen';

const hi = {
  visitingCharge: 'विज़िटिंग चार्ज',
  duration: (mins: number): string => `लगभग ${mins} मिनट का काम`,
  quoteBased: 'काम देखने के बाद दाम बताया जाएगा',
  bookNow: 'समय चुनें और बुक करें',
  note: 'ज़रूरी जानकारी',
  howItWorks: 'यह सेवा कैसे चलती है',
};

const en: Widen<typeof hi> = {
  visitingCharge: 'Visiting charge',
  duration: (mins: number): string => `About ${mins} minutes of work`,
  quoteBased: 'Price will be told after seeing the work',
  bookNow: 'Choose a time and book',
  note: 'Important information',
  howItWorks: 'How this service works',
};

export const service = { hi, en };
