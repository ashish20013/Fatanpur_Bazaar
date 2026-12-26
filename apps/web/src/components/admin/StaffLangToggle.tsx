'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { savePrefs } from '@/lib/client';
import type { Lang } from '@/lib/i18n';

/** C28 — हिं / EN for the staff panel (its own cookie, so the shop's language is not touched). */
export function StaffLangToggle({ lang, title }: { lang: Lang; title: string }): React.ReactNode {
  const router = useRouter();
  const [pending, start] = useTransition();
  const set = (l: Lang): void => {
    if (l === lang || pending) return;
    void savePrefs({ staffLang: l }).then(() => start(() => router.refresh()));
  };
  return (
    <div role="group" aria-label={title} className={`flex h-10 shrink-0 items-center rounded-full border border-au-400/50 bg-em-900/40 p-1 ${pending ? 'opacity-70' : ''}`}>
      {(['hi', 'en'] as const).map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={lang === l}
          onClick={() => set(l)}
          className={`h-8 min-w-[40px] rounded-full px-2 text-sm font-semibold transition-colors duration-150 ${lang === l ? 'bg-au-300 text-em-900' : 'text-au-100'}`}
        >
          {l === 'hi' ? 'हिं' : 'EN'}
        </button>
      ))}
    </div>
  );
}
