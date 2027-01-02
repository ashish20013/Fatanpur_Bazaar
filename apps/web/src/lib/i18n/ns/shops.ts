import type { Widen } from '../widen';

// v2 P3d — shop pages, the dukan patti and the band above the footer (server-rendered only).
const hi = {
  strip: 'हमारी दुकानें',
  allShops: 'सभी दुकानें देखें',
  shopsTitle: 'दुकानें',
  shopsIntro: 'किसी एक दुकान से खरीदें, या कई दुकानों का सामान एक ही कार्ट और एक ही भुगतान में।',
  items: (n: number): string => `${n} सामान`,
  inVillage: (v: string): string => `${v}`,
  ourShop: 'फतनपुर बाज़ार की अपनी दुकान',
  shopNote: 'इस पेज पर हर सामान इसी दुकान के दाम और स्टॉक से है — कार्ट में भी इसी दुकान से जुड़ेगा।',
  shopMeta: (shop: string): string => `${shop} से ऑनलाइन खरीदें — सब्ज़ी, फल, किराना, घर तक डिलीवरी। रानीगंज, प्रतापगढ़।`,
  rating: (avg: string, n: number): string => `★ ${avg} (${n})`,
  testimonials: 'ग्राहकों की बातें',
  follow: 'हमसे जुड़ें',
  rates: 'आज के भाव',
  schools: 'स्कूल और कोचिंग',
  none: 'अभी कोई दुकान नहीं।',
  soon: 'सामान जल्द आएगा',
  soonLong: 'यह दुकान जुड़ गई है, इसका सामान जल्द यहाँ दिखेगा।',
  others: 'मेडिकल, जाँच, डॉक्टर और कारीगर',
  kinds: { SHOP: 'दुकान', MEDICAL: 'मेडिकल स्टोर', CARE: 'जाँच सेंटर / अस्पताल', WORKER: 'काम करने वाले', DOCTOR: 'डॉक्टर' },
};

const en: Widen<typeof hi> = {
  strip: 'Our shops',
  allShops: 'See all shops',
  shopsTitle: 'Shops',
  shopsIntro: 'Buy from one shop, or from many shops in one cart and one payment.',
  items: (n: number): string => `${n} items`,
  inVillage: (v: string): string => `${v}`,
  ourShop: "Fatanpur Bazaar's own shop",
  shopNote: "Every item on this page is at this shop's price and stock — it goes into your cart from this shop.",
  shopMeta: (shop: string): string => `Buy online from ${shop} — vegetables, fruit, grocery delivered home. Raniganj, Pratapgarh.`,
  rating: (avg: string, n: number): string => `★ ${avg} (${n})`,
  testimonials: 'What customers say',
  follow: 'Follow us',
  rates: "Today's rates",
  schools: 'Schools & coaching',
  none: 'No shops yet.',
  soon: 'goods coming soon',
  soonLong: 'This shop has just joined. Its goods will be here soon.',
  others: 'Medical stores, tests, doctors and workers',
  kinds: { SHOP: 'Shop', MEDICAL: 'Medical store', CARE: 'Test centre / hospital', WORKER: 'Worker', DOCTOR: 'Doctor' },
};

export const shops = { hi, en };
