/** The browser's own speech recognition (Chrome on Android has it). One sentence per start: it stops by itself at a pause. */
interface Recognizer {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type Ctor = new () => Recognizer;
const ctor = (): Ctor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export type SpeechProblem = 'UNSUPPORTED' | 'DENIED' | 'NOTHING';
export interface Listening {
  stop: () => void;
  abort: () => void;
}
export function listen(lang: 'hi' | 'en', on: { text: (t: string) => void; done: (t: string) => void; problem: (p: SpeechProblem) => void }): Listening | null {
  const C = ctor();
  if (!C) {
    on.problem('UNSUPPORTED');
    return null;
  }
  const r = new C();
  r.lang = lang === 'en' ? 'en-IN' : 'hi-IN';
  r.interimResults = true;
  r.maxAlternatives = 1;
  r.continuous = false;
  let heard = '';
  let over = false; // exactly one of done / problem is told, whatever order the browser fires in
  r.onresult = (e) => {
    heard = Array.from(e.results, (x) => x[0]?.transcript ?? '').join(' ').trim();
    on.text(heard);
  };
  r.onerror = (e) => {
    if (over) return;
    over = true;
    if (e.error === 'aborted') on.done('');
    else on.problem(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'DENIED' : 'NOTHING');
  };
  r.onend = () => {
    if (over) return;
    over = true;
    if (heard) on.done(heard);
    else on.problem('NOTHING');
  };
  try {
    r.start();
  } catch {
    on.problem('NOTHING');
    return null;
  }
  return {
    stop: () => {
      r.stop();
      // a browser that never answers must not leave the page "listening" for ever
      setTimeout(() => r.onend?.(), 3000);
    },
    abort: () => r.abort(),
  };
}
