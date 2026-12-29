import type { AreaUnit, BoardKind, BoardPart, BoardStatus, BoardTopic, JobStage, PosterStatus } from './board';

/** Words of the notice board, one place for the website and the app. */
export interface BoardWords {
  name: Record<BoardKind, string>;
  intro: Record<BoardKind, string>;
  add: Record<BoardKind, string>;
  empty: Record<BoardKind, string>;
  part: Record<BoardPart, string>;
  topic: Record<BoardTopic, string>;
  stage: Record<JobStage, string>;
  unit: Record<AreaUnit, string>;
  status: Record<BoardStatus, string>;
  posterStatus: Record<PosterStatus, string>;
  all: string;
  mine: string;
  noneMine: string;
  reported: string;
  search: string;
  village: string;
  anyVillage: string;
  district: string;
  back: string;
  // one post
  by: string;
  goes: (d: string) => string;
  lastDate: string;
  examDate: string;
  admitDate: string;
  resultDate: string;
  admitCard: string;
  seeResult: string;
  official: string;
  eligibility: Record<'SCHEME' | 'JOB', string>;
  papersNeeded: string;
  org: string;
  notGovt: string;
  noMoney: string;
  closed: string;
  ask: string;
  // fertiliser
  there: string;
  gone: string;
  saidThere: (n: number) => string;
  saidGone: (n: number) => string;
  lastSaid: (t: string) => string;
  // land
  area: string;
  price: string;
  priceTalk: string;
  priceHint: string;
  onMap: string;
  gpsProof: (m: number) => string;
  chat: string;
  sold: string;
  landWarn: string;
  // wrong
  wrong: string;
  wrongAsk: string;
  wrongDone: string;
  // lawyer
  enrolNo: string;
  council: string;
  court: string;
  tehsil: string;
  qualification: string;
  practice: string;
  lawyerNote: string;
  // form
  what: string;
  godam: string;
  details: string;
  detailsHint: Record<BoardKind, string>;
  titleOf: Record<'SCHEME' | 'JOB' | 'LAND', string>;
  fullName: string;
  topicOf: Record<'SCHEME' | 'JOB', string>;
  link: string;
  linkHint: string;
  admitLink: string;
  resultLink: string;
  place: string;
  otherVillage: string;
  fill: (label: string) => string;
  photo: string;
  photoHint: string;
  photoChange: string;
  photoRemove: string;
  standHere: string;
  takePlace: string;
  takingPlace: string;
  placeTaken: (m: number) => string;
  placeBad: string;
  placeDenied: string;
  save: string;
  send: string;
  saving: string;
  edit: string;
  remove: string;
  removeAsk: string;
  removed: string;
  posted: string;
  waiting: string;
  loginToPost: string;
  optional: string;
  onlyPosters: string;
  // CSC
  cscTitle: string;
  cscIntro: string;
  cscKind: { CSC: string; OTHER: string };
  cscName: string;
  otherName: string;
  cscNo: string;
  cscAbout: string;
  cscPapers: string;
  barPapers: string;
  register: string;
}

const hi: BoardWords = {
  name: { KHAD: 'खाद-गोदाम', SCHEME: 'सरकारी योजना', JOB: 'नौकरी', LAWYER: 'वकील', LAND: 'खेत-ज़मीन' },
  intro: {
    KHAD: 'आज किस गोदाम पर खाद या बीज बँट रहा है, गाँव के लोग यहीं बताते हैं।',
    SCHEME: 'केंद्र और राज्य सरकार की योजनाएँ: किसे मिलेगी, कौन से काग़ज़ लगेंगे, कहाँ भरें।',
    JOB: 'सरकारी और प्राइवेट भर्ती। आख़िरी तारीख़, एडमिट कार्ड, परीक्षा और परिणाम एक ही जगह।',
    LAWYER: 'आसपास की अदालतों के वकीलों की सूची, नाम के क्रम से।',
    LAND: 'खेत, प्लॉट और मकान। हर जगह की लोकेशन वहीं खड़े होकर ली गई है।',
  },
  add: { KHAD: 'सूचना डालें', SCHEME: 'योजना डालें', JOB: 'भर्ती डालें', LAWYER: 'वकील: अपना नाम जोड़ें', LAND: 'अपनी ज़मीन डालें' },
  empty: {
    KHAD: 'अभी कोई सूचना नहीं। आपको पता हो तो सबसे पहले आप बताएँ।',
    SCHEME: 'अभी कोई योजना नहीं डाली गई।',
    JOB: 'अभी कोई भर्ती नहीं डाली गई।',
    LAWYER: 'अभी किसी वकील का नाम नहीं है।',
    LAND: 'अभी कोई ज़मीन नहीं डाली गई।',
  },
  part: { UREA: 'यूरिया', DAP: 'DAP', NPK: 'NPK', SEED: 'बीज', CENTRE: 'खरीद केंद्र', OTHER: 'अन्य', CENTRAL: 'केंद्र सरकार', STATE: 'राज्य सरकार', GOVT: 'सरकारी', PRIVATE: 'प्राइवेट', KHET: 'खेत', PLOT: 'प्लॉट', GHAR: 'मकान' },
  topic: { KISAN: 'किसान', MAHILA: 'महिला', STUDENT: 'छात्र', PENSION: 'पेंशन', HOME: 'आवास', HEALTH: 'स्वास्थ्य', WORK: 'रोज़गार', OTHER: 'अन्य', P8: '8वीं पास', P10: '10वीं पास', P12: '12वीं पास', ITI: 'ITI / डिप्लोमा', GRAD: 'ग्रेजुएट', ANY: 'कोई भी' },
  stage: { OPEN: 'आवेदन चालू', EXAM: 'परीक्षा / एडमिट कार्ड', RESULT: 'परिणाम' },
  unit: { BIGHA: 'बीघा', BISWA: 'बिस्वा', ACRE: 'एकड़', HECTARE: 'हेक्टेयर', SQFT: 'वर्ग फ़ुट' },
  status: { LIVE: 'दिख रही है', PENDING: 'एडमिन जाँच रहे हैं', REJECTED: 'मंज़ूर नहीं हुई' },
  posterStatus: { PENDING: 'जाँच चल रही है', APPROVED: 'मंज़ूर', REJECTED: 'मंज़ूर नहीं हुआ', STOPPED: 'रोका गया' },
  all: 'सब',
  mine: 'मेरी पोस्ट',
  noneMine: 'आपने अभी कुछ नहीं डाला।',
  reported: 'कुछ लोगों ने इसे ग़लत बताया है',
  search: 'खोजें',
  village: 'गाँव',
  anyVillage: 'सब गाँव',
  district: 'ज़िला',
  back: 'सब देखें',
  by: 'डाला',
  goes: (d) => `${d} को अपने-आप हट जाएगी`,
  lastDate: 'आख़िरी तारीख़',
  examDate: 'परीक्षा',
  admitDate: 'एडमिट कार्ड',
  resultDate: 'परिणाम',
  admitCard: 'एडमिट कार्ड निकालें',
  seeResult: 'परिणाम देखें',
  official: 'सरकारी वेबसाइट खोलें',
  eligibility: { SCHEME: 'किसे मिलेगी', JOB: 'योग्यता' },
  papersNeeded: 'ज़रूरी काग़ज़',
  org: 'विभाग / कंपनी',
  notGovt: 'फ़तनपुर बाज़ार सरकारी वेबसाइट नहीं है। भरने से पहले सरकारी वेबसाइट पर जानकारी मिला लें।',
  noMoney: 'नौकरी के लिए किसी को पैसे न दें। कोई माँगे तो "ग़लत है" दबाएँ।',
  closed: 'आवेदन बंद',
  ask: 'कस्टमर केयर से पूछें',
  there: 'अभी मिल रही है',
  gone: 'ख़त्म हो गई',
  saidThere: (n) => `${n} ने कहा मिल रही है`,
  saidGone: (n) => `${n} ने कहा ख़त्म`,
  lastSaid: (t) => `आख़िरी बार ${t}`,
  area: 'रकबा',
  price: 'दाम (₹)',
  priceTalk: 'दाम बात करके',
  priceHint: 'खाली छोड़ेंगे तो "दाम बात करके" लिखा आएगा',
  onMap: 'नक्शे पर जगह',
  gpsProof: (m) => `ज़मीन पर खड़े होकर ली गई लोकेशन, लगभग ${m} मीटर तक सही`,
  chat: 'बेचने वाले से बात करें',
  sold: 'बिक गई, हटाएँ',
  landWarn: 'पैसे देने से पहले तहसील में खतौनी और मालिक का नाम ज़रूर जाँचें। फ़तनपुर बाज़ार काग़ज़ नहीं जाँचता।',
  wrong: 'ग़लत है',
  wrongAsk: 'क्या यह जानकारी ग़लत है?',
  wrongDone: 'बता दिया। शुक्रिया।',
  enrolNo: 'बार काउंसिल नंबर',
  council: 'बार काउंसिल',
  court: 'अदालत',
  tehsil: 'तहसील',
  qualification: 'पढ़ाई',
  practice: 'किस तरह के मुक़दमे',
  lawyerNote: 'यह सिर्फ़ सूची है, सिफ़ारिश नहीं। नाम वर्णमाला के क्रम से हैं।',
  what: 'क्या',
  godam: 'गोदाम / समिति / दुकान का नाम',
  details: 'जानकारी',
  detailsHint: { KHAD: 'कितनी बोरी, किस समय, कौन सा काग़ज़ लगेगा', SCHEME: 'क्या फ़ायदा मिलेगा और कैसे भरें', JOB: 'कितने पद, वेतन, कैसे भरें', LAWYER: '', LAND: 'सड़क, पानी, आसपास क्या है' },
  titleOf: { SCHEME: 'योजना का नाम', JOB: 'पद का नाम', LAND: 'एक लाइन में, जैसे: सड़क से लगा 2 बीघा खेत' },
  fullName: 'पूरा नाम',
  topicOf: { SCHEME: 'किसके लिए', JOB: 'पढ़ाई' },
  link: 'सरकारी वेबसाइट का लिंक',
  linkHint: 'https:// से शुरू, सरकारी वेबसाइट का ही',
  admitLink: 'एडमिट कार्ड का लिंक',
  resultLink: 'परिणाम का लिंक',
  place: 'काम की जगह',
  otherVillage: 'दूसरा गाँव, नाम लिखें',
  fill: (l) => `यह भरना ज़रूरी है: ${l}`,
  photo: 'फ़ोटो',
  photoHint: 'कम से कम 600×600। ऐप उसे चौकोर काटकर 20 KB में रखता है।',
  photoChange: 'फ़ोटो बदलें',
  photoRemove: 'फ़ोटो हटाएँ',
  standHere: 'ज़मीन पर खड़े होकर ही डाल सकते हैं। फ़ोन की लोकेशन चालू रखें।',
  takePlace: 'मैं ज़मीन पर खड़ा हूँ, लोकेशन लें',
  takingPlace: 'लोकेशन ले रहे हैं…',
  placeTaken: (m) => `लोकेशन मिल गई, लगभग ${m} मीटर तक सही`,
  placeBad: 'लोकेशन साफ़ नहीं मिली। खुले में खड़े होकर दोबारा दबाएँ।',
  placeDenied: 'फ़ोन ने लोकेशन की अनुमति नहीं दी। सेटिंग में "सटीक लोकेशन" चालू करें।',
  save: 'बदलाव सेव करें',
  send: 'डालें',
  saving: 'भेज रहे हैं…',
  edit: 'बदलें',
  remove: 'हटाएँ',
  removeAsk: 'क्या इसे हमेशा के लिए हटाना है?',
  removed: 'हट गई',
  posted: 'आपकी पोस्ट दिखने लगी',
  waiting: 'भेज दिया। एडमिन जाँचकर दिखाएँगे, आपको सूचना आएगी।',
  loginToPost: 'लॉगिन करके डालें',
  optional: 'ज़रूरी नहीं',
  onlyPosters: 'योजना और नौकरी सिर्फ़ जन सेवा केंद्र (CSC) और मंज़ूर लोग डाल सकते हैं।',
  cscTitle: 'जन सेवा केंद्र (CSC) जोड़ें',
  cscIntro: 'मंज़ूरी के बाद आप सरकारी योजना और नौकरी की जानकारी डाल सकेंगे।',
  cscKind: { CSC: 'जन सेवा केंद्र (CSC)', OTHER: 'कोई और (शिक्षक, प्रधान, संस्था)' },
  cscName: 'केंद्र का नाम',
  otherName: 'आपका या संस्था का नाम',
  cscNo: 'CSC ID',
  cscAbout: 'आप क्या करते हैं',
  cscPapers: 'अब काग़ज़ की फ़ोटो भेजें। आधार में सिर्फ़ आख़िरी 4 अंक दिखें, बाकी ढक दें।',
  barPapers: 'बार काउंसिल के कार्ड की फ़ोटो भेजें। यह सिर्फ़ एडमिन देखेंगे।',
  register: 'आवेदन भेजें',
};

const en: BoardWords = {
  name: { KHAD: 'Fertiliser news', SCHEME: 'Govt schemes', JOB: 'Jobs', LAWYER: 'Lawyers', LAND: 'Land' },
  intro: {
    KHAD: 'Which store is giving out fertiliser or seed today, told by people of the village.',
    SCHEME: 'Schemes of the central and state governments: who can get them, which papers, where to apply.',
    JOB: 'Government and private vacancies. Last date, admit card, exam and result in one place.',
    LAWYER: 'Lawyers of the courts nearby, in order of name.',
    LAND: 'Fields, plots and houses. Every location was taken standing on the spot.',
  },
  add: { KHAD: 'Post news', SCHEME: 'Post a scheme', JOB: 'Post a vacancy', LAWYER: 'Lawyers: add your name', LAND: 'List your land' },
  empty: { KHAD: 'No news yet. If you know something, be the first to tell.', SCHEME: 'No scheme has been posted yet.', JOB: 'No vacancy has been posted yet.', LAWYER: 'No lawyer is listed yet.', LAND: 'No land is listed yet.' },
  part: { UREA: 'Urea', DAP: 'DAP', NPK: 'NPK', SEED: 'Seed', CENTRE: 'Crop purchase centre', OTHER: 'Other', CENTRAL: 'Central government', STATE: 'State government', GOVT: 'Government', PRIVATE: 'Private', KHET: 'Field', PLOT: 'Plot', GHAR: 'House' },
  topic: { KISAN: 'Farmers', MAHILA: 'Women', STUDENT: 'Students', PENSION: 'Pension', HOME: 'Housing', HEALTH: 'Health', WORK: 'Work', OTHER: 'Other', P8: 'Class 8', P10: 'Class 10', P12: 'Class 12', ITI: 'ITI / diploma', GRAD: 'Graduate', ANY: 'Any' },
  stage: { OPEN: 'Open now', EXAM: 'Exam / admit card', RESULT: 'Result' },
  unit: { BIGHA: 'bigha', BISWA: 'biswa', ACRE: 'acre', HECTARE: 'hectare', SQFT: 'sq ft' },
  status: { LIVE: 'Visible', PENDING: 'Being checked', REJECTED: 'Not accepted' },
  posterStatus: { PENDING: 'Being checked', APPROVED: 'Approved', REJECTED: 'Not accepted', STOPPED: 'Stopped' },
  all: 'All',
  mine: 'My posts',
  noneMine: 'You have not posted anything yet.',
  reported: 'some people said it is wrong',
  search: 'Search',
  village: 'Village',
  anyVillage: 'All villages',
  district: 'District',
  back: 'See all',
  by: 'Posted by',
  goes: (d) => `Goes by itself on ${d}`,
  lastDate: 'Last date',
  examDate: 'Exam',
  admitDate: 'Admit card',
  resultDate: 'Result',
  admitCard: 'Get the admit card',
  seeResult: 'See the result',
  official: 'Open the official website',
  eligibility: { SCHEME: 'Who can get it', JOB: 'Who can apply' },
  papersNeeded: 'Papers needed',
  org: 'Department / company',
  notGovt: 'Fatanpur Bazaar is not a government website. Compare with the official website before you apply.',
  noMoney: 'Never pay anybody for a job. If somebody asks, press "This is wrong".',
  closed: 'Closed',
  ask: 'Ask customer care',
  there: 'Still available',
  gone: 'Finished',
  saidThere: (n) => `${n} said available`,
  saidGone: (n) => `${n} said finished`,
  lastSaid: (t) => `last ${t}`,
  area: 'Area',
  price: 'Price (₹)',
  priceTalk: 'Price to be discussed',
  priceHint: 'Leave it empty to show "Price to be discussed"',
  onMap: 'Place on the map',
  gpsProof: (m) => `Location taken standing on the land, right to about ${m} m`,
  chat: 'Write to the seller',
  sold: 'Sold, remove',
  landWarn: 'Before paying, check the land record (khatauni) and the owner’s name at the tehsil. Fatanpur Bazaar does not check papers.',
  wrong: 'This is wrong',
  wrongAsk: 'Is this information wrong?',
  wrongDone: 'Reported. Thank you.',
  enrolNo: 'Bar Council number',
  council: 'Bar Council',
  court: 'Court',
  tehsil: 'Tehsil',
  qualification: 'Qualification',
  practice: 'Practice areas',
  lawyerNote: 'This is only a list, not a recommendation. Names are in alphabetical order.',
  what: 'What',
  godam: 'Name of the store / society / shop',
  details: 'Details',
  detailsHint: { KHAD: 'How many bags, at what time, which paper is needed', SCHEME: 'What one gets and how to apply', JOB: 'How many posts, pay, how to apply', LAWYER: '', LAND: 'Road, water, what is nearby' },
  titleOf: { SCHEME: 'Name of the scheme', JOB: 'Name of the post', LAND: 'In one line, like: 2 bigha field on the road' },
  fullName: 'Full name',
  topicOf: { SCHEME: 'For whom', JOB: 'Schooling' },
  link: 'Link to the official website',
  linkHint: 'Starts with https://, an official website only',
  admitLink: 'Link to the admit card',
  resultLink: 'Link to the result',
  place: 'Place of work',
  otherVillage: 'Another village, write its name',
  fill: (l) => `Please fill in: ${l}`,
  photo: 'Photo',
  photoHint: 'At least 600×600. It is cut square and kept under 20 KB.',
  photoChange: 'Change photo',
  photoRemove: 'Remove photo',
  standHere: 'You can list land only while standing on it. Keep the phone’s location on.',
  takePlace: 'I am standing on the land, take the location',
  takingPlace: 'Taking the location…',
  placeTaken: (m) => `Location taken, right to about ${m} m`,
  placeBad: 'The location was not clear. Stand in the open and press again.',
  placeDenied: 'The phone did not allow location. Switch on "precise location" in settings.',
  save: 'Save changes',
  send: 'Post',
  saving: 'Sending…',
  edit: 'Edit',
  remove: 'Remove',
  removeAsk: 'Remove this for good?',
  removed: 'Removed',
  posted: 'Your post is visible now',
  waiting: 'Sent. The admin checks it before it is shown; you will be told.',
  loginToPost: 'Log in to post',
  optional: 'optional',
  onlyPosters: 'Only CSC centres and approved people can post schemes and jobs.',
  cscTitle: 'Register a CSC centre',
  cscIntro: 'Once approved you can post government schemes and jobs.',
  cscKind: { CSC: 'CSC centre', OTHER: 'Somebody else (teacher, pradhan, organisation)' },
  cscName: 'Name of the centre',
  otherName: 'Your name or your organisation’s',
  cscNo: 'CSC ID',
  cscAbout: 'What you do',
  cscPapers: 'Now send photos of the papers. On Aadhaar only the last 4 digits may show; cover the rest.',
  barPapers: 'Send a photo of your Bar Council card. Only the admin sees it.',
  register: 'Send application',
};
export const boardWords = { hi, en };
