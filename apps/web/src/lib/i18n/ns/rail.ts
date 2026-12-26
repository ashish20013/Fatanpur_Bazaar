import type { Widen } from '../widen';

const hi = {
  title: 'सभी श्रेणियाँ',
  upcoming: 'जल्द',
  upcomingTitle: (c: string): string => `${c} — जल्द शुरू होगा`,
  upcomingBody: 'यह सेवा लाइसेंस मिलने के बाद शुरू होगी। जानकारी के लिए हमें फ़ोन करें।',
  all: 'सब',
};

const en: Widen<typeof hi> = {
  title: 'All categories',
  upcoming: 'Soon',
  upcomingTitle: (c: string): string => `${c} — coming soon`,
  upcomingBody: 'This starts once our licence arrives. Call us for details.',
  all: 'All',
};

export const rail = { hi, en };
