import type { Widen } from '../widen';

// v2 P9a — public rate boards (/bhav/kheti, /bhav/mandi, /bhav/sona-chandi)
const hi = {
  home: 'होम',
  rates: 'आज के भाव',
  both: 'खेती और मंडी के भाव',
  item: 'चीज़',
  rate: 'भाव',
  changed: 'कब बदला',
  updated: (d: string) => `आख़िरी बार बदला: ${d}`,
  empty: 'अभी कोई भाव नहीं डाला गया है। थोड़ी देर बाद देखें।',
  noRate: 'अभी नहीं',
  last7: 'पिछले 7 दिन',
  per: (u: string) => `प्रति ${u}`,
  note: 'भाव दुकान/मंडी पर बदल सकते हैं — सौदा करने से पहले पक्का कर लें।',
};
const en: Widen<typeof hi> = {
  home: 'Home',
  rates: "Today's rates",
  both: 'Farm and mandi rates',
  item: 'Item',
  rate: 'Rate',
  changed: 'Changed on',
  updated: (d) => `Last changed: ${d}`,
  empty: 'No rates have been entered yet. Please check again later.',
  noRate: 'Not yet',
  last7: 'Last 7 days',
  per: (u) => `per ${u}`,
  note: 'Rates can change at the shop or mandi — confirm before you deal.',
};
export const rates = { hi, en };
