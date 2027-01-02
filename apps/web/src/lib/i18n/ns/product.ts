import type { Widen } from '../widen';

const hi = {
  addToCart: 'कार्ट में डालें',
  inCart: 'कार्ट में है',
  outOfStock: 'अभी उपलब्ध नहीं',
  notifyMe: 'आने पर बताएं',
  notifyDone: 'ठीक है — सामान आते ही आपको बता देंगे',
  alternatives: 'ये भी देखें',
  from: (s: string): string => `${s} से`,
  // P3b — card buttons (packs A36, "पूछताछ करें" MASTER §6)
  morePacks: (n: number): string => `+${n} पैक`,
  ask: 'पूछताछ करें',
  off: (p: number): string => `${p}% छूट`,
  rxRequired: 'डॉक्टर की पर्ची ज़रूरी',
  unit: 'मात्रा',
  perOrderMax: (n: number): string => `एक ऑर्डर में ज़्यादा से ज़्यादा ${n}`,
  description: 'जानकारी',
  weighed: 'तौल के हिसाब से — कम निकले तो बिल अपने आप कम होगा',
  rxBlock: 'डॉक्टर की पर्ची ज़रूरी है — ऑर्डर करते समय पर्ची की फ़ोटो अपलोड करें, तभी दवा भेजी जाएगी।',
  rxHint: 'डॉक्टर की पर्ची साफ़ दिखे — दवाई का नाम और डॉक्टर के दस्तख़त पढ़े जा सकें।',
};

const en: Widen<typeof hi> = {
  addToCart: 'Add to cart',
  inCart: 'In cart',
  outOfStock: 'Out of stock',
  notifyMe: 'Notify me',
  notifyDone: 'Done — we will tell you when it is back',
  alternatives: 'You may also like',
  from: (s: string): string => `from ${s}`,
  morePacks: (n: number): string => `+${n} pack${n > 1 ? 's' : ''}`,
  ask: 'Ask about it',
  off: (p: number): string => `${p}% off`,
  rxRequired: "Doctor's prescription required",
  unit: 'Quantity',
  perOrderMax: (n: number): string => `Maximum ${n} per order`,
  description: 'Details',
  weighed: 'Sold by weight — if it weighs less, your bill is reduced',
  rxBlock:
    'A doctor\u2019s prescription is required — upload a photo of it while ordering; the medicine is sent only after that.',
  rxHint:
    'Make sure the prescription is readable — the medicine name and the doctor\u2019s signature must be clear.',
};

export const product = { hi, en };
