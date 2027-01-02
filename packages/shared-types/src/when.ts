/** Dates and times the way people here say them, the same on the website and in the app (old phones have no Hindi in Intl). */
const MONTHS = {
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
type L = 'hi' | 'en';
/** "2026-12-28" → "28 दिसंबर" */
export const sayDay = (ymd: string, lang: L): string => `${Number(ymd.slice(8, 10))} ${MONTHS[lang][Number(ymd.slice(5, 7)) - 1] ?? ''}`;
/** "17:15" → "शाम 5:15" */
export function sayTime(hhmm: string, lang: L): string {
  const h = Number(hhmm.slice(0, 2));
  const t = `${h % 12 || 12}:${hhmm.slice(3, 5)}`;
  if (lang === 'en') return `${t} ${h < 12 ? 'am' : 'pm'}`;
  return `${h < 4 ? 'रात' : h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : h < 20 ? 'शाम' : 'रात'} ${t}`;
}
/** an instant (ISO) → "28 दिसंबर · रात 1:03", IST */
export const sayStamp = (iso: string, lang: L): string => {
  const x = new Date(Date.parse(iso) + 330 * 60_000).toISOString();
  return `${sayDay(x.slice(0, 10), lang)} · ${sayTime(x.slice(11, 16), lang)}`;
};
/** IST clock some minutes from now: 377 → "सुबह 7:20" */
export const sayIn = (min: number, lang: L): string => sayTime(new Date(Date.now() + (330 + min) * 60_000).toISOString().slice(11, 16), lang);
export const sayWhen = (ymd: string, hhmm: string, lang: L): string => `${sayDay(ymd, lang)} · ${sayTime(hhmm, lang)}`;

// ── choosing a later time (C300) ──
const istAt = (ms: number): string => new Date(ms + 330 * 60_000).toISOString();
const EARLIEST_MIN = 35; // half an hour, and a little for filling in the rest
/** Half hours of that day that can still be booked, "HH:mm". */
export function laterTimes(ymd: string, now: number = Date.now()): string[] {
  const from = istAt(now + EARLIEST_MIN * 60_000).slice(0, 16);
  const all = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
  return all.filter((t) => `${ymd}T${t}` >= from);
}
/** Today (while a time is left) and the days after it. */
export function laterDays(ahead: number, now: number = Date.now()): string[] {
  return Array.from({ length: Math.max(0, ahead) }, (_, i) => istAt(now + i * 86_400_000).slice(0, 10)).filter((d) => laterTimes(d, now).length > 0);
}
export const istIso = (ymd: string, hhmm: string): string => new Date(`${ymd}T${hhmm}:00+05:30`).toISOString();
/** "आज", "कल", then the date */
export function dayWord(ymd: string, lang: L, now: number = Date.now()): string {
  const n = [0, 1].findIndex((i) => istAt(now + i * 86_400_000).slice(0, 10) === ymd);
  return n === 0 ? (lang === 'en' ? 'Today' : 'आज') : n === 1 ? (lang === 'en' ? 'Tomorrow' : 'कल') : sayDay(ymd, lang);
}
const rideWords = {
  hi: { when: 'कब चाहिए', now: 'अभी', later: 'दिन और समय चुनें', day: 'दिन', time: 'समय', at: 'समय', booked: 'सवारी पक्की है। राइडर समय पर आएगा।', upcoming: 'आगे की बुक सवारियाँ', busy: 'अभी नहीं ले सकता, व्यस्त हूँ', busyDone: 'ठीक है, यह काम दूसरे को भेज रहे हैं।', leave: 'इस दिन नहीं जा पाऊँगा', needFrom: 'पहले चुनें कि कहाँ से जाना है।', needTo: 'पहले नक्शे पर चुनें कि कहाँ जाना है।', needName: 'जहाँ जाना है, उस जगह का नाम लिखें।' },
  en: { when: 'When', now: 'Now', later: 'Choose day and time', day: 'Day', time: 'Time', at: 'Time', booked: 'Your ride is booked. The rider will come on time.', upcoming: 'Booked for later', busy: 'I am busy, cannot take it', busyDone: 'All right, it goes to somebody else.', leave: 'I cannot go that day', needFrom: 'First choose where you start.', needTo: 'First choose on the map where you are going.', needName: 'Write the name of the place you are going to.' },
};
export const rideWhen = (lang: L): (typeof rideWords)['hi'] => rideWords[lang];
