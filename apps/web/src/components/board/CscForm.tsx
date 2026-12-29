'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { BoardPoster, PosterKind } from '@fb/shared-types';
import { boardWords } from '@fb/shared-types/dist/board-words';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';

const input = 'mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body';

/** C273 — a CSC centre, a teacher or an organisation asks to post schemes and jobs. */
export function CscForm({ lang, poster }: { lang: Lang; poster: BoardPoster | null }): React.ReactNode {
  const w = boardWords[lang];
  const router = useRouter();
  const [f, setF] = useState({ kind: (poster?.kind ?? 'CSC') as PosterKind, name: poster?.name ?? '', centreNo: poster?.centreNo ?? '', villageText: poster?.villageText ?? '', about: poster?.about ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const csc = f.kind === 'CSC';

  async function send(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const empty = f.name.trim().length < 3 ? (csc ? w.cscName : w.otherName) : csc && !/^[A-Za-z0-9]{6,20}$/.test(f.centreNo.trim()) ? w.cscNo : f.villageText.trim().length < 2 ? w.village : null;
    if (empty) return setErr(w.fill(empty));
    setBusy(true);
    setErr(null);
    try {
      await call('/board/poster', { method: 'POST', body: { kind: f.kind, name: f.name.trim(), ...(csc ? { centreNo: f.centreNo.trim() } : {}), villageText: f.villageText.trim(), about: f.about.trim() || null } });
      router.refresh();
    } catch (x) {
      setErr(errText(x, lang));
    } finally {
      setBusy(false);
    }
  }
  const text = (k: 'name' | 'centreNo' | 'villageText', label: string, max: number): React.ReactNode => (
    <label className="block text-base">
      {label}
      <input name={k} className={input} value={f[k]} maxLength={max} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  return (
    <form onSubmit={(e) => void send(e)} noValidate className="fb-card space-y-4 p-4">
      <fieldset className="space-y-2">
        <legend className="sr-only">{w.cscTitle}</legend>
        {(['CSC', 'OTHER'] as const).map((k) => (
          <label key={k} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded border px-3 text-base ${f.kind === k ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2'}`}>
            <input type="radio" name="kind" checked={f.kind === k} onChange={() => setF({ ...f, kind: k })} />
            {w.cscKind[k]}
          </label>
        ))}
      </fieldset>
      {text('name', csc ? w.cscName : w.otherName, 120)}
      {csc ? text('centreNo', w.cscNo, 20) : null}
      {text('villageText', w.village, 120)}
      <label className="block text-base">
        {w.cscAbout} <span className="text-sm text-ink-3">({w.optional})</span>
        <textarea name="about" rows={3} className="mt-1 w-full rounded border border-line-2 bg-card p-3 text-body" value={f.about} maxLength={500} onChange={(e) => setF({ ...f, about: e.target.value })} />
      </label>
      {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
      <button type="submit" disabled={busy} className={buttonClass('primary', 'lg', true)}>
        {busy ? w.saving : w.register}
      </button>
    </form>
  );
}
