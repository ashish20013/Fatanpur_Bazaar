import type { Widen } from '../widen';

const hi = {
  title: 'माफ़ करें — अभी यहाँ डिलीवरी नहीं',
  body: (km: number | null): string =>
    km === null
      ? 'हम अभी फतनपुर बाज़ार से 6 किमी तक ही सामान पहुँचाते हैं।'
      : `हम अभी फतनपुर बाज़ार से 6 किमी तक ही सामान पहुँचाते हैं। आपका पता लगभग ${km} किमी दूर है।`,
  weServe: 'हम इन जगहों पर डिलीवरी करते हैं:',
  more: (n: number): string => `+${n} और`,
  otherAddress: 'दूसरा पता चुनें',
  leadTitle: 'आपके क्षेत्र में आना चाहते हैं?',
  leadBody: 'अपना नंबर छोड़ें — जब हम वहाँ पहुँचेंगे तो सबसे पहले आपको बताएंगे।',
  leadCta: 'मुझे बताएं',
  leadDone: 'धन्यवाद — आपका नंबर दर्ज हो गया। जैसे ही हम वहाँ पहुँचेंगे, आपको बताएंगे।',
  orCall: (phone: string): string => `या फ़ोन पर ऑर्डर करें: ${phone}`,
};

const en: Widen<typeof hi> = {
  title: 'Sorry — no delivery here yet',
  body: (km: number | null): string =>
    km === null
      ? 'We currently deliver only within 6 km of Fatanpur Bazaar.'
      : `We currently deliver only within 6 km of Fatanpur Bazaar. Your address is about ${km} km away.`,
  weServe: 'We deliver to these places:',
  more: (n: number): string => `+${n} more`,
  otherAddress: 'Choose another address',
  leadTitle: 'Want us in your area?',
  leadBody: 'Leave your number — you will be the first to know when we get there.',
  leadCta: 'Notify me',
  leadDone: 'Thank you — your number is saved. We will tell you as soon as we reach there.',
  orCall: (phone: string): string => `Or order by phone: ${phone}`,
};

export const sorry = { hi, en };
