import type { Widen } from '../widen';

// v2 P4 — online payment pages (server-rendered; the checkout button strings live in ns/checkout)
const hi = {
  failed: 'भुगतान पेज नहीं खुला। इंटरनेट देखें और अपने ऑर्डर से "फिर से भुगतान करें" दबाएं।',
  bad: 'यह भुगतान लिंक ठीक नहीं है। अपने ऑर्डर पेज से फिर से भुगतान करें।',
  seeOrder: 'अपना ऑर्डर देखें',
  backTitle: 'भुगतान का नतीजा',
  backBody: 'अब फतनपुर बाज़ार ऐप पर वापस जाएं — ऑर्डर पेज पर भुगतान की स्थिति दिखेगी।',
  pending: 'ऑनलाइन भुगतान बाकी है',
  checking: 'भुगतान की जाँच हो रही है…',
  paid: 'भुगतान मिल गया ✓',
  payAgain: 'फिर से भुगतान करें',
  checkAgain: 'भुगतान दोबारा जाँचें',
};

const en: Widen<typeof hi> = {
  failed: 'The payment page did not open. Check your internet and tap "Pay again" on your order.',
  bad: 'This payment link is not valid. Pay again from your order page.',
  seeOrder: 'See your order',
  backTitle: 'Payment result',
  backBody: 'Go back to the Fatanpur Bazaar app — the order page will show the payment status.',
  pending: 'Online payment pending',
  checking: 'Checking the payment…',
  paid: 'Payment received ✓',
  payAgain: 'Pay again',
  checkAgain: 'Check payment again',
};

export const pay = { hi, en };
