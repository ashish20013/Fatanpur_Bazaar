import type { Widen } from '../widen';

// v2 P8c — the invite page an Android visitor sees (/r/CODE → /invite/CODE).
const hi = {
  title: 'आपके दोस्त ने आपको फतनपुर बाज़ार पर बुलाया है 🙏',
  body: 'सब्ज़ी, फल, किराना — घर पर 30–60 मिनट में। ऐप में खरीदना सबसे आसान।',
  app: 'ऐप डाउनलोड करें (Play Store)',
  appHelp: 'ऐप खुलते ही दोस्त का कोड अपने-आप लग जाएगा।',
  web: 'वेबसाइट पर ही खरीदें',
  code: (c: string) => `दोस्त का कोड: ${c}`,
};
const en: Widen<typeof hi> = {
  title: 'A friend invited you to Fatanpur Bazaar 🙏',
  body: 'Vegetables, fruit, groceries — home in 30–60 minutes. Easiest in the app.',
  app: 'Get the app (Play Store)',
  appHelp: "Your friend's code is applied by itself when the app opens.",
  web: 'Shop on the website',
  code: (c) => `Friend's code: ${c}`,
};
export const invite = { hi, en };
