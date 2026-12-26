'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';

/** same key as lib/say.ts, read here so that a page nobody listens to loads no voice code */
const wanted = (): boolean => {
  try {
    return localStorage.getItem('fb_say') === '1';
  } catch {
    return false;
  }
};

/**
 * v2 P11c (C168, A45) — "सुनें": the phone says what to do on this screen. With "speak by itself" on, it does so whenever
 * `step` changes (not on every change of an amount). The voice code loads only when it is needed.
 */
export function GuideBar({ lang, text, step = '', words, now = false, className = '' }: { lang: 'hi' | 'en'; text: string; step?: string; words: { listen: string; stop: string; auto: string; noVoice: string }; now?: boolean; className?: string }): React.ReactNode {
  const [on, setOn] = useState(false);
  const [auto, setAuto] = useState<boolean | null>(null); // null = not asked for yet: only the button shows
  const [mute, setMute] = useState(false);
  const latest = useRef(text);
  latest.current = text;
  const used = useRef(false); // leaving a page that never spoke loads nothing

  async function speak(byItself: boolean): Promise<void> {
    if (byItself && !now && !wanted()) return;
    const m = await import('@/lib/say');
    used.current = true;
    setAuto(m.autoSay());
    setMute(false);
    setOn(true);
    const r = await m.say(latest.current, lang);
    setOn(false);
    if (r === 'NONE' && !byItself) setMute(true);
  }
  const stop = (): void => void import('@/lib/say').then((m) => m.hush());
  useEffect(() => {
    const id = setTimeout(() => void speak(true), 500);
    return () => {
      clearTimeout(id);
      if (used.current) stop();
    };
  }, [step, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${className}`}>
      <button type="button" onClick={() => (on ? stop() : void speak(false))} className="inline-flex min-h-12 items-center gap-2 rounded-full border border-em-600 bg-card px-4 text-base font-semibold text-em-700">
        <Icon name={on ? 'x' : 'speakerphone'} size={20} /> {on ? words.stop : words.listen}
      </button>
      {auto === null ? null : (
        <label className="flex min-h-12 items-center gap-2 text-base">
          <input
            type="checkbox"
            className="h-5 w-5 accent-em-700"
            checked={auto}
            onChange={(e) => {
              const v = e.target.checked;
              setAuto(v);
              void import('@/lib/say').then((m) => m.setAutoSay(v));
            }}
          />
          {words.auto}
        </label>
      )}
      {mute ? <p role="status" className="w-full text-base text-danger">{words.noVoice}</p> : null}
    </div>
  );
}
