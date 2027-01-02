/**
 * C301 (owner 31 Dec) — who may write to whom, and who may call whom. The Global Admin sets it for a kind of work, for one
 * category inside it, or for one person's listing; what is empty there comes from the step above, and at the end from here.
 */
export const TALK_SERVICES = ['ORDER_RIDER', 'ORDER_SHOP', 'JOB', 'WORK', 'RIDE', 'LATER_RIDE', 'MED', 'MED_RIDER', 'LAB', 'HOSPITAL', 'DOCTOR', 'LAND'] as const;
export type TalkService = (typeof TALK_SERVICES)[number];

/** Who may begin. The other one can always answer in a chat that has begun; a call is only ever started by these. */
export const TALK_BY = ['BOTH', 'CUSTOMER', 'PARTNER', 'OFF'] as const;
export type TalkBy = (typeof TALK_BY)[number];

/** When customer care sees the talk: only once nobody answered, or from the start. */
export const TALK_WATCH = ['STUCK', 'ALWAYS'] as const;
export type TalkWatch = (typeof TALK_WATCH)[number];

export const TALK_SCOPES = ['ALL', 'CATEGORY', 'LISTING'] as const;
export type TalkScope = (typeof TALK_SCOPES)[number];

export interface TalkRule {
  service: TalkService;
  scope: TalkScope;
  /** category id / vehicle kind, or the partner's user id; '' for ALL */
  refKey: string;
  chat: TalkBy | null;
  call: TalkBy | null;
  watch: TalkWatch | null;
  /** the member of staff who is told and answers; null = everybody in customer care */
  handlerId: number | null;
}
export interface Talk {
  chat: TalkBy;
  call: TalkBy;
  watch: TalkWatch;
  handlerId: number | null;
}

interface Spec {
  hi: string;
  en: string;
  /** the partner's side in one word */
  partnerHi: string;
  partnerEn: string;
  /** what a category of it is; null = it has none */
  category: 'PRODUCT' | 'WORK' | 'VEHICLE' | 'DEPT' | null;
  base: Talk;
  /** a doctor is called on video in his booked time, never by this button */
  noCall?: boolean;
  /** what a patient tells his doctor is not watched by anybody */
  private?: boolean;
}
const talk = (chat: TalkBy, call: TalkBy): Talk => ({ chat, call, watch: 'STUCK', handlerId: null });
export const TALK_SPEC: Record<TalkService, Spec> = {
  ORDER_RIDER: { hi: 'सामान का ऑर्डर: ग्राहक ↔ डिलीवरी बॉय', en: 'Order: customer ↔ delivery boy', partnerHi: 'डिलीवरी बॉय', partnerEn: 'Delivery boy', category: 'PRODUCT', base: talk('BOTH', 'BOTH') },
  ORDER_SHOP: { hi: 'सामान का ऑर्डर: ग्राहक ↔ दुकान', en: 'Order: customer ↔ shop', partnerHi: 'दुकानदार', partnerEn: 'Shop', category: 'PRODUCT', base: talk('OFF', 'OFF') },
  JOB: { hi: 'कारीगर की बुकिंग: ग्राहक ↔ कारीगर', en: 'Worker booking: customer ↔ worker', partnerHi: 'कारीगर', partnerEn: 'Worker', category: 'PRODUCT', base: talk('BOTH', 'BOTH') },
  WORK: { hi: 'मिस्त्री-मज़दूर की सूची: ग्राहक ↔ मिस्त्री', en: 'Services list: customer ↔ worker', partnerHi: 'मिस्त्री', partnerEn: 'Worker', category: 'WORK', base: talk('BOTH', 'BOTH') },
  RIDE: { hi: 'सवारी: ग्राहक ↔ राइडर', en: 'Ride: customer ↔ rider', partnerHi: 'राइडर', partnerEn: 'Rider', category: 'VEHICLE', base: talk('BOTH', 'BOTH') },
  LATER_RIDE: { hi: 'चैट में दाम वाली गाड़ी: ग्राहक ↔ गाड़ी वाला', en: 'Vehicle with a price by chat: customer ↔ owner', partnerHi: 'गाड़ी वाला', partnerEn: 'Vehicle owner', category: 'VEHICLE', base: talk('BOTH', 'BOTH') },
  MED: { hi: 'दवा: ग्राहक ↔ मेडिकल स्टोर', en: 'Medicine: customer ↔ store', partnerHi: 'मेडिकल स्टोर', partnerEn: 'Medical store', category: null, base: talk('BOTH', 'BOTH') },
  MED_RIDER: { hi: 'दवा: ग्राहक ↔ डिलीवरी बॉय', en: 'Medicine: customer ↔ delivery boy', partnerHi: 'डिलीवरी बॉय', partnerEn: 'Delivery boy', category: null, base: talk('BOTH', 'BOTH') },
  LAB: { hi: 'जाँच केंद्र: मरीज़ ↔ केंद्र', en: 'Test centre: patient ↔ centre', partnerHi: 'जाँच केंद्र', partnerEn: 'Test centre', category: null, base: talk('BOTH', 'BOTH') },
  HOSPITAL: { hi: 'अस्पताल: मरीज़ ↔ अस्पताल', en: 'Hospital: patient ↔ hospital', partnerHi: 'अस्पताल', partnerEn: 'Hospital', category: null, base: talk('BOTH', 'BOTH') },
  DOCTOR: { hi: 'डॉक्टर: मरीज़ ↔ डॉक्टर', en: 'Doctor: patient ↔ doctor', partnerHi: 'डॉक्टर', partnerEn: 'Doctor', category: 'DEPT', base: talk('BOTH', 'OFF'), noCall: true, private: true },
  LAND: { hi: 'खेत-ज़मीन: खरीदने वाला ↔ बेचने वाला', en: 'Land: buyer ↔ seller', partnerHi: 'बेचने वाला', partnerEn: 'Seller', category: null, base: talk('BOTH', 'OFF') },
};

const OPEN: Record<TalkBy, number> = { OFF: 0, PARTNER: 1, CUSTOMER: 1, BOTH: 2 };
const wider = (a: TalkBy, b: TalkBy): TalkBy => (a === b ? a : OPEN[a] === 1 && OPEN[b] === 1 ? 'BOTH' : OPEN[a] > OPEN[b] ? a : b);

/** The rule for one talk. An order can hold several categories: what any of them allows is allowed for the whole order. */
export function resolveTalk(rules: readonly TalkRule[], service: TalkService, categories: readonly string[], partner: string | null): Talk {
  const spec = TALK_SPEC[service];
  const mine = rules.filter((r) => r.service === service);
  const all = mine.find((r) => r.scope === 'ALL');
  const person = partner === null ? undefined : mine.find((r) => r.scope === 'LISTING' && r.refKey === partner);
  const cats = mine.filter((r) => r.scope === 'CATEGORY' && categories.includes(r.refKey));
  const by = (k: 'chat' | 'call'): TalkBy => {
    if (person?.[k]) return person[k];
    const above = all?.[k] ?? spec.base[k];
    // a category without a rule of its own keeps the general one
    const set = cats.map((r) => r[k]).filter((v): v is TalkBy => v !== null);
    if (!set.length) return above;
    return (set.length < categories.length ? [...set, above] : set).reduce(wider);
  };
  const order = [person, ...cats, all];
  return {
    chat: by('chat'),
    call: spec.noCall ? 'OFF' : by('call'),
    watch: spec.private ? 'STUCK' : (order.find((r) => r?.watch)?.watch ?? spec.base.watch),
    handlerId: order.find((r) => r?.handlerId)?.handlerId ?? null,
  };
}

export const mayStart = (by: TalkBy, side: 'CUSTOMER' | 'PARTNER'): boolean => by === 'BOTH' || by === side;

/** `GET /chats/can/:what/:ref` — which of the two buttons a page shows. */
export const TALK_WHAT = ['order', 'shop', 'ride', 'deal', 'med', 'med-rider', 'care', 'consult', 'land'] as const;
export type TalkWhat = (typeof TALK_WHAT)[number];
export interface TalkCan {
  chat: boolean;
  call: boolean;
}
export const talkOpenPath = (what: TalkWhat, ref: string): string => (what === 'order' ? `/chats/order/${ref}/rider` : what === 'shop' ? `/chats/shop/${ref}` : `/chats/${what}/${ref}`);

/** Global Admin → "Who talks to whom". */
export interface TalkAdminView {
  rules: TalkRule[];
  categories: Partial<Record<TalkService, { key: string; hi: string; en: string }[]>>;
  /** names of the people who have a rule of their own */
  people: Record<string, string>;
  handlers: { id: number; name: string }[];
}

const hi = {
  menu: 'कौन किससे बात करे',
  lead: 'यहाँ तय करें कि ग्राहक और काम करने वाले ऐप और वेबसाइट में एक-दूसरे को चैट और कॉल कर सकें या नहीं। बदलाव तुरंत लागू होता है और बटन अपने-आप दिखते या हटते हैं।',
  order: 'सबसे पहले उस व्यक्ति का अपना नियम, फिर श्रेणी का, फिर पूरी सेवा का।',
  chat: 'चैट कौन शुरू करे',
  call: 'कॉल कौन करे',
  watch: 'कस्टमर केयर कब देखे',
  handler: 'जवाब न आए तो किसे बताएँ',
  everybody: 'पूरी कस्टमर केयर',
  same: 'ऊपर जैसा',
  by: { BOTH: 'दोनों', CUSTOMER: 'सिर्फ़ ग्राहक', OFF: 'बंद' },
  only: (p: string) => `सिर्फ़ ${p}`,
  watchBy: { STUCK: 'जब जवाब न आए', ALWAYS: 'शुरू से हमेशा' },
  watchNote: '"हमेशा" चुनने पर चैट में दोनों को लिखा दिखता है कि कस्टमर केयर भी देख सकता है।',
  categories: 'श्रेणी के हिसाब से',
  people: 'एक व्यक्ति के लिए',
  peopleLead: 'नाम या नंबर से खोजें। मंज़ूरी देते समय भी यही चुन सकते हैं।',
  find: 'खोजें',
  service: 'किस सेवा में',
  save: 'सेव करें',
  saved: 'सेव हो गया।',
  clear: 'इसका अलग नियम हटाएँ',
  none: 'किसी का अलग नियम नहीं है।',
  noCall: 'डॉक्टर से वीडियो कॉल बुकिंग के समय होती है।',
  approve: 'ग्राहक से चैट और कॉल',
  watched: 'कस्टमर केयर भी यह बातचीत देख सकता है।',
  blockedOff: 'इस काम में सीधी चैट बंद है। कस्टमर केयर से बात करें।',
  blockedStart: 'यहाँ बात सामने वाला शुरू करता है। उनके लिखने के बाद आप जवाब दे सकते हैं।',
  chatBtn: 'चैट करें',
  callBtn: 'कॉल करें',
  shop: (n: string) => `${n} से चैट करें`,
};
type Same<T> = T extends string ? string : T extends (...a: infer A) => string ? (...a: A) => string : { [K in keyof T]: Same<T[K]> };
const en: Same<typeof hi> = {
  menu: 'Who talks to whom',
  lead: 'Decide here whether customers and the people who serve them can chat with and call each other in the app and on the website. A change counts at once, and the buttons appear or go by themselves.',
  order: 'A person’s own rule comes first, then the category’s, then the one for the whole service.',
  chat: 'Who may start a chat',
  call: 'Who may call',
  watch: 'When customer care sees it',
  handler: 'No answer: tell',
  everybody: 'All of customer care',
  same: 'As above',
  by: { BOTH: 'Both', CUSTOMER: 'Only the customer', OFF: 'Off' },
  only: (p) => `Only: ${p.toLowerCase()}`,
  watchBy: { STUCK: 'When nobody answers', ALWAYS: 'Always, from the start' },
  watchNote: 'With "Always" both people see a line in the chat saying that customer care can read it.',
  categories: 'By category',
  people: 'For one person',
  peopleLead: 'Search by name or number. You can also choose this while approving somebody.',
  find: 'Search',
  service: 'In which service',
  save: 'Save',
  saved: 'Saved.',
  clear: 'Remove this rule',
  none: 'Nobody has a rule of their own.',
  noCall: 'A doctor is called on video at the booked time.',
  approve: 'Chat and calls with customers',
  watched: 'Customer care can also read this chat.',
  blockedOff: 'Direct chat is off for this. Please talk to customer care.',
  blockedStart: 'The other side begins here. You can answer once they have written.',
  chatBtn: 'Chat',
  callBtn: 'Call',
  shop: (n) => `Chat with ${n}`,
};
export const talkWords = { hi, en };
export const talkByLabel = (w: Same<typeof hi>, lang: 'hi' | 'en', service: TalkService, v: TalkBy): string => (v === 'PARTNER' ? w.only(lang === 'hi' ? TALK_SPEC[service].partnerHi : TALK_SPEC[service].partnerEn) : w.by[v]);
/** The services in which a person of this kind of work meets customers. */
export const TALK_OF_WORK: Record<'DELIVERY_BOY' | 'SELLER' | 'WORKER' | 'DOCTOR', readonly TalkService[]> = { DELIVERY_BOY: ['ORDER_RIDER', 'RIDE', 'LATER_RIDE', 'MED_RIDER'], SELLER: ['ORDER_SHOP', 'MED', 'LAB', 'HOSPITAL'], WORKER: ['WORK', 'JOB'], DOCTOR: ['DOCTOR'] };
