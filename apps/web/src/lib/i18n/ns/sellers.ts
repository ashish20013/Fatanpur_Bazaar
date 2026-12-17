import type { Widen } from '../widen';

// v2 P3a — the product page's "other sellers" sheet only (kept off the home bundle).
const hi = {
  otherSellers: (n: number): string => `दूसरे विक्रेता (${n})`,
  sellersTitle: 'कौन-कौन बेच रहा है',
  buyFromHere: 'यहाँ से लें',
  bestPick: 'सबसे अच्छा',
  codOk: 'नकद चलेगा',
  codNo: 'सिर्फ़ ऑनलाइन',
  chosen: 'कार्ट में इसी दुकान का',
  outOfStock: 'अभी उपलब्ध नहीं',
};

const en: Widen<typeof hi> = {
  otherSellers: (n: number): string => `Other sellers (${n})`,
  sellersTitle: 'Who sells this',
  buyFromHere: 'Buy from here',
  bestPick: 'Best pick',
  codOk: 'Cash OK',
  codNo: 'Online only',
  chosen: 'In your cart from this shop',
  outOfStock: 'Out of stock',
};

export const sellers = { hi, en };
