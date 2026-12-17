import type { Widen } from '../widen';

// v2 P3b-2 — reviews on the product page and the "all reviews" page (server-rendered only).
const hi = {
  title: 'ग्राहकों की राय',
  allReviews: (n: number): string => `सभी रिव्यू देखें (${n})`,
  none: 'अभी कोई रिव्यू नहीं।',
  howTo: 'सामान मिलने के बाद आप अपने ऑर्डर से रिव्यू दे सकते हैं।',
  outOf: (avg: string, n: number): string => `${avg} / 5 · ${n} रिव्यू`,
  pageTitle: (item: string): string => `${item} — सभी रिव्यू`,
  backToItem: 'सामान पर वापस',
  customer: 'ग्राहक',
};

const en: Widen<typeof hi> = {
  title: 'What customers say',
  allReviews: (n: number): string => `See all reviews (${n})`,
  none: 'No reviews yet.',
  howTo: 'You can review an item from your order once it is delivered.',
  outOf: (avg: string, n: number): string => `${avg} / 5 · ${n} reviews`,
  pageTitle: (item: string): string => `${item} — all reviews`,
  backToItem: 'Back to the item',
  customer: 'Customer',
};

export const reviews = { hi, en };
