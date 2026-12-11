import type { Widen } from '../widen';

const hi = {
  loading: 'लोड हो रहा है…',
  retry: 'दोबारा कोशिश करें',
  error: 'कुछ गड़बड़ हो गई',
  close: 'बंद करें',
  back: 'वापस',
  next: 'आगे',
  save: 'सहेजें',
  saving: 'सहेजा जा रहा है…',
  cancel: 'रद्द करें',
  confirm: 'हाँ, पक्का',
  yes: 'हाँ',
  no: 'नहीं',
  all: 'सब',
  more: 'और देखें',
  rupees: (amt: string | number): string => `₹${amt}`,
  call: 'फ़ोन करें',
  whatsapp: 'WhatsApp',
  required: 'यह ज़रूरी है',
  optional: 'वैकल्पिक',
  page: 'पेज',
};

const en: Widen<typeof hi> = {
  loading: 'Loading…',
  retry: 'Try again',
  error: 'Something went wrong',
  close: 'Close',
  back: 'Back',
  next: 'Next',
  save: 'Save',
  saving: 'Saving…',
  cancel: 'Cancel',
  confirm: 'Yes, confirm',
  yes: 'Yes',
  no: 'No',
  all: 'All',
  more: 'See more',
  rupees: (amt: string | number): string => `₹${amt}`,
  call: 'Call',
  whatsapp: 'WhatsApp',
  required: 'This is required',
  optional: 'Optional',
  page: 'Page',
};

export const common = { hi, en };
