import type { Widen } from '../widen';

const hi = {
  title: 'डिलीवरी की सही जगह',
  q: 'क्या आप अभी इसी पते पर हैं जहाँ सामान चाहिए?',
  yes: 'हाँ, मैं यहीं हूँ',
  no: 'नहीं — डिलीवरी यहाँ नहीं चाहिए',
  take: 'मेरी अभी की लोकेशन लें',
  taking: 'लोकेशन ली जा रही है…',
  taken: (m: number): string => `लोकेशन मिल गई (±${m} मीटर)`,
  weak: (m: number): string =>
    `लोकेशन साफ़ नहीं मिली (±${m} मीटर) — बाहर खुले में आकर फिर कोशिश करें, या नक्शे पर पिन लगाएं`,
  denied: 'लोकेशन की अनुमति नहीं मिली — नक्शे पर पिन लगाएं या रास्ता लिखें',
  map: 'नक्शे पर जगह चुनें',
  mapHint: 'नक्शा खिसकाकर पिन को घर के दरवाज़े / आँगन पर लाएं',
  mapDone: 'यही सही जगह है',
  mapChosen: 'जगह पक्की हो गई',
  gpsSuggest: (m: number): string => `फ़ोन की GPS से (±${m} मीटर) — पिन सही जगह पर है तो नीचे दबाएं, वरना नक्शा खिसकाएं`,
  noGpsMap: 'नक्शे पर अपने गाँव से पिन को अपने घर तक लाएं',
  confirmedGps: 'जगह पक्की हो गई (GPS से)',
  describe: 'नक्शा नहीं चल रहा? आने का रास्ता लिखें',
  openMaps: 'Google Maps में देखें',
  change: 'बदलें',
  need: 'लोकेशन ज़रूरी है — लोकेशन लें, नक्शे पर पिन लगाएं, या रास्ता लिखें',
  zoomIn: 'पास करें',
  zoomOut: 'दूर करें',
  attribution: '© OpenStreetMap',
  originOnly:
    'ठीक है — यह लोकेशन सिर्फ़ यह बताने के लिए रखी जाती है कि ऑर्डर कहाँ से हुआ। सामान आपके चुने हुए पते पर ही आएगा।',
  originSaved: (m: number): string => `आपकी अभी की जगह दर्ज हो गई (±${m} मीटर)`,
  needAnswer: 'पहले यह बताएं कि आप कहाँ से ऑर्डर कर रहे हैं',
};

const en: Widen<typeof hi> = {
  title: 'Exact delivery spot',
  q: 'Are you at the delivery address right now?',
  yes: 'Yes, I am here',
  no: 'No — I do not want delivery here',
  take: 'Use my current location',
  taking: 'Getting your location…',
  taken: (m: number): string => `Location found (±${m} m)`,
  weak: (m: number): string =>
    `Location not precise (±${m} m) — step outside and retry, or drop a pin on the map`,
  denied: 'Location permission denied — drop a pin on the map or write the route',
  map: 'Pick the spot on a map',
  mapHint: 'Drag the map until the pin sits on the door / courtyard',
  mapDone: 'This is the right spot',
  mapChosen: 'Spot confirmed',
  gpsSuggest: (m: number): string => `From the phone's GPS (±${m} m) — if the pin is right press below, else drag the map`,
  noGpsMap: 'Move the pin from your village to your house',
  confirmedGps: 'Spot confirmed (from GPS)',
  describe: 'Map not working? Write how to reach',
  openMaps: 'View in Google Maps',
  change: 'Change',
  need: 'Location is required — use your location, drop a pin, or write the route',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  attribution: '© OpenStreetMap',
  originOnly:
    'Noted — this location is kept only to show where the order was placed from. The goods come to the address you chose.',
  originSaved: (m: number): string => `Your current position was recorded (±${m} m)`,
  needAnswer: 'First tell us where you are ordering from',
};

export const loc = { hi, en };
