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
 */
export function SearchBar({ lang, initial = '' }: { lang: Lang; initial?: string }): React.ReactNode {
  const t = pickNs(lang, { header: nsHeader });
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [mic, setMic] = useState(false);
  const go = (text: string): void => {
    const s = text.trim().slice(0, 60);
    if (s.length >= 2) router.push(`/khoj?q=${encodeURIComponent(s)}`);
  };

  return (
    <div className="relative min-w-0 flex-1">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go(q);
        }}
        className="flex h-12 items-center gap-1 rounded-full border border-au-300/60 bg-card pl-4 pr-1 shadow-1 focus-within:border-au-500 focus-within:shadow-gold"
      >
        <Icon name="search" size={20} className="shrink-0 text-em-700" />
        <input
          type="search"
          enterKeyHint="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.header.searchPlaceholder}
          aria-label={t.header.searchShort}
          className="h-full min-w-0 flex-1 bg-transparent px-2 text-body text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
        />
        <button
          type="button"
          onClick={() => setMic(true)}
          aria-label={t.header.voice}
          title={t.header.voice}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-em-700 text-au-200 transition-colors duration-150 hover:bg-em-600"
        >
          <Icon name="microphone" size={20} />
        </button>
      </form>
      {mic ? <VoiceSearch lang={lang} onText={setQ} onDone={go} onClose={() => setMic(false)} /> : null}
    </div>
  );
}
