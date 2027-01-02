'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { header as nsHeader } from '@/lib/i18n/ns/header';
import { Icon } from '../icons';

const VoiceSearch = dynamic(() => import('./VoiceSearch'), { ssr: false });

/**
 * Search box + microphone. Voice is the easiest way in for people who find typing Hindi hard:
 * tap the mic, say "आलू" — the words land in the box and the search runs. Falls back politely
 * where the browser has no speech support.
 *
 * C223 — on a phone it is a short box in a one-line header; touching it opens it over the whole line.
 */
export function SearchBar({ lang, initial = '' }: { lang: Lang; initial?: string }): React.ReactNode {
  const t = pickNs(lang, { header: nsHeader });
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [mic, setMic] = useState(false);
  const [wide, setWide] = useState(false);
  const go = (text: string): void => {
    const s = text.trim().slice(0, 60);
    if (s.length < 2) return;
    setWide(false);
    router.push(`/khoj?q=${encodeURIComponent(s)}`);
  };

  return (
    <div
      onBlur={(e) => e.currentTarget.contains(e.relatedTarget) || setWide(false)}
      className={`flex min-w-0 flex-1 items-center gap-1 lg:relative lg:block ${wide ? 'fb-wide' : ''}`}
    >
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go(q);
        }}
        className="relative flex h-11 min-w-0 flex-1 items-center rounded-full border border-au-300/60 bg-card pl-2.5 pr-1 shadow-1 max-[349px]:pl-1.5 lg:h-12 lg:gap-1 lg:pl-4 focus-within:border-au-500 focus-within:shadow-gold"
      >
        <Icon name="search" size={20} className={`shrink-0 text-em-700 ${wide ? '' : 'max-lg:h-4 max-lg:w-4 max-[349px]:h-[14px] max-[349px]:w-[14px]'}`} />
        {wide || q ? null : (
          <span aria-hidden="true" className="pointer-events-none absolute left-8 text-[15px] text-ink-3 max-[349px]:left-[23px] max-[349px]:text-[13px] lg:hidden">
            {t.header.find}
          </span>
        )}
        <input
          type="search"
          enterKeyHint="search"
          value={q}
          onFocus={() => setWide(true)}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.header.searchPlaceholder}
          aria-label={t.header.searchShort}
          className={`h-full min-w-0 flex-1 bg-transparent px-1.5 text-body text-ink outline-none placeholder:text-ink-3 lg:px-2 ${wide ? '' : 'max-lg:placeholder:text-transparent'} [&::-webkit-search-cancel-button]:hidden`}
        />
        <button
          type="button"
          onClick={() => setMic(true)}
          aria-label={t.header.voice}
          title={t.header.voice}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-em-700 max-[349px]:h-[30px] max-[349px]:w-[30px] lg:h-10 lg:w-10 text-au-200 transition-colors duration-150 hover:bg-em-600"
        >
          <Icon name="microphone" size={20} />
        </button>
      </form>
      {wide ? (
        <button type="button" aria-label={t.header.shut} onClick={() => setWide(false)} className="grid h-11 w-11 shrink-0 place-items-center text-xl text-white lg:hidden">
          <Icon name="x" size={16} />
        </button>
      ) : null}
      {mic ? <VoiceSearch lang={lang} onText={setQ} onDone={go} onClose={() => setMic(false)} /> : null}
    </div>
  );
}
