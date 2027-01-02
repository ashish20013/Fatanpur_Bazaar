import type { Role, UserStatus } from './enums';

/** Blocking and removing any account from the panel (C267). */

/** What keeps an account from being removed: work under way, or money that has to reach its owner first. */
export const ACCOUNT_HOLDS = {
  ORDERS: { hi: 'ऑर्डर चल रहा है', en: 'Has a running order' },
  BIG_ORDER: { hi: 'बड़ा ऑर्डर (भुगतान हो चुका) बाकी है', en: 'Has a paid big order to deliver' },
  BIG_ORDER_REFUND: { hi: 'बड़े ऑर्डर का पैसा लौटाना बाकी है', en: 'Big-order refund still to be sent' },
  RIDE: { hi: 'सवारी चल रही है', en: 'Has a running ride' },
  MEDICINE: { hi: 'दवा का ऑर्डर चल रहा है', en: 'Has a running medicine order' },
  TEST: { hi: 'जाँच की बुकिंग चल रही है', en: 'Has a running test booking' },
  DEAL: { hi: 'पक्की बुकिंग बाकी है', en: 'Has a confirmed booking' },
  CONSULTATION: { hi: 'डॉक्टर का परामर्श बुक है', en: 'Has a booked consultation' },
  PLAN: { hi: 'प्लान चल रहा है या उसका पैसा लौटाना बाकी है', en: 'Has a running plan or a plan refund due' },
  WITHDRAWAL: { hi: 'वॉलेट का पैसा बैंक में भेजना बाकी है', en: 'Wallet withdrawal still to be sent' },
  WALLET: { hi: 'वॉलेट में पैसा बचा है', en: 'Money left in the wallet' },
  PARCEL: { hi: 'ग्राहक का सामान इनके पास है', en: 'Has a customer’s parcel in hand' },
  CASH: { hi: 'COD का नकद जमा करना बाकी है', en: 'COD cash still to be handed in' },
  SHOP_ORDER: { hi: 'दुकान का ऑर्डर बाकी है', en: 'Shop orders still open' },
  SHOP_MONEY: { hi: 'दुकान का भुगतान भेजना बाकी है', en: 'Shop payout still to be sent' },
  PATIENT: { hi: 'मरीज़ का परामर्श बुक है', en: 'Patients have booked consultations' },
  JOB: { hi: 'शुरू किया हुआ काम बाकी है', en: 'Has a started job' },
} as const;
export type AccountHold = keyof typeof ACCOUNT_HOLDS;

export interface PersonRow {
  id: number;
  name: string | null;
  phone: string;
  /** the address that opens the account; `emailProved` once its owner has used it */
  email: string | null;
  emailProved: boolean;
  role: Role;
  status: UserStatus;
  isOwner: boolean;
  joinedAt: string;
  lastLoginAt: string | null;
  deliveredOrders: number;
  blockedAt: string | null;
  blockedBy: string | null;
  blockReason: string | null;
  /** asked for, and waiting until nothing is open */
  removalAskedAt: string | null;
  /** what this admin may do to this person */
  canBlock: boolean;
  canRemove: boolean;
  canLinkEmail: boolean;
}

export interface AccountActionResult {
  status: UserStatus;
  /** work handed back to others */
  handedBack: number;
  /** what the admin still has to settle */
  holds: AccountHold[];
}

export interface BlockedNumber {
  id: number;
  hint: string;
  reason: string | null;
  blockedAt: string;
  by: string | null;
}

const ROLE_HI: Record<Role, string> = { CUSTOMER: 'ग्राहक', ADMIN: 'एडमिन', SUPERVISOR: 'सुपरवाइज़र', DELIVERY_BOY: 'राइडर', SELLER: 'दुकानदार', WORKER: 'कारीगर', DOCTOR: 'डॉक्टर' };
const ROLE_EN: Record<Role, string> = { CUSTOMER: 'Customer', ADMIN: 'Admin', SUPERVISOR: 'Supervisor', DELIVERY_BOY: 'Rider', SELLER: 'Shop owner', WORKER: 'Worker', DOCTOR: 'Doctor' };

const peopleHi = {
  title: 'सभी लोग',
  search: 'नाम, मोबाइल नंबर या ईमेल',
  find: 'खोजें',
  everyone: 'सभी',
  status: { ALL: 'चालू और बंद', ACTIVE: 'चालू', DISABLED: 'बंद', DELETED: 'हटाया गया' } as Record<UserStatus | 'ALL', string>,
  roleLabel: 'कौन',
  statusLabel: 'हालत',
  roles: ROLE_HI,
  owner: 'मुख्य एडमिन',
  joined: 'जुड़े',
  lastLogin: 'पिछला लॉगिन',
  never: 'कभी नहीं',
  orders: (n: number): string => `${n} ऑर्डर पूरे`,
  none: 'कोई नहीं मिला।',
  more: 'और दिखाएँ',
  block: 'बंद करें',
  unblock: 'चालू करें',
  remove: 'हमेशा के लिए हटाएँ',
  cancel: 'रहने दें',
  reason: 'वजह (रिकॉर्ड में रहेगी)',
  blockNote: 'इसी पल हर फ़ोन और कंप्यूटर से बाहर हो जाएंगे और दोबारा लॉगिन नहीं कर पाएंगे। जो काम शुरू नहीं हुआ, वह दूसरों को चला जाएगा। दुकान हो तो वह भी बंद रहेगी।',
  removeNote: 'नाम, नंबर, पता, चैट और फ़ोटो मिट जाएंगे और वापस नहीं आएंगे। ऑर्डर, भुगतान और काग़ज़ का रिकॉर्ड कानून के लिए बिना नाम के रहता है।',
  blockNumber: 'यह नंबर और ईमेल दोबारा खाता न बना सके',
  blockedBy: (who: string, when: string): string => `${who} ने ${when} को बंद किया`,
  waiting: 'हटाना बाकी — नीचे लिखा काम पूरा होते ही अपने-आप हट जाएंगे',
  done: { DISABLED: 'खाता बंद हो गया।', ACTIVE: 'खाता फिर से चालू है।', DELETED: 'खाता हटा दिया गया।' } as Record<UserStatus, string>,
  handedBack: (n: number): string => `${n} काम दूसरों को भेज दिया।`,
  holds: 'अभी बाकी है',
  numbers: 'रोके हुए नंबर',
  numbersNone: 'कोई नंबर रोका हुआ नहीं है।',
  free: 'रोक हटाएँ',
  noPhone: 'मोबाइल नंबर नहीं है',
  email: 'लॉगिन वाली ईमेल',
  emailAdd: 'ईमेल जोड़ें',
  emailChange: 'ईमेल बदलें',
  emailRemove: 'ईमेल हटाएँ',
  emailSave: 'जोड़ें',
  emailNote: 'इस ईमेल पर आया कोड डालकर इसी खाते में लॉगिन होगा। ग्राहक से पूछकर, ठीक-ठीक लिखें। उन्हें सूचना भी जाएगी।',
  emailWaiting: 'अभी इस्तेमाल नहीं हुई',
  emailSaved: 'ईमेल जुड़ गई।',
  emailGone: 'ईमेल हट गई।',
};
type PeopleWords = typeof peopleHi;
const peopleEn: PeopleWords = {
  title: 'People',
  search: 'Name, mobile number or email',
  find: 'Search',
  everyone: 'Everybody',
  status: { ALL: 'Active and blocked', ACTIVE: 'Active', DISABLED: 'Blocked', DELETED: 'Removed' },
  roleLabel: 'Who',
  statusLabel: 'Status',
  roles: ROLE_EN,
  owner: 'Main admin',
  joined: 'Joined',
  lastLogin: 'Last login',
  never: 'Never',
  orders: (n) => `${n} orders delivered`,
  none: 'Nobody found.',
  more: 'Show more',
  block: 'Block',
  unblock: 'Unblock',
  remove: 'Remove for good',
  cancel: 'Cancel',
  reason: 'Reason (kept in the record)',
  blockNote: 'They are logged out of every phone and computer at once and cannot log in again. Work not yet started goes to others. Their shop closes too.',
  removeNote: 'Name, number, address, chats and photos are erased and cannot be brought back. Orders, payments and papers stay without the name, as the law asks.',
  blockNumber: 'Do not let this number or email open an account again',
  blockedBy: (who, when) => `Blocked by ${who} on ${when}`,
  waiting: 'Removal is waiting: the account goes by itself once the work below is finished',
  done: { DISABLED: 'The account is blocked.', ACTIVE: 'The account is active again.', DELETED: 'The account is removed.' },
  handedBack: (n) => `${n} ${n === 1 ? 'job' : 'jobs'} passed to others.`,
  holds: 'Still open',
  numbers: 'Blocked numbers',
  numbersNone: 'No number is blocked.',
  free: 'Unblock number',
  noPhone: 'no mobile number',
  email: 'Login email',
  emailAdd: 'Add email',
  emailChange: 'Change email',
  emailRemove: 'Remove email',
  emailSave: 'Add',
  emailNote: 'A code sent to this address will open this account. Ask the person and type it exactly. They are told about it.',
  emailWaiting: 'not used yet',
  emailSaved: 'The email is added.',
  emailGone: 'The email is removed.',
};
export const peopleWords = { hi: peopleHi, en: peopleEn };

const lockHi = {
  title: 'दूसरा ताला',
  lead: 'OTP के बाद एक कोड और, जो सिर्फ़ आपके फ़ोन की ऐप बनाती है। कोई आपका SIM या OTP ले भी ले, पैनल नहीं खुलेगा।',
  on: 'चालू है',
  off: 'बंद है',
  mustHave: 'मुख्य एडमिन ने इसे आपके पद के लिए ज़रूरी किया है।',
  start: 'चालू करें',
  steps: ['अपने फ़ोन में Google Authenticator (या कोई भी authenticator ऐप) खोलें', 'ऐप में + दबाकर यह QR कोड स्कैन करें', 'ऐप में दिख रहे 6 अंक नीचे लिखें'],
  openApp: 'authenticator ऐप में जोड़ें',
  byHand: 'स्कैन न हो तो यह कोड ऐप में हाथ से लिखें',
  code: '6 अंकों का कोड',
  codeOrPaper: 'ऐप का कोड, या काग़ज़ वाला कोड',
  ask: 'authenticator ऐप खोलें और 6 अंकों का कोड लिखें।',
  lost: 'फ़ोन पास नहीं है? अपने बचे हुए काग़ज़ वाले कोड में से एक लिखें।',
  confirm: 'पक्का करें',
  open: 'पैनल खोलें',
  paper: 'काग़ज़ वाले कोड',
  paperNote: 'इन्हें अभी लिख लें या छाप लें। फ़ोन खो जाए तो हर कोड एक बार काम करेगा। ये दोबारा नहीं दिखेंगे।',
  paperKept: 'मैंने लिख लिए',
  paperLeft: (n: number): string => `${n} काग़ज़ वाले कोड बचे हैं`,
  newPaper: 'नए काग़ज़ वाले कोड बनाएँ',
  turnOff: 'दूसरा ताला हटाएँ',
  reset: 'दूसरा ताला हटाएँ (फ़ोन खो गया)',
};
type LockWords = typeof lockHi;
const lockEn: LockWords = {
  title: 'Second lock',
  lead: 'After the OTP, one more code that only the app on your phone makes. Even with your SIM or OTP, nobody else can open the panel.',
  on: 'On',
  off: 'Off',
  mustHave: 'The main admin has made this compulsory for your role.',
  start: 'Turn on',
  steps: ['Open Google Authenticator (or any authenticator app) on your phone', 'Press + in the app and scan this QR code', 'Type the 6 digits the app shows'],
  openApp: 'Add to the authenticator app',
  byHand: 'Cannot scan? Type this code into the app',
  code: '6-digit code',
  codeOrPaper: 'Code from the app, or a paper code',
  ask: 'Open your authenticator app and type the 6-digit code.',
  lost: 'Phone not with you? Type one of your unused paper codes.',
  confirm: 'Confirm',
  open: 'Open the panel',
  paper: 'Paper codes',
  paperNote: 'Write these down or print them now. If you lose your phone, each works once. They are not shown again.',
  paperKept: 'I have written them down',
  paperLeft: (n) => `${n} paper codes left`,
  newPaper: 'Make new paper codes',
  turnOff: 'Turn the second lock off',
  reset: 'Remove second lock (lost phone)',
};
export const lockWords = { hi: lockHi, en: lockEn };
