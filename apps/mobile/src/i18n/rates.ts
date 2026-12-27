/** v2 P9a — rate boards (same words as the website's /bhav pages). */
const hi = {
  rates: 'आज के भाव',
  both: 'खेती और मंडी के भाव',
  changed: 'कब बदला',
  empty: 'अभी कोई भाव नहीं डाला गया है। थोड़ी देर बाद देखें।',
  noRate: 'अभी नहीं',
  last7: 'पिछले 7 दिन',
  per: (u: string) => `प्रति ${u}`,
  updated: (d: string) => `आख़िरी बार बदला: ${d}`,
  note: 'भाव दुकान/मंडी पर बदल सकते हैं — सौदा करने से पहले पक्का कर लें।',
};
const en: typeof hi = {
  rates: "Today's rates",
  both: 'Farm and mandi rates',
  changed: 'Changed on',
  empty: 'No rates have been entered yet. Please check again later.',
  noRate: 'Not yet',
  last7: 'Last 7 days',
  per: (u) => `per ${u}`,
  updated: (d) => `Last changed: ${d}`,
  note: 'Rates can change at the shop or mandi — confirm before you deal.',
};
export const ratesDict = { hi, en };
