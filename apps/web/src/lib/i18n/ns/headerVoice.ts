import type { Widen } from '../widen';

// What the microphone sheet says: it opens for few people, so these words do not come with every page. Still `header.*` for text overrides.
const hi = {
  listening: 'बोलिए… हम सुन रहे हैं',
  voiceHint: 'जैसे: "आलू", "सरसों का तेल", "चप्पल"',
  voiceUnsupported: 'आपके फ़ोन के ब्राउज़र में बोलकर खोज नहीं चलती — कृपया लिखकर खोजें',
  voiceDenied: 'माइक की अनुमति नहीं मिली — फ़ोन की सेटिंग में माइक चालू करें',
  voiceNothing: 'कुछ सुनाई नहीं दिया — फिर से बोलें',
};

const en: Widen<typeof hi> = {
  listening: 'Speak… we are listening',
  voiceHint: 'e.g. "potato", "mustard oil", "slippers"',
  voiceUnsupported: 'Voice search does not work in this browser — please type instead',
  voiceDenied: 'Microphone permission denied — allow it in your phone settings',
  voiceNothing: 'Did not catch that — please speak again',
};

export const header = { hi, en };
