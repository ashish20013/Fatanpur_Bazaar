import type { Widen } from '../widen';

const hi = {
  title: 'लेख',
  readTime: (mins: number): string => `${mins} मिनट का पढ़ना`,
  prev: 'पिछला लेख',
  next: 'अगला लेख',
  empty: 'अभी कोई लेख नहीं',
};

const en: Widen<typeof hi> = {
  title: 'Articles',
  readTime: (mins: number): string => `${mins} min read`,
  prev: 'Previous article',
  next: 'Next article',
  empty: 'No articles yet',
};

export const blog = { hi, en };
