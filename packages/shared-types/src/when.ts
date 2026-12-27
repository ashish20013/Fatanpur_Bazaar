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
