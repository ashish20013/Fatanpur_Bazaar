'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { savePrefs } from '@/lib/client';
import type { Lang } from '@/lib/i18n';

/** One tap switches Hindi ⇄ English (Hindi is the default), remembered for a year. On a phone only the other language shows, in its own script (C223). */
export function LangToggle({ lang, title }: { lang: Lang; title: string }): React.ReactNode {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (l: Lang): void => {
    if (l === lang || pending) return;
    void savePrefs({ lang: l }).then(() => start(() => router.refresh()));
  };
  return (
    <div role="group" aria-label={title} className={`flex h-10 shrink-0 items-center rounded-full border border-au-400/50 bg-em-900/40 lg:h-11 lg:p-1 ${pending ? 'opacity-70' : ''}`}>
      {(['hi', 'en'] as const).map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={lang === l}
          onClick={() => set(l)}
          className={`h-full min-w-9 rounded-full text-sm font-semibold transition-colors duration-150 lg:h-9 lg:min-w-[42px] lg:px-2.5 ${lang === l ? 'bg-au-300 text-em-900 max-lg:hidden' : 'text-au-100'}`}
        >
          {l === 'hi' ? 'हिं' : 'EN'}
        </button>
      ))}
    </div>
  );
}
