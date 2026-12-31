import { useAuth } from '../store/auth';
import { useLang } from '../store/lang';

/** v2 P15 (C258) — "will this phone ring?" and the ringing cards. */
const hi = {
  title: 'सूचना और घंटी',
  menu: 'सूचना और घंटी की जाँच',
  ok: 'ठीक है',
  see: 'देखें',
  later: 'अभी नहीं',
  busy: 'व्यस्त हूँ',
  good: 'इस फ़ोन पर सब ठीक है।',
  bad: 'इस फ़ोन पर घंटी नहीं बजेगी — नीचे लाल लाइन ठीक करें।',
  weak: 'घंटी बजेगी, पर नीचे की लाइनें भी ठीक करें तो पक्की बजेगी।',
  fix: 'ठीक करें',
  on: 'चालू',
  /** the customer's side: one line, one button */
  askCustomer: 'ऑर्डर कहाँ पहुँचा, फ़ोन पर बता दें?',
  yes: 'हाँ, बताएँ',
  customerMenu: 'सूचनाएँ: क्या आए, क्या नहीं',
  customerOn: 'सूचनाएँ चालू हैं। ऑर्डर और कॉल की ख़बर इस फ़ोन पर आएगी।',
  customerOff: 'सूचनाएँ बंद हैं। चाहें तो एक बटन से चालू करें।',
  customerFix: 'सूचनाएँ चालू करें',
  rows: {
    allowed: ['सूचनाएँ', 'बंद हैं — न ऑर्डर दिखेगा, न कॉल'],
    orders: ['नए ऑर्डर की घंटी', 'आवाज़ बंद है — “नए ऑर्डर” की आवाज़ चालू करें'],
    calls: ['कॉल की घंटी', 'आवाज़ बंद है — “कॉल” की आवाज़ चालू करें'],
    fullScreen: ['लॉक स्क्रीन पर पूरा दिखना', 'बंद है — “फ़ुल स्क्रीन सूचना” की इजाज़त दें'],
    silent: ['फ़ोन की घंटी की आवाज़', 'फ़ोन साइलेंट पर है या घंटी की आवाज़ शून्य है'],
    battery: ['बैटरी की बचत', 'फ़ोन ऐप को सुला सकता है — सूची में Fatanpur Bazaar को “Don’t optimise / Unrestricted” करें'],
  } as Record<string, [string, string]>,
  maker: (m: string): string => `${m} फ़ोन में एक काम और: Settings → Apps → Fatanpur Bazaar → Autostart चालू करें, और “Show on Lock screen” भी।`,
  makerOpen: 'ऐप की सेटिंग खोलें',
  tryIt: 'जाँच करें',
  tryHow: 'बटन दबाएँ और फ़ोन तुरंत लॉक कर दें। कुछ सेकंड में घंटी बजनी चाहिए।',
  here: '1. सिर्फ़ यह फ़ोन',
  server: '2. इंटरनेट से (असली रास्ता)',
  order: 'ऑर्डर की घंटी',
  call: 'कॉल की घंटी',
  wait: (s: number): string => `अब फ़ोन लॉक करें — ${s} सेकंड में घंटी बजेगी।`,
  noSetup: 'सर्वर पर अभी Firebase की चाबी नहीं है — एडमिन पैनल → Settings → Integrations में भरें।',
  noPhone: 'यह फ़ोन सर्वर पर दर्ज नहीं है — ऊपर “सूचनाएँ” चालू करें, फिर ऐप बंद करके दोबारा खोलें।',
  serverSaid: (e: string): string => (e === 'SERVER' ? 'सर्वर सूचना नहीं भेज पाया — एडमिन को बताएँ।' : `Google ने मना किया: ${e}`),
  failed: 'जाँच नहीं हो पाई',
  old: 'यह ऐप पुराना है — नया ऐप डालें, तब घंटी की जाँच होगी।',
};
export type RingWords = typeof hi;
const en: RingWords = {
  title: 'Notifications and ringing',
  menu: 'Check notifications and ringing',
  ok: 'OK',
  see: 'Open',
  later: 'Not now',
  busy: 'I am busy',
  good: 'Everything is fine on this phone.',
  bad: 'This phone will not ring — fix the red line below.',
  weak: 'It will ring; fix the lines below too and it will ring every time.',
  fix: 'Fix',
  on: 'On',
  askCustomer: 'Shall this phone tell you where your order is?',
  yes: 'Yes',
  customerMenu: 'Notifications: what comes, what does not',
  customerOn: 'Notifications are on. News of orders and calls comes to this phone.',
  customerOff: 'Notifications are off. One button switches them on, if you want them.',
  customerFix: 'Switch notifications on',
  rows: {
    allowed: ['Notifications', 'Off — neither orders nor calls will show'],
    orders: ['Ring for new orders', 'Silent — switch on the sound of “नए ऑर्डर”'],
    calls: ['Ring for calls', 'Silent — switch on the sound of “कॉल”'],
    fullScreen: ['Full page on the lock screen', 'Off — allow “full screen notifications”'],
    silent: ['The phone’s ring volume', 'The phone is on silent or its ring volume is zero'],
    battery: ['Battery saving', 'The phone may put the app to sleep — set Fatanpur Bazaar to “Don’t optimise / Unrestricted”'],
  },
  maker: (m) => `One more thing on ${m} phones: Settings → Apps → Fatanpur Bazaar → switch on Autostart, and “Show on Lock screen”.`,
  makerOpen: 'Open the app’s settings',
  tryIt: 'Test',
  tryHow: 'Press a button and lock the phone at once. It should ring within seconds.',
  here: '1. This phone alone',
  server: '2. Through the internet (the real way)',
  order: 'Order ring',
  call: 'Call ring',
  wait: (s) => `Lock the phone now — it rings in ${s} seconds.`,
  noSetup: 'The server has no Firebase key yet — fill it in Settings → Integrations.',
  noPhone: 'The server does not know this phone — switch notifications on above, then close and open the app.',
  serverSaid: (e) => (e === 'SERVER' ? 'The server could not send it — tell the admin.' : `Google refused: ${e}`),
  failed: 'The test did not work',
  old: 'This app is too old to check — install the new one.',
};
export const ringWords = { hi, en };

/** staff read English, everybody else the language of the app */
export function useRingWords(): RingWords {
  const { user } = useAuth();
  const { lang, staffLang } = useLang();
  if (user?.role === 'ADMIN' || user?.role === 'SUPERVISOR') return en;
  const own = !user || user.role === 'CUSTOMER' ? lang : staffLang; // a partner's panel has its own हिं/EN switch
  return own === 'en' ? en : hi;
}
