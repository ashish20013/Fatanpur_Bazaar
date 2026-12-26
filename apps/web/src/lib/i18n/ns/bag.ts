import type { Widen } from '../widen';

const hi = {
  title: 'आपका थैला',
  summary: (n: number, amt: string): string => `${n} सामान · ${amt}`,
  proceed: 'आगे बढ़ें',
  open: 'थैला खोलें',
  edit: 'थैला बदलें',
  empty: 'थैला खाली है',
  emptyBody: 'नीचे से सामान चुनें — "खरीदें" दबाएं और मात्रा बताएं।',
  shopMore: 'सामान देखें',
  steps: 'पता → भुगतान → ऑर्डर पक्का',
};

const en: Widen<typeof hi> = {
  title: 'Your bag',
  summary: (n: number, amt: string): string => `${n} item${n === 1 ? '' : 's'} · ${amt}`,
  proceed: 'Continue',
  open: 'Open bag',
  edit: 'Edit bag',
  empty: 'Your bag is empty',
  emptyBody: 'Pick items below — tap “Buy” and choose the quantity.',
  shopMore: 'Browse items',
  steps: 'Address → Payment → Confirm',
};

export const bag = { hi, en };
