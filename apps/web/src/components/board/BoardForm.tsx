'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { BOARD_PATH, needsPoster, type BoardKind, type BoardPost, type VillageOption } from '@fb/shared-types';
import { boardBody, boardDraft, boardFields, boardMissing, type BoardField } from '@fb/shared-types/dist/board-form';
import { boardWords } from '@fb/shared-types/dist/board-words';
import { ClientError, call, errText } from '@/lib/client';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl } from '@/lib/format';
import { acquireFix, registerFix } from '@/lib/gps';
import type { Lang } from '@/lib/i18n';
import { checkImageFile } from '@/lib/image-check';
import { upload } from '../admin/admin-client';
import { buttonClass } from '../ui';

const input = 'mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body';
/** The server wants 100 m or better and a reading of the last 15 minutes. */
const STANDING = { readings: 6, timeoutMs: 25_000, maxAgeMs: 30_000, thresholdM: 100 };

/** C273 — write a post or change one. The questions come from shared-types, the same as in the app. */
export function BoardForm({ kind, lang, villages, post }: { kind: BoardKind; lang: Lang; villages: VillageOption[]; post?: BoardPost }): React.ReactNode {
  const w = boardWords[lang];
  const router = useRouter();
  const [d, setD] = useState(() => boardDraft(kind, post));
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(post?.photo ? imageUrl(post.photo.sm, PUBLIC_API_URL) : null);
  const [fix, setFix] = useState<{ id: number; m: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; field?: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const fields = boardFields(kind, w, d, Boolean(post));
  const set = (k: string, v: string): void => {
    setErr(null);
    setD((x) => ({ ...x, [k]: v }));
  };

  function fail(text: string, field?: string): void {
    setErr({ text, field });
    form.current?.querySelector<HTMLElement>(`[name="${field ?? ''}"]`)?.focus();
  }

  async function stand(): Promise<void> {
    setErr(null);
    setLocating(true);
    const r = await acquireFix(STANDING);
    const id = r.ok ? await registerFix(r.fix, 'OTHER') : null;
    setLocating(false);
    if (r.ok && id) return setFix({ id, m: Math.round(r.fix.accuracyM) });
    setErr({ text: !r.ok && r.reason === 'DENIED' ? w.placeDenied : w.placeBad });
  }

  async function choose(f: File): Promise<void> {
    const bad = await checkImageFile('board', f);
    if (bad) return setErr({ text: bad });
    setErr(null);
    setPhoto(f);
    setPreview(URL.createObjectURL(f));
  }
  async function dropPhoto(): Promise<void> {
    setPhoto(null);
    setPreview(null);
    if (post?.photo) await call(`/board/posts/${post.id}/photo`, { method: 'DELETE' }).catch((e: unknown) => setErr({ text: errText(e, lang) }));
  }

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    const missing = boardMissing(fields, d);
    if (missing) return fail(w.fill(missing.label), missing.key);
    if (kind === 'LAND' && !post && !fix) return fail(w.standHere);
    setBusy(true);
    setErr(null);
    let saved = post;
    try {
      const body = { ...boardBody(fields, d), ...(fix && !post ? { deviceFixId: fix.id } : {}) };
      saved = await call<BoardPost>(post ? `/board/posts/${post.id}` : `/board/${BOARD_PATH[kind]}`, { method: post ? 'PATCH' : 'POST', body });
      if (photo) {
        const fd = new FormData();
        fd.append('photo', photo);
        await upload(`/board/posts/${saved.id}/photo`, fd);
      }
      router.push(`/mera/posts?done=${saved.own?.status === 'PENDING' ? 'wait' : 'live'}#p${saved.id}`);
      router.refresh();
    } catch (x) {
      setBusy(false);
      // the words are in, only the photo failed: go on from there, or the next press would post it twice
      if (saved && !post) router.replace(`/mera/posts/${saved.id}`);
      fail(errText(x, lang), x instanceof ClientError ? x.field : undefined);
    }
  }

  const label = (f: BoardField): React.ReactNode => (
    <>
      {f.label}
      {f.needed ? null : <span className="text-sm text-ink-3"> ({w.optional})</span>}
    </>
  );
  const one = (f: BoardField): React.ReactNode => {
    const bad = err?.field === f.key ? { 'aria-invalid': true } : {};
    const hint = f.hint ? <span className="block text-sm text-ink-3">{f.hint}</span> : null;
    if (f.kind === 'choice')
      return (
        <fieldset key={f.key} className="flex flex-wrap gap-2">
          <legend className="mb-1 text-base">{f.label}</legend>
          {f.options!.map((o) => (
            <label key={o.value} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded border px-3 text-base ${d[f.key] === o.value ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2'}`}>
              <input type="radio" name={f.key} value={o.value} checked={d[f.key] === o.value} onChange={() => set(f.key, o.value)} />
              {o.label}
            </label>
          ))}
        </fieldset>
      );
    if (f.kind === 'village')
      return (
        <div key={f.key} className="space-y-2">
          <label className="block text-base">
            {f.label}
            <select name="villageId" className={input} value={d.villageId} onChange={(e) => set('villageId', e.target.value)} {...bad}>
              <option value="">{w.otherVillage}</option>
              {villages.map((v) => (
                <option key={v.id} value={v.id}>
                  {lang === 'hi' ? (v.nameHi ?? v.name) : v.name}
                </option>
              ))}
            </select>
          </label>
          {d.villageId ? null : <input name="villageText" aria-label={w.otherVillage} placeholder={w.otherVillage} className={input} value={d.villageText ?? ''} maxLength={120} onChange={(e) => set('villageText', e.target.value)} />}
        </div>
      );
    if (f.kind === 'long')
      return (
        <label key={f.key} className="block text-base">
          {label(f)}
          {hint}
          <textarea name={f.key} rows={4} className="mt-1 w-full rounded border border-line-2 bg-card p-3 text-body" value={d[f.key] ?? ''} maxLength={f.max} onChange={(e) => set(f.key, e.target.value)} {...bad} />
        </label>
      );
    return (
      <label key={f.key} className="block text-base">
        {label(f)}
        {hint}
        <input name={f.key} className={input} type={f.kind === 'day' ? 'date' : f.kind === 'link' ? 'url' : 'text'} inputMode={f.kind === 'number' ? 'decimal' : undefined} value={d[f.key] ?? ''} maxLength={f.max} onChange={(e) => set(f.key, f.kind === 'number' ? e.target.value.replace(/[^\d.]/g, '') : e.target.value)} {...bad} />
      </label>
    );
  };

  return (
    <form ref={form} onSubmit={(e) => void submit(e)} noValidate className="fb-card space-y-4 p-4">
      {kind === 'LAND' && !post ? (
        <div className="space-y-2 rounded bg-em-50 p-3">
          <p className="text-base">{w.standHere}</p>
          <button type="button" disabled={locating} onClick={() => void stand()} className={buttonClass(fix ? 'secondary' : 'primary', 'lg', true)}>
            {locating ? w.takingPlace : w.takePlace}
          </button>
          {fix ? <p role="status" className="text-base font-semibold text-em-700">{w.placeTaken(fix.m)}</p> : null}
        </div>
      ) : null}
      {fields.map(one)}
      {needsPoster(kind) ? null : (
        <div className="space-y-2">
          <p className="text-base">
            {w.photo} <span className="text-sm text-ink-3">({w.optional})</span>
          </p>
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- his own file, not sent yet */}
            {preview ? <img src={preview} alt="" width={80} height={80} className="h-20 w-20 rounded-lg object-cover" /> : null}
            <button type="button" onClick={() => file.current?.click()} className={buttonClass('secondary', 'md')}>
              {preview ? w.photoChange : w.photo}
            </button>
            {preview ? (
              <button type="button" onClick={() => void dropPhoto()} className={`${buttonClass('ghost', 'sm')} text-danger`}>
                {w.photoRemove}
              </button>
            ) : null}
          </div>
          <p className="text-sm text-ink-3">{w.photoHint}</p>
          <input
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-label={w.photo}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void choose(f);
            }}
          />
        </div>
      )}
      {err ? <p role="alert" className="text-base font-semibold text-danger">{err.text}</p> : null}
      <button type="submit" disabled={busy || locating} className={buttonClass('primary', 'lg', true)}>
        {busy ? w.saving : post ? w.save : w.send}
      </button>
    </form>
  );
}
