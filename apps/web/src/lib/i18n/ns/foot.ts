import type { Widen } from '../widen';

const hi = {
  callToOrderShort: 'कॉल करके भी ऑर्डर दें —',
  call: 'फ़ोन करें',
  callOrder: 'ऑनलाइन ऑर्डर नहीं कर पा रहे? फ़ोन करके ऑर्डर दें',
  hours: (o: string, c: string): string => `रोज़ सुबह ${o} से शाम ${c} तक`,
  made: 'फतनपुर बाज़ार, रानीगंज, प्रतापगढ़ (उ.प्र.)',
  callToOrder: 'फ़ोन करके भी ऑर्डर दे सकते हैं',
  getApp: 'ऐप डाउनलोड करें',
  getAppOn: 'Google Play पर',
  appSoon: 'जल्द आ रहा है',
  rights: (y: number): string => `© ${y} फतनपुर बाज़ार — सर्वाधिकार सुरक्षित`,
  credit: (name: string): string => `Developed and maintained by ${name}`,
};

const en: Widen<typeof hi> = {
  callToOrderShort: 'Order by phone too —',
  call: 'Call',
  callOrder: 'Can’t order online? Call us and order by phone',
  hours: (o: string, c: string): string => `Every day ${o} – ${c}`,
  made: 'Fatanpur Bazaar, Raniganj, Pratapgarh (UP)',
  callToOrder: 'You can also order by phone',
  getApp: 'Get the app',
  getAppOn: 'on Google Play',
  appSoon: 'Coming soon',
  rights: (y: number): string => `© ${y} Fatanpur Bazaar — All rights reserved`,
  credit: (name: string): string => `Developed and maintained by ${name}`,
};

export const foot = { hi, en };
