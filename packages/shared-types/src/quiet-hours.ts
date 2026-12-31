/**
 * C293 — the night when no phone makes a sound: no push, no ringing, no calls. What came in waits in the bell list.
 * Two things still get through: a ride's SOS, and a consultation whose hour the patient has booked and paid for.
 */
export interface QuietHours {
  on: boolean;
  /** HH:MM, India time; `from` = `till` is no night at all */
  from: string;
  till: string;
}

type Raw = Record<string, string | null | undefined>;
export const quietHours = (s: Raw): QuietHours => ({ on: s.quiet_hours_enabled === '1' || s.quiet_hours_enabled === 'true', from: s.quiet_hours_from || '23:00', till: s.quiet_hours_till || '04:00' });

const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export function isQuiet(q: QuietHours, at: number = Date.now()): boolean {
  if (!q.on) return false;
  const now = Math.floor(at / 60_000 + 330) % 1440;
  const [from, till] = [minutes(q.from), minutes(q.till)];
  return from <= till ? now >= from && now < till : now >= from || now < till;
}

/** When this night is over; null when it is day. */
export function quietEnds(q: QuietHours, at: number = Date.now()): Date | null {
  if (!isQuiet(q, at)) return null;
  const now = Math.floor(at / 60_000 + 330) % 1440;
  return new Date(Math.floor(at / 60_000) * 60_000 + ((minutes(q.till) - now + 1440) % 1440) * 60_000);
}

const clock = (hhmm: string, hi: boolean): string => {
  const m = minutes(hhmm);
  const h = Math.floor(m / 60);
  const t = `${h % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, '0')}` : ''}`;
  if (!hi) return `${t} ${h < 12 ? 'am' : 'pm'}`;
  return `${h < 4 || h >= 20 ? 'रात' : h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : 'शाम'} ${t}`;
};
export const quietText = (q: QuietHours, lang: 'hi' | 'en'): string =>
  lang === 'hi' ? `${clock(q.from, true)} से ${clock(q.till, true)} बजे तक कॉल बंद रहती है। चैट में लिख दें, जवाब मिल जाएगा।` : `Calls are closed from ${clock(q.from, false)} to ${clock(q.till, false)}. Write in the chat and you will get an answer.`;
