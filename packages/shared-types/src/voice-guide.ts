/**
 * v2 P11c (C168, A45) — hands-free: what the phone says, and what counts as a spoken "yes" to a cash order.
 * No browser / React Native here; both clients pass in their own speak() and listen().
 */

const YES = new Set(['हाँ', 'हां', 'हा', 'हाॅं', 'हाँजी', 'हांजी', 'जी', 'ठीक', 'बिल्कुल', 'ओके', 'यस', 'haan', 'han', 'haa', 'ha', 'ji', 'yes', 'yeah', 'ok', 'okay', 'theek', 'thik', 'bilkul']);
const NO = new Set(['नहीं', 'नही', 'नहिं', 'ना', 'न', 'मत', 'रुको', 'रुकिए', 'रुकें', 'रद्द', 'कैंसल', 'कैंसिल', 'बंद', 'गलत', 'नो', 'nahi', 'nahin', 'nahee', 'na', 'mat', 'no', 'not', 'dont', 'stop', 'ruko', 'cancel', 'wrong', 'galat', 'wait']);

/** words that may stand beside a yes ("हाँ ऑर्डर कर दो", "haan ji pakka") — with any other word it is talk, not an answer */
const WITH = new Set(['कर', 'करो', 'करें', 'करिए', 'कीजिए', 'दो', 'दीजिए', 'दें', 'दे', 'है', 'पक्का', 'पक्की', 'ऑर्डर', 'आर्डर', 'भेज', 'भैया', 'भाई', 'kar', 'karo', 'karein', 'do', 'dijiye', 'de', 'hai', 'pakka', 'order', 'bhej', 'bhaiya', 'bhai', 'please', 'confirm', 'it', 'sure']);

/**
 * Money hangs on this, so it is strict: any word of refusal wins, every word must belong to an answer,
 * and anything else is "not understood". Our own question contains both words, so an echo of it reads as NO.
 */
export function hearYesNo(text: string): 'YES' | 'NO' | null {
  const words = text
    .toLowerCase()
    .normalize('NFC')
    .replace(/['’]/g, '')
    .split(/[^\u0900-\u0963\u0970-\u097fa-z]+/)
    .filter(Boolean);
  if (words.some((w) => NO.has(w))) return 'NO';
  return words.length <= 6 && words.some((w) => YES.has(w)) && words.every((w) => YES.has(w) || WITH.has(w)) ? 'YES' : null;
}

/** "245.50" → "245 रुपये 50 पैसे" — a speech engine reads "₹245.50" in ten different ways. */
export function spokenMoney(amount: string, lang: 'hi' | 'en'): string {
  const paise = Math.round(Number(amount) * 100);
  const r = Math.floor(paise / 100);
  const p = paise % 100;
  const rupees = lang === 'en' ? `${r} ${r === 1 ? 'rupee' : 'rupees'}` : `${r} ${r === 1 ? 'रुपया' : 'रुपये'}`;
  return p ? `${rupees} ${p} ${lang === 'en' ? 'paise' : 'पैसे'}` : rupees;
}

/** The money sentence: the wallet part is as much his money as the cash part, so it is always said. */
export function paySentence(q: { grandTotal: string; walletUsed: string } | null, lang: 'hi' | 'en', w: { payCashAll: (c: string) => string; payBoth: (w: string, c: string) => string; payWallet: (w: string) => string }): string {
  const cash = spokenMoney(q?.grandTotal ?? '0', lang);
  const wallet = spokenMoney(q?.walletUsed ?? '0', lang);
  if (!(Number(q?.walletUsed) > 0)) return w.payCashAll(cash);
  return Number(q?.grandTotal) > 0 ? w.payBoth(wallet, cash) : w.payWallet(wallet);
}

export type VoiceAnswer = 'YES' | 'NO' | 'UNSURE' | 'NO_VOICE' | 'DENIED' | 'UNSUPPORTED' | 'GONE';
/** STOPPED = something else took over (another button, a phone call); NONE = this phone has no voice for the language */
export type Spoken = 'DONE' | 'STOPPED' | 'NONE';
export interface VoiceIo {
  /** resolves when the phone has FINISHED speaking */
  speak: (text: string) => Promise<Spoken>;
  /** resolves to the words, or throws 'DENIED' | 'UNSUPPORTED' | 'NOTHING' */
  listen: () => Promise<string>;
  /** the screen was left or the customer pressed stop */
  gone: () => boolean;
}
/** Say the whole order, then ask. Never a YES unless the question was really spoken and the screen is still open. */
export async function askYesNo(io: VoiceIo, say: { ask: string; again: string }): Promise<VoiceAnswer> {
  for (const line of [say.ask, say.again]) {
    const said = await io.speak(line);
    if (io.gone() || said === 'STOPPED') return 'GONE';
    if (said === 'NONE') return 'NO_VOICE';
    let heard = '';
    try {
      heard = await io.listen();
    } catch (e) {
      if (e === 'DENIED' || e === 'UNSUPPORTED') return io.gone() ? 'GONE' : e;
    }
    if (io.gone()) return 'GONE';
    const a = hearYesNo(heard);
    if (a) return a;
  }
  return 'UNSURE';
}

/** Which one sentence helps on the checkout screen right now. */
export type CheckoutStep = 'WAIT' | 'ADDRESS' | 'AREA' | 'HERE' | 'PRESCRIPTION' | 'READY' | 'READY_ONLINE';
export function checkoutStep(c: { hasAddress: boolean; serviceable: boolean; hereOk: boolean; quoted: boolean; rxMissing: boolean; cod: boolean }): CheckoutStep {
  if (!c.hasAddress) return 'ADDRESS';
  if (!c.serviceable) return 'AREA';
  if (!c.quoted) return 'WAIT';
  if (!c.hereOk) return 'HERE';
  if (c.rxMissing) return 'PRESCRIPTION';
  return c.cod ? 'READY' : 'READY_ONLINE';
}
