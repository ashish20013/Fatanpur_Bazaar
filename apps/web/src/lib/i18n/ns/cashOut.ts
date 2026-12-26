import type { Widen } from '../widen';

/** v2 P13 (C181 — wallet money to the bank). The website (ns/cashOut.ts) and the app (i18n/cashOut.ts) have the same words. */
const hi = {
  title: 'पैसा बैंक में मंगाएँ',
  lead: (a: string) => `${a} तक बैंक या UPI में मंगा सकते हैं। हमारी टीम 12–24 घंटे में भेजती है।`,
  bonus: 'इनाम और कैशबैक के पैसे सिर्फ़ ख़रीदारी में चलते हैं।',
  open: 'पैसा बैंक में मंगाएँ',
  amount: 'कितना मंगाना है (₹)',
  bank: 'बैंक खाता',
  upi: 'UPI',
  holder: 'खाते में नाम',
  account: 'खाता नंबर',
  again: 'खाता नंबर दोबारा',
  mismatch: 'दोनों खाता नंबर अलग हैं',
  ifsc: 'IFSC कोड',
  upiId: 'UPI ID',
  send: 'रिक्वेस्ट भेजें',
  close: 'रहने दें',
  held: 'रिक्वेस्ट भेजते ही यह रक़म वॉलेट से अलग रख दी जाती है।',
  sent: 'रिक्वेस्ट भेज दी — पैसा पहुँचते ही सूचना आएगी',
  cancel: 'रिक्वेस्ट वापस लें',
  mine: 'बैंक में मंगाए पैसे',
  status: { REQUESTED: 'भेजना बाकी', PAID: 'भेज दिया', REJECTED: 'नहीं भेजा जा सका — वॉलेट में वापस', CANCELLED: 'वापस ली — वॉलेट में वापस' } as Record<string, string>,
};
type Words = Widen<typeof hi>;
const en: Words = {
  title: 'Get money in your bank',
  lead: (a) => `Up to ${a} can go to your bank or UPI. Our team sends it within 12–24 hours.`,
  bonus: 'Rewards and cashback are for shopping only.',
  open: 'Get money in your bank',
  amount: 'How much (₹)',
  bank: 'Bank account',
  upi: 'UPI',
  holder: 'Name on the account',
  account: 'Account number',
  again: 'Account number again',
  mismatch: 'The two account numbers differ',
  ifsc: 'IFSC code',
  upiId: 'UPI ID',
  send: 'Send request',
  close: 'Leave it',
  held: 'The amount is set aside from your wallet as soon as you ask.',
  sent: 'Request sent — you will be told when the money is on its way',
  cancel: 'Take the request back',
  mine: 'Money asked for',
  status: { REQUESTED: 'To be sent', PAID: 'Sent', REJECTED: 'Could not be sent — back in the wallet', CANCELLED: 'Taken back — in the wallet' },
};
export const cashOut = { hi, en };
