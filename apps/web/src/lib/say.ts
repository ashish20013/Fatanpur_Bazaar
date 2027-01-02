import type { Spoken } from '@fb/shared-types';

/** v2 P11c — the browser's own voice (speechSynthesis). Nothing is sent to our server. */
const synth = (): SpeechSynthesis | null => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);
let finish: ((r: Spoken) => void) | null = null;
const held: { u?: SpeechSynthesisUtterance } = {}; // Chrome drops the end event of an utterance nobody holds

/** Chrome fills the list a moment after the first question. */
async function voiceFor(s: SpeechSynthesis, lang: 'hi' | 'en'): Promise<SpeechSynthesisVoice | null | 'UNKNOWN'> {
  for (let i = 0; i < 10 && !s.getVoices().length; i++) await new Promise((r) => setTimeout(r, 100));
  const all = s.getVoices();
  if (!all.length) return 'UNKNOWN';
  const of = (p: string): SpeechSynthesisVoice | undefined => all.find((v) => v.lang.replace('_', '-').toLowerCase().startsWith(p));
  return (lang === 'en' ? (of('en-in') ?? of('en')) : of('hi')) ?? null;
}

export function hush(): void {
  finish?.('STOPPED');
  synth()?.cancel();
}

/** Resolves when the speaking is over: see `Spoken`. */
export async function say(text: string, lang: 'hi' | 'en'): Promise<Spoken> {
  hush();
  const s = synth();
  if (!s) return 'NONE';
  return new Promise<Spoken>((resolve) => {
    let started = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const end = (r: Spoken): void => {
      if (finish !== end) return;
      finish = null;
      held.u = undefined;
      timers.forEach(clearTimeout);
      resolve(r);
    };
    finish = end;
    void voiceFor(s, lang).then((v) => {
      if (finish !== end) return;
      if (v === null) return end('NONE');
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === 'en' ? 'en-IN' : 'hi-IN';
      if (v !== 'UNKNOWN') u.voice = v;
      u.rate = 0.95;
      u.onstart = () => {
        started = true;
      };
      u.onend = () => end('DONE');
      // 'not-allowed': a page may not speak before the first touch — silence, not a missing voice
      u.onerror = (e) => end(e.error === 'not-allowed' || e.error === 'interrupted' || e.error === 'canceled' ? 'STOPPED' : 'NONE');
      held.u = u;
      s.speak(u);
      // some phones accept the text and stay silent, or never say they are done
      timers.push(setTimeout(() => !started && (end('NONE'), s.cancel()), 5000), setTimeout(() => (end('NONE'), s.cancel()), 8000 + text.length * 200));
    });
  });
}

const KEY = 'fb_say';
export function autoSay(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
export function setAutoSay(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // private mode: it holds until the page is closed
  }
}
