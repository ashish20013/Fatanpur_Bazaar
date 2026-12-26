import type { Widen } from '../widen';

const hi = {
  guardian: 'पिता / पति / अभिभावक का नाम',
  guardianHint: '',
  altPhone: 'दूसरा मोबाइल नंबर',
  altPhoneHint: 'पहला न लगे तो इस पर फ़ोन करेंगे',
  directions: 'आने का रास्ता',
  note: 'डिलीवरी वाले के लिए कोई बात',
  noteHint: '',
  receiver: 'सामान लेने वाले का नाम',
  step1: 'गाँव',
  step3: 'संपर्क',
  required: (f: string): string => `${f} लिखना ज़रूरी है`,
  phoneWrong: 'मोबाइल नंबर 10 अंकों का होना चाहिए',
  saveAndUse: 'यह पता सहेजें',
  deliverHere: 'यहीं डिलीवर करें',
  villageHint: 'हम इन्हीं जगहों पर सामान पहुँचाते हैं — अपनी जगह चुनें।',
  districtFixed: 'तय',
};

const en: Widen<typeof hi> = {
  guardian: 'Father / husband / guardian name',
  guardianHint: '',
  altPhone: 'Alternate mobile',
  altPhoneHint: 'We call this if the first number is unreachable',
  directions: 'How to reach',
  note: 'Note for the delivery partner',
  noteHint: '',
  receiver: 'Receiver’s name',
  step1: 'Village',
  step3: 'Contact',
  required: (f: string): string => `${f} is required`,
  phoneWrong: 'Mobile number must be 10 digits',
  saveAndUse: 'Save this address',
  deliverHere: 'Deliver here',
  villageHint: 'We deliver to these places only — pick yours.',
  districtFixed: 'fixed',
};

export const addr2 = { hi, en };
