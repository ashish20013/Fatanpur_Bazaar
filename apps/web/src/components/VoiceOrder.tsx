'use client';

import { useEffect, useRef, useState } from 'react';
import { askYesNo } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { voiceGuide as nsVoiceGuide } from '@/lib/i18n/ns/voiceGuide';
import type { Listening, SpeechProblem } from '@/lib/speech';
import { Icon } from './icons';
import { buttonClass } from './ui';

/**
 * v2 P11c (C168, A45) — cash orders only: the whole order is read out AND shown, then "हाँ" places it.
 * The sheet covers the page, so nothing about the order can change between the question and the answer; the server
 * refuses the order anyway if its total is not the one that was spoken.
 */
export function VoiceOrder({ lang, ask, disabled, onYes }: { lang: Lang; ask: string; disabled: boolean; onYes: () => Promise<string | null> }): React.ReactNode {
  const l = lang === 'en' ? 'en' : 'hi';
  const t = pickNs(lang, { t: nsVoiceGuide }).t;
  const [phase, setPhase] = useState<'speaking' | 'hearing' | 'placing' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = useRef(0); // the current try; a finished or left one can never order
  const mic = useRef<Listening | null>(null);
  const dialog = useRef<HTMLButtonElement>(null);
  const stop = (): void => {
    run.current++;
    mic.current?.abort();
    void import('@/lib/say').then((m) => m.hush());
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (phase) dialog.current?.focus();
  }, [phase === null]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start(): Promise<void> {
    const me = ++run.current;
    const gone = (): boolean => run.current !== me;
    setNote(null);
    setPhase('speaking');
    const [{ say }, { listen }] = await Promise.all([import('@/lib/say'), import('@/lib/speech')]);
    const answer = await askYesNo(
      {
        gone,
        speak: (s) => {
          if (!gone()) setPhase('speaking');
          return say(s, l);
        },
        listen: () =>
          new Promise<string>((resolve, reject) => {
            setPhase('hearing');
            mic.current = listen(l, { text: () => undefined, done: resolve, problem: (p: SpeechProblem) => reject(p) });
          }),
      },
      { ask, again: t.again },
    );
    if (gone()) return;
    let msg: string | null = null;
    if (answer === 'YES') {
      setPhase('placing');
      msg = await onYes();
      if (msg === null || gone()) return; // the order page is opening
    } else if (answer !== 'GONE') msg = { NO: t.saidNo, UNSURE: t.unsure, NO_VOICE: t.noVoice, DENIED: t.denied, UNSUPPORTED: t.unsupported }[answer];
    setPhase(null);
    setNote(msg);
    if (msg && answer !== 'NO_VOICE') void say(msg, l);
  }

  return (
    <div>
      <button type="button" disabled={disabled || phase !== null} onClick={() => void start()} className={buttonClass('secondary', 'lg', true)}>
        <Icon name="microphone" size={20} /> {t.voiceOrder}
      </button>
      {note ? <p role="alert" className="mt-2 text-base font-semibold text-ink">{note}</p> : null}
      {phase ? (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#0b2618]/70 sm:items-center" role="dialog" aria-modal="true" aria-label={t.voiceOrder}>
          <div className="fb-sheet w-full max-w-sm space-y-4 rounded-t-[22px] bg-card px-6 pb-8 pt-7 text-center shadow-3 sm:rounded-[22px]">
            <div className={`mx-auto grid h-20 w-20 place-items-center rounded-full ${phase === 'hearing' ? 'bg-em-700 text-au-200' : 'bg-paper-2 text-em-700'}`}>
              <Icon name={phase === 'hearing' ? 'microphone' : 'speakerphone'} size={34} />
            </div>
            <p className="fb-display text-2xl text-ink" aria-live="polite">
              {phase === 'hearing' ? t.hearing : phase === 'placing' ? t.placing : t.speaking}
            </p>
            <p className="text-lg text-ink">{ask}</p>
            {phase === 'placing' ? null : (
              <button
                ref={dialog}
                type="button"
                className={buttonClass('secondary', 'lg', true)}
                onClick={() => {
                  stop();
                  setPhase(null);
                }}
              >
                {t.cancel}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
