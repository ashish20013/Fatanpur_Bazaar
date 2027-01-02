'use client';

import { useState } from 'react';
import type { NotifyChoice } from '@fb/shared-types';
import { notifyWords } from '@fb/shared-types/dist/notify-topics';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';

export function NotifyChoices({ lang, start }: { lang: Lang; start: NotifyChoice[] }): React.ReactNode {
  const w = notifyWords[lang];
  const [rows, setRows] = useState(start);
  const [error, setError] = useState('');

  const choose = async (topic: NotifyChoice['topic'], on: boolean): Promise<void> => {
    const before = rows;
    setError('');
    setRows(rows.map((r) => (r.topic === topic ? { topic, on } : r)));
    try {
      setRows(await call<NotifyChoice[]>('/users/me/notification-choices', { method: 'PATCH', body: { topic, on } }));
    } catch (e) {
      setRows(before);
      setError(errText(e, lang));
    }
  };

  return (
    <details className="fb-card mb-4">
      <summary className="flex min-h-12 cursor-pointer items-center px-3 font-semibold">{w.title}</summary>
      <div className="border-t border-line px-3 pb-2">
        <p className="py-2 text-base text-ink-2">
          {w.lead} {w.always}
        </p>
        {rows.map((r) => (
          <label key={r.topic} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 border-t border-line text-body">
            {w.topics[r.topic]}
            <input type="checkbox" role="switch" className="h-6 w-6 shrink-0" checked={r.on} onChange={(e) => void choose(r.topic, e.target.checked)} />
          </label>
        ))}
        {error ? (
          <p role="alert" className="py-2 text-base text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </details>
  );
}
