import type { Widen } from '../widen';

const hi = {
  itemOpensAt: (t: string): string => `अभी दुकान बंद है — ${t} बजे खुलेगी, तब आएगा`,
  codOffBecause: 'कैश ऑन डिलीवरी अभी नहीं',
  closedNow: (t: string): string =>
    `अभी दुकान बंद है — ऑर्डर ले लिया जाएगा और आपका सामान सुबह ${t} तक पहुँच जाएगा।`,
  title: 'ऑर्डर पक्का करें',
  address: 'पता',
  addAddress: '+ नया पता जोड़ें',
  notServiceable: 'यहाँ डिलीवरी नहीं',
  payment: 'भुगतान',
  cod: 'कैश ऑन डिलीवरी',
  codHint: 'सामान मिलने पर नकद',
  upi: 'UPI से भुगतान',
  upiHint: 'GPay / PhonePe / Paytm',
  coupon: 'कूपन',
  couponPlaceholder: 'कूपन कोड',
  apply: 'लगाएं',
  applied: (c: string): string => `कूपन ${c} लगा दिया`,
  note: 'कोई बात कहनी है? (जैसे: दोपहर बाद भेजें)',
  place: 'ऑर्डर करें',
  placing: 'ऑर्डर बन रहा है…',
  eta: (mins: number): string => `लगभग ${mins} मिनट में`,
  rxNeeded: 'इस ऑर्डर के लिए डॉक्टर की पर्ची चाहिए',
  rxUpload: 'पर्ची अपलोड करें',
  storeClosed: 'दुकान अभी बंद है',
};

const en: Widen<typeof hi> = {
  itemOpensAt: (t: string): string => `Shop closed now — opens at ${t}, comes then`,
  codOffBecause: 'Cash on delivery not available now',
  closedNow: (t: string): string =>
    `The shop is closed right now — we will still take your order, and it will reach you by ${t} in the morning.`,
  title: 'Confirm your order',
  address: 'Address',
  addAddress: '+ Add a new address',
  notServiceable: 'No delivery here',
  payment: 'Payment',
  cod: 'Cash on delivery',
  codHint: 'Pay cash when you get the goods',
  upi: 'Pay with UPI',
  upiHint: 'GPay / PhonePe / Paytm',
  coupon: 'Coupon',
  couponPlaceholder: 'Coupon code',
  apply: 'Apply',
  applied: (c: string): string => `Coupon ${c} applied`,
  note: 'Anything to tell us? (e.g. deliver after noon)',
  place: 'Place order',
  placing: 'Placing your order…',
  eta: (mins: number): string => `in about ${mins} minutes`,
  rxNeeded: "This order needs a doctor's prescription",
  rxUpload: 'Upload prescription',
  storeClosed: 'The shop is closed right now',
};

export const checkout = { hi, en };
