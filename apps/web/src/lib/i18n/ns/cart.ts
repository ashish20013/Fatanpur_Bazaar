import type { Widen } from '../widen';

const hi = {
  title: 'कार्ट',
  empty: 'कार्ट खाली है — ताज़ी सब्ज़ी देखें',
  emptyCta: 'सब्ज़ी देखें',
  items: (n: number): string => `${n} सामान`,
  view: 'देखें',
  checkout: 'ऑर्डर करें',
  remove: 'हटाएं',
  itemsTotal: 'सामान का कुल',
  deliveryFee: 'डिलीवरी',
  visiting: 'विज़िटिंग चार्ज',
  discount: 'छूट',
  wallet: 'वॉलेट से',
  grandTotal: 'कुल देना है',
  free: 'मुफ़्त',
  minOrder: (amt: string): string => `कम से कम ऑर्डर ₹${amt} का`,
  freeAbove: (amt: string): string => `₹${amt} से ऊपर डिलीवरी मुफ़्त`,
  warn: {
    PRICE_CHANGED: 'दाम बदल गया है',
    STOCK_LOW: 'स्टॉक कम है',
    UNAVAILABLE: 'अभी उपलब्ध नहीं',
    VERTICAL_OFF: 'यह श्रेणी अभी बंद है',
  },
};

const en: Widen<typeof hi> = {
  title: 'Cart',
  empty: 'Your cart is empty — see fresh vegetables',
  emptyCta: 'See vegetables',
  items: (n: number): string => `${n} items`,
  view: 'View',
  checkout: 'Place order',
  remove: 'Remove',
  itemsTotal: 'Items total',
  deliveryFee: 'Delivery',
  visiting: 'Visiting charge',
  discount: 'Discount',
  wallet: 'From wallet',
  grandTotal: 'To pay',
  free: 'Free',
  minOrder: (amt: string): string => `Minimum order ₹${amt}`,
  freeAbove: (amt: string): string => `Free delivery above ₹${amt}`,
  warn: {
    PRICE_CHANGED: 'Price changed',
    STOCK_LOW: 'Low stock',
    UNAVAILABLE: 'Not available now',
    VERTICAL_OFF: 'This category is currently closed',
  },
};

export const cart = { hi, en };
