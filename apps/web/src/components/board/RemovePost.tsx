'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { boardWords } from '@fb/shared-types/dist/board-words';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';

/** Asked once more before it goes: a removed post does not come back. */
export function RemovePost({ id, lang, label }: { id: number; lang: Lang; label?: string }): React.ReactNode {
  const w = boardWords[lang];
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!ask)
    return (
      <button type="button" onClick={() => setAsk(true)} className={`${buttonClass('ghost', 'sm')} text-danger`}>
        {label ?? w.remove}
      </button>
    );
  return (
    <span className="flex flex-wrap items-center gap-2 text-base">
      {w.removeAsk}
      <button type="button" onClick={() => void call(`/board/posts/${id}`, { method: 'DELETE' }).then(() => router.refresh(), (e: unknown) => setErr(errText(e, lang)))} className={buttonClass('danger', 'sm')}>
        {w.remove}
      </button>
      <button type="button" onClick={() => setAsk(false)} className={buttonClass('ghost', 'sm')}>
        {lang === 'hi' ? 'नहीं' : 'No'}
      </button>
      {err ? <span role="alert" className="text-danger">{err}</span> : null}
    </span>
  );
}
