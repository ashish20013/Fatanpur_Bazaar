import type { Widen } from '../widen';

const hi = {
  seeAll: (n: number): string => `सब देखें (${n})`,
  aToZ: 'अ से ज्ञ',
  aToZEn: 'A से Z',
  areasTitle: 'हम इन गाँवों में डिलीवरी करते हैं',
  forYou: 'आपके लिए',
  forYouSub: 'आपकी पिछली ख़रीदारी से',
  howTitle: 'ऑर्डर कैसे करें — 4 आसान कदम',
  how1: 'सामान पर "खरीदें" दबाएं, मात्रा चुनें',
  how2: 'मोबाइल नंबर और OTP से लॉगिन',
  how3: 'गाँव चुनें और पता भरें',
  how4: 'कैश या UPI — और टाइमर शुरू',
  services: 'सेवा बुक करें',
};

const en: Widen<typeof hi> = {
  seeAll: (n: number): string => `See all (${n})`,
  aToZ: 'A to Z',
  aToZEn: 'A to Z',
  areasTitle: 'We deliver to these villages',
  forYou: 'For you',
  forYouSub: 'From what you bought before',
  howTitle: 'How to order — 4 easy steps',
  how1: 'Tap “Buy” on an item, choose quantity',
  how2: 'Log in with mobile number + OTP',
  how3: 'Pick your village, fill the address',
  how4: 'Choose payment method — Cash or UPI',
  services: 'Book a service',
};

export const sections = { hi, en };
