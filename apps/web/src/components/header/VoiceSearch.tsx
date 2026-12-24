'use client';

import { useEffect, useRef, useState } from 'react';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { header as nsHeader } from '@/lib/i18n/ns/header';
import { listen, type Listening } from '@/lib/speech';
import { Icon } from '../icons';

/** The "listening…" sheet of the header search. Loaded on the first tap of the mic: every page has the search box, few people speak. */
export default function VoiceSearch({ lang, onText, onDone, onClose }: { lang: Lang; onText: (t: string) => void; onDone: (t: string) => void; onClose: () => void }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, header: nsHeader });
  const [heard, setHeard] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const rec = useRef<Listening | null>(null);
  useEffect(() => {
    rec.current = listen(lang, {
      text: (x) => {
        setHeard(x);
        onText(x);
      },
      done: (x) => {
        onClose();
        onDone(x);
      },
      problem: (p) => setNote(p === 'UNSUPPORTED' ? t.header.voiceUnsupported : p === 'DENIED' ? t.header.voiceDenied : t.header.voiceNothing),
    });
    return () => rec.current?.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(onClose, 4000);
    return () => clearTimeout(id);
  }, [note]); // eslint-disable-line react-hooks/exhaustive-deps

  if (note)
    return (
      <p role="status" className="absolute left-2 right-2 top-[calc(100%+6px)] z-10 rounded-lg bg-ink px-3 py-2 text-sm text-white shadow-2">
        {note}
      </p>
    );
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#0b2618]/70 sm:items-center" role="dialog" aria-modal="true" aria-label={t.header.listening}>
      <div className="fb-sheet w-full max-w-sm rounded-t-[22px] bg-card px-6 pb-8 pt-7 text-center shadow-3 sm:rounded-[22px]">
        <div className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-em-700 text-au-200" style={{ animation: 'fb-pulse 1.4s ease-out infinite' }}>
          <Icon name="microphone" size={34} />
        </div>
        <p className="fb-display mt-5 text-2xl text-ink">{t.header.listening}</p>
        <p className="mt-2 min-h-[1.6em] text-lg font-semibold text-em-700" aria-live="polite">
          {heard || t.header.voiceHint}
        </p>
        <button type="button" onClick={onClose} className="mt-5 h-11 rounded-full border border-line-2 px-6 text-base font-semibold text-ink-2">
          {t.common.cancel}
        </button>
      </div>
    </div>
  );
}
