import type { Widen } from '../widen';

const hi = {
  title: 'आपका सामान आ रहा है',
  phase1: 'पहले 30 मिनट',
  shut: 'अभी दुकान बंद है',
  shutSub: (at: string): string => `दुकान खुलने का समय: ${at}। उसके बाद आपका सामान निकलेगा।`,
  phase2: 'बस थोड़ी देर और',
  left: 'मिनट बाकी',
  late: 'थोड़ी देरी हो रही है — हम रास्ते में हैं। चिंता हो तो फ़ोन करें।',
  delivered: 'सफलतापूर्वक डिलीवर हो गया',
  deliveredSub: 'फतनपुर बाज़ार से खरीदारी के लिए धन्यवाद!',
  waitingPay: 'भुगतान की पुष्टि होते ही टाइमर शुरू होगा',
  cancelled: 'यह ऑर्डर रद्द हो गया',
  callShop: 'दुकान को फ़ोन करें',
};

const en: Widen<typeof hi> = {
  title: 'Your order is on its way',
  phase1: 'First 30 minutes',
  shut: 'The shop is closed now',
  shutSub: (at: string): string => `It opens on ${at}. Your goods leave after that.`,
  phase2: 'Just a little longer',
  left: 'min left',
  late: 'Running a little late — we are on the way. Call us if you are worried.',
  delivered: 'Delivered successfully',
  deliveredSub: 'Thank you for shopping with Fatanpur Bazaar!',
  waitingPay: 'The timer starts once your payment is confirmed',
  cancelled: 'This order was cancelled',
  callShop: 'Call the shop',
};

export const timer = { hi, en };
