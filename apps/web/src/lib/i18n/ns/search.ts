import type { Widen } from '../widen';

const hi = {
  title: 'खोजें',
  placeholder: 'क्या ढूंढ रहे हैं? जैसे: आलू, आटा, साबुन',
  results: (n: number, q: string): string => `"${q}" के लिए ${n} सामान`,
  zero: 'कुछ नहीं मिला',
  zeroSuggest: 'क्या आप यह ढूंढ रहे हैं?',
  tellUs: 'हमें बताएं कि आपको क्या चाहिए',
  tellUsDone: 'धन्यवाद — हम इसे जल्दी लाने की कोशिश करेंगे',
  submit: 'भेजें',
};

const en: Widen<typeof hi> = {
  title: 'Search',
  placeholder: 'What are you looking for? e.g. potato, atta, soap',
  results: (n: number, q: string): string => `${n} items for "${q}"`,
  zero: 'Nothing found',
  zeroSuggest: 'Did you mean one of these?',
  tellUs: 'Tell us what you need',
  tellUsDone: 'Thank you — we will try to stock it soon',
  submit: 'Submit',
};

export const search = { hi, en };
