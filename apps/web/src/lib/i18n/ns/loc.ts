import type { Widen } from '../widen';

const hi = {
  title: 'डिलीवरी की सही जगह',
  auto: 'आपके फ़ोन की लोकेशन से जगह अपने-आप ली गई है। सामान कहीं और चाहिए तो बदलें।',
  rough: (m: number): string => `जगह पूरी साफ़ नहीं है (±${m} मीटर) — एक बार नक्शे पर देख लें`,
  edit: 'जगह बदलें / नक्शे पर देखें',
  retry: 'मेरी लोकेशन लें',
  link: 'या Google Maps का लिंक चिपकाएँ',
  linkGo: 'लगाएँ',
  linkOnly: 'सिर्फ़ Google Maps का लिंक चलेगा',
  other: 'आपका फ़ोन अभी चुने हुए गाँव में नहीं है — सामान जहाँ चाहिए वह जगह नक्शे पर चुनें',
  taking: 'लोकेशन ली जा रही है…',
  weak: (m: number): string =>
    `लोकेशन साफ़ नहीं मिली (±${m} मीटर) — बाहर खुले में आकर फिर कोशिश करें, या नक्शे पर पिन लगाएं`,
  denied: 'लोकेशन की अनुमति नहीं मिली — नक्शे पर पिन लगाएं या रास्ता लिखें',
  map: 'नक्शे पर जगह चुनें',
  mapHint: 'नक्शा खिसकाकर पिन को घर के दरवाज़े / आँगन पर लाएं',
  mapDone: 'यही सही जगह है',
  mapChosen: 'जगह पक्की हो गई',
  gpsSuggest: (m: number): string => `फ़ोन की GPS से (±${m} मीटर) — पिन सही जगह पर है तो नीचे दबाएं, वरना नक्शा खिसकाएं`,
  openMaps: 'Google Maps में देखें',
  need: 'लोकेशन ज़रूरी है — लोकेशन लें, नक्शे पर पिन लगाएं, या रास्ता लिखें',
  zoomIn: 'पास करें',
  zoomOut: 'दूर करें',
  attribution: '© OpenStreetMap',
};

const en: Widen<typeof hi> = {
  title: 'Exact delivery spot',
  auto: 'The spot was taken from your phone. Want it somewhere else? Change it.',
  rough: (m: number): string => `The spot is not exact (±${m} m) — please check it once on the map`,
  edit: 'Change / see on the map',
  retry: 'Use my location',
  link: 'or paste a Google Maps link',
  linkGo: 'Use',
  linkOnly: 'Only a Google Maps link is accepted',
  other: 'Your phone is not in the chosen village right now — pick the delivery spot on the map',
  taking: 'Getting your location…',
  weak: (m: number): string =>
    `Location not precise (±${m} m) — step outside and retry, or drop a pin on the map`,
  denied: 'Location permission denied — drop a pin on the map or write the route',
  map: 'Pick the spot on a map',
  mapHint: 'Drag the map until the pin sits on the door / courtyard',
  mapDone: 'This is the right spot',
  mapChosen: 'Spot confirmed',
  gpsSuggest: (m: number): string => `From the phone's GPS (±${m} m) — if the pin is right press below, else drag the map`,
  openMaps: 'View in Google Maps',
  need: 'Location is required — use your location, drop a pin, or write the route',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  attribution: '© OpenStreetMap',
};

export const loc = { hi, en };
