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
  // P3b — packs (A36) and "पूछताछ करें" (MASTER §6)
  options: (n: number): string => `${n} विकल्प`,
  ask: 'पूछताछ करें',
  packTitle: 'पैक चुनें',
  fromPrice: (p: string) => `${p} से शुरू`,
  askTitle: 'पूछताछ करें',
  askHelp: 'अभी इसकी ऑनलाइन खरीद बंद है। अपना सवाल लिखें — हम आपके लॉगिन वाले नंबर पर संपर्क करेंगे।',
  askName: 'आपका नाम (ज़रूरी नहीं)',
  askVillage: 'गाँव (ज़रूरी नहीं)',
  askMessage: 'आपका सवाल',
  askDefault: (item: string): string => `मुझे ${item} के बारे में जानकारी चाहिए।`,
  askSend: 'भेजें',
  askSent: 'आपकी पूछताछ मिल गई। हम जल्दी संपर्क करेंगे।',
  askLogin: 'पूछताछ के लिए पहले लॉगिन करें',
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
  options: (n: number): string => `${n} options`,
  ask: 'Ask about it',
  packTitle: 'Choose a pack',
  fromPrice: (p) => `From ${p}`,
  askTitle: 'Ask about it',
  askHelp: 'Buying this online is switched off right now. Write your question — we will contact you on the number you logged in with.',
  askName: 'Your name (optional)',
  askVillage: 'Village (optional)',
  askMessage: 'Your question',
  askDefault: (item: string): string => `I would like to know about ${item}.`,
  askSend: 'Send',
  askSent: 'We got your question. We will contact you soon.',
  askLogin: 'Please log in first to ask',
};

export const sellers = { hi, en };
