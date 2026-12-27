import type { Widen } from '../widen';

const hi = {
  deliveryIn: (w: string): string => `${w} में डिलीवरी`,
  chooseAddress: 'अपना पता चुनें',
  deliverTo: 'डिलीवरी यहाँ',
  searchPlaceholder: 'सामान खोजें',
  searchShort: 'सामान खोजें',
  find: 'खोजें',
  shut: 'खोज बंद करें',
  voice: 'बोलकर खोजें',
  listening: 'बोलिए… हम सुन रहे हैं',
  voiceHint: 'जैसे: "आलू", "सरसों का तेल", "चप्पल"',
  voiceUnsupported: 'आपके फ़ोन के ब्राउज़र में बोलकर खोज नहीं चलती — कृपया लिखकर खोजें',
  voiceDenied: 'माइक की अनुमति नहीं मिली — फ़ोन की सेटिंग में माइक चालू करें',
  voiceNothing: 'कुछ सुनाई नहीं दिया — फिर से बोलें',
  langTitle: 'भाषा चुनें',
  bag: 'थैला',
  menu: 'मेनू',
};

const en: Widen<typeof hi> = {
  deliveryIn: (w: string): string => `Delivery in ${w.replace('मिनट', 'min')}`,
  chooseAddress: 'Choose your address',
  deliverTo: 'Deliver to',
  searchPlaceholder: 'Search products',
  searchShort: 'Search',
  find: 'Search',
  shut: 'Close search',
  voice: 'Search by voice',
  listening: 'Speak… we are listening',
  voiceHint: 'e.g. "potato", "mustard oil", "slippers"',
  voiceUnsupported: 'Voice search does not work in this browser — please type instead',
  voiceDenied: 'Microphone permission denied — allow it in your phone settings',
  voiceNothing: 'Did not catch that — please speak again',
  langTitle: 'Choose language',
  bag: 'Bag',
  menu: 'Menu',
};

export const header = { hi, en };
