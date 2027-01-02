import { Role } from './enums';

/**
 * C292 — one mobile number, several kinds of work. `users.role` is the main one (the highest here); the others live in
 * `user_roles`. Everybody is a customer as well, so CUSTOMER is never listed next to another role.
 *
 * A request works in ONE role at a time: the panel that is open names it in ROLE_HEADER, and the server takes it only
 * if this person really holds it. So the admin's rights do not travel with him on his delivery round.
 */
export const ROLE_HEADER = 'x-fb-role';

const RANK: readonly Role[] = [Role.ADMIN, Role.SUPERVISOR, Role.DELIVERY_BOY, Role.SELLER, Role.DOCTOR, Role.WORKER];

/** Highest first, no repeats, CUSTOMER only when there is nothing else. */
export function sortRoles(roles: readonly Role[]): Role[] {
  const held = RANK.filter((r) => roles.includes(r));
  return held.length ? held : [Role.CUSTOMER];
}

/** What the Global Admin switches on and off for a person. The last four stand on papers somebody has to check first. */
export const WORKS = ['ADMIN', 'SUPERVISOR', 'DELIVERY_BOY', 'SELLER', 'WORKER', 'DOCTOR', 'MED_STORE', 'LAB', 'HOSPITAL', 'CSC'] as const;
export type Work = (typeof WORKS)[number];

/** ON = works now · OFF = can be given · WAITING = his form is under review · FORM = his form and papers are needed first */
export type WorkState = 'ON' | 'OFF' | 'WAITING' | 'FORM';

export interface PersonWorks {
  id: number;
  name: string | null;
  phone: string;
  isOwner: boolean;
  isActive: boolean;
  works: { work: Work; state: WorkState }[];
}

/** Where a waiting form is decided. */
export const WORK_REVIEW: Partial<Record<Work, string>> = { DOCTOR: '/admin/partners', MED_STORE: '/admin/partners', LAB: '/admin/partners', HOSPITAL: '/admin/partners', CSC: '/admin/board' };

const hi = {
  menu: 'भूमिकाएँ (Roles)',
  lead: 'एक ही नंबर को कई काम दे सकते हैं। बदलाव इसी पल लागू होता है। हर व्यक्ति ग्राहक तो रहता ही है।',
  search: 'नाम या मोबाइल नंबर',
  find: 'खोजें',
  none: 'कोई नहीं मिला। नया नंबर हो तो वह व्यक्ति पहले एक बार OTP से लॉगिन करे।',
  customer: 'ग्राहक',
  owner: 'मुख्य एडमिन',
  blocked: 'खाता बंद है',
  on: 'चालू',
  give: 'दें',
  take: 'हटाएँ',
  waiting: 'फ़ॉर्म जाँच में है',
  review: 'फ़ॉर्म देखें',
  form: 'पहले इनका फ़ॉर्म और काग़ज़ चाहिए। ये ऐप या वेबसाइट के "जुड़ें" पन्ने से भरें, फिर आप मंज़ूर करें।',
  reason: 'वजह (रिकॉर्ड में रहेगी)',
  confirmGive: (who: string, what: string): string => `${who} को "${what}" का काम देना है?`,
  confirmTake: (who: string, what: string): string => `${who} से "${what}" का काम हटाना है? जो काम शुरू नहीं हुआ वह दूसरों को चला जाएगा।`,
  cancel: 'रहने दें',
  saved: 'हो गया।',
  /** the person's own switch between his kinds of work */
  switchTitle: 'किस काम में जाना है?',
  switchNow: 'अभी खुला है',
  switchTo: 'काम बदलें',
  haveNow: 'अभी आपके काम',
  works: {
    ADMIN: 'एडमिन', SUPERVISOR: 'सुपरवाइज़र', DELIVERY_BOY: 'डिलीवरी बॉय / राइडर', SELLER: 'दुकानदार', WORKER: 'मिस्त्री / मज़दूर',
    DOCTOR: 'डॉक्टर', MED_STORE: 'मेडिकल स्टोर', LAB: 'जाँच केंद्र', HOSPITAL: 'अस्पताल', CSC: 'CSC केंद्र',
  } as Record<Work, string>,
};
type RoleWords = typeof hi;
const en: RoleWords = {
  menu: 'Roles',
  lead: 'One number can have several kinds of work. A change takes hold at once. Everybody stays a customer as well.',
  search: 'Name or mobile number',
  find: 'Search',
  none: 'Nobody found. A new number has to log in once with OTP first.',
  customer: 'Customer',
  owner: 'Main admin',
  blocked: 'Account is blocked',
  on: 'On',
  give: 'Give',
  take: 'Remove',
  waiting: 'Form under review',
  review: 'Open the form',
  form: 'Their form and papers are needed first. They fill it on the "Join" page of the app or website, then you approve it.',
  reason: 'Reason (kept in the record)',
  confirmGive: (who, what) => `Give ${who} the role "${what}"?`,
  confirmTake: (who, what) => `Remove "${what}" from ${who}? Work not yet started goes to others.`,
  cancel: 'Cancel',
  saved: 'Done.',
  switchTitle: 'Which work do you want to open?',
  switchNow: 'Open now',
  switchTo: 'Change work',
  haveNow: 'Your work now',
  works: {
    ADMIN: 'Admin', SUPERVISOR: 'Supervisor', DELIVERY_BOY: 'Delivery boy / rider', SELLER: 'Seller', WORKER: 'Worker',
    DOCTOR: 'Doctor', MED_STORE: 'Medical store', LAB: 'Test centre', HOSPITAL: 'Hospital', CSC: 'CSC centre',
  },
};
export const roleWords = { hi, en };
