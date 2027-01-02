import type { Widen } from '../widen';

const hi = {
  title: 'यह पेज नहीं मिला',
  body: 'आप जो पेज ढूंढ रहे हैं वह हटा दिया गया है।',
  cta: 'होम पर जाएं',
};

const en: Widen<typeof hi> = {
  title: 'This page was not found',
  body: 'The page you are looking for was removed, or never existed.',
  cta: 'Go home',
};

export const notFound = { hi, en };
