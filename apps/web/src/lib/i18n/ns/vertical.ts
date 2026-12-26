import type { Widen } from '../widen';

const hi = { sabzi: 'सब्ज़ी', phal: 'फल', kirana: 'किराना', dawai: 'दवाई', kheti: 'खेती', sewa: 'सेवा' };

const en: Widen<typeof hi> = {
  sabzi: 'Vegetables',
  phal: 'Fruits',
  kirana: 'Grocery',
  dawai: 'Medicines',
  kheti: 'Farming',
  sewa: 'Services',
};

export const vertical = { hi, en };
