import type { Widen } from '../widen';

const hi = {
  paidCta: 'मैंने भुगतान कर दिया',
  paidHint: 'ऊपर से भुगतान करने के बाद ही दबाएं',
  confirming: 'पक्का किया जा रहा है…',
  confirmed: 'भुगतान दर्ज हो गया — आपका ऑर्डर पक्का है',
  utrOptional: 'UTR नंबर है? (ज़रूरी नहीं — जाँच जल्दी हो जाती है)',
  upiTitle: 'UPI से भुगतान',
  payTo: 'भुगतान इन्हें करें',
  amount: 'रकम',
  openApp: 'UPI ऐप खोलें',
  scan: 'QR स्कैन करें',
  copyVpa: 'UPI ID कॉपी करें',
  copied: 'कॉपी हो गया',
  afterPay: 'भुगतान के बाद UTR नंबर डालें',
  utr: 'UTR / रेफरेंस नंबर',
  submit: 'भेजें',
  claimed: 'धन्यवाद — भुगतान की जाँच हो रही है',
  verified: 'भुगतान मिल गया',
};

const en: Widen<typeof hi> = {
  paidCta: 'I have paid',
  paidHint: 'Tap this only after paying above',
  confirming: 'Confirming…',
  confirmed: 'Payment recorded — your order is confirmed',
  utrOptional: 'Have the UTR number? (optional — it just makes checking quicker)',
  upiTitle: 'Pay with UPI',
  payTo: 'Pay to',
  amount: 'Amount',
  openApp: 'Open UPI app',
  scan: 'Scan the QR',
  copyVpa: 'Copy UPI ID',
  copied: 'Copied',
  afterPay: 'Enter the UTR number after paying',
  utr: 'UTR / reference number',
  submit: 'Submit',
  claimed: 'Thank you — we are verifying your payment',
  verified: 'Payment received',
};

export const payment = { hi, en };
