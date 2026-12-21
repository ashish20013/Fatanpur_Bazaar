import type { Widen } from '../widen';

// v2 P8b — Refer & earn (A43): the customer's invite page and the welcome line for an invited visitor.
const hi = {
  title: 'दोस्तों को बुलाएँ, ₹ कमाएँ',
  how: (r: string, min: string) => `आपका दोस्त आपके लिंक से जुड़े और उसका पहला ऑर्डर (₹${min} या ज़्यादा) पहुँच जाए — आपके वॉलेट में ₹${r}। किसी भी ऑर्डर में इस्तेमाल करें।`,
  yourCode: 'आपका कोड',
  yourLink: 'आपका लिंक',
  copy: 'कॉपी करें',
  copied: 'कॉपी हो गया ✓',
  whatsapp: 'WhatsApp पर भेजें',
  share: 'भेजें',
  message: (link: string) => `फतनपुर बाज़ार से सब्ज़ी, फल, किराना — घर पर 30–60 मिनट में। मेरे लिंक से जुड़ें: ${link}`,
  opens: 'लिंक खुले',
  signups: 'जुड़े',
  ordered: 'ऑर्डर किया',
  rewarded: 'इनाम मिला',
  earned: (r: string) => `अब तक कमाए ₹${r}`,
  friends: 'आपके दोस्त',
  none: 'अभी कोई नहीं — लिंक भेजें!',
  stage: { SIGNED_UP: 'जुड़ गए', ORDERED: 'ऑर्डर किया', DELIVERED: 'ऑर्डर पहुँचा', REWARDED: 'इनाम मिला ✓', FLAGGED: 'जाँच हो रही है', REJECTED: 'इनाम नहीं' } as Record<string, string>,
};
const en: Widen<typeof hi> = {
  title: 'Invite friends, earn ₹',
  how: (r, min) => `Your friend joins with your link and their first order (₹${min} or more) is delivered — ₹${r} to your wallet. Use it on any order.`,
  yourCode: 'Your code',
  yourLink: 'Your link',
  copy: 'Copy',
  copied: 'Copied ✓',
  whatsapp: 'Send on WhatsApp',
  share: 'Share',
  message: (link) => `Vegetables, fruit, groceries from Fatanpur Bazaar — home in 30–60 min. Join with my link: ${link}`,
  opens: 'Link opens',
  signups: 'Joined',
  ordered: 'Ordered',
  rewarded: 'Rewarded',
  earned: (r) => `Earned so far ₹${r}`,
  friends: 'Your friends',
  none: 'None yet — send your link!',
  stage: { SIGNED_UP: 'Joined', ORDERED: 'Ordered', DELIVERED: 'Order delivered', REWARDED: 'Rewarded ✓', FLAGGED: 'Being checked', REJECTED: 'No reward' },
};
export const refer = { hi, en };
