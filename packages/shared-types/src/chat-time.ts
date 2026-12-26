/**
 * v2 P12b — "24 दिस॰ 2026, 7:52 PM" over every chat message, the same on the website and in the app, always Indian time
 * (phones differ in what their own date formatting can do, and some are set to another time zone).
 */
const HI = ['जन॰', 'फ़र॰', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुल॰', 'अग॰', 'सित॰', 'अक्टू॰', 'नव॰', 'दिस॰'];
const EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function chatTime(iso: string | null | undefined, lang: 'hi' | 'en'): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + 330 * 60_000); // IST, read with the UTC getters
  const h = d.getUTCHours();
  return `${d.getUTCDate()} ${(lang === 'hi' ? HI : EN)[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
