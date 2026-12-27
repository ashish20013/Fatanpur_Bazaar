'use client';

import { useEffect, useRef, useState } from 'react';
import { imageRuleHint, type PhotoSubject, type ServicePhoto } from '@fb/shared-types';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl } from '@/lib/format';
import { call } from '@/lib/client';
import { checkImageFile } from '@/lib/image-check';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { feedback as nsFeedback } from '@/lib/i18n/ns/feedback';
import { buttonClass } from '../ui';

/** All my photos come with one request, however many jobs or tests are on the page. */
let mine: Promise<ServicePhoto[]> | null = null;
let at = 0;
const myPhotos = (): Promise<ServicePhoto[]> => {
  if (!mine || Date.now() - at > 15_000) {
    at = Date.now();
    mine = call<ServicePhoto[]>('/service-photos').catch(() => []);
  }
  return mine;
};

/** C234 — the owner's photo of one service: put, change, remove, and whether customers see it yet. */
export function PhotoPick({ lang, subject, id, name }: { lang: Lang; subject: PhotoSubject; id: number; name: string }): React.ReactNode {
  const t = pickNs(lang, { f: nsFeedback }).f;
  const [p, setP] = useState<ServicePhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    void myPhotos().then((all) => live && setP(all.find((x) => x.subject === subject && x.subjectId === id) ?? null));
    return () => {
      live = false;
    };
  }, [subject, id]);

  async function send(f: File): Promise<void> {
    setErr(null);
    const bad = await checkImageFile('services', f);
    if (bad) return setErr(bad);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('photo', f);
      const res = await fetch(`/api/bff/service-photos/${subject}/${id}`, { method: 'POST', body: fd, headers: { 'x-requested-with': 'fb-web' }, credentials: 'same-origin' });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: ServicePhoto; error?: { message: string; messageEn?: string } } | null;
      if (!res.ok || !json?.data) throw new Error((lang === 'en' ? json?.error?.messageEn : undefined) ?? json?.error?.message ?? '—');
      mine = null;
      setP(json.data);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const remove = (): void => {
    setBusy(true);
    void call(`/service-photos/${subject}/${id}`, { method: 'DELETE' })
      .then(() => {
        mine = null;
        setP(null);
      }, () => undefined)
      .finally(() => setBusy(false));
  };

  return (
    <div className="flex items-start gap-3">
      {p && p.status !== 'REJECTED' ? (
        // eslint-disable-next-line @next/next/no-img-element -- made at its final size by our own server
        <img src={imageUrl(p.sm, PUBLIC_API_URL) ?? undefined} width={300} height={300} alt={name} className="h-20 w-20 shrink-0 rounded-lg object-cover" />
      ) : null}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} aria-label={`${p ? t.photoChange : t.photoAdd}: ${name}`} onClick={() => file.current?.click()} className={buttonClass('secondary', 'sm')}>
            {busy ? t.photoSending : p ? t.photoChange : t.photoAdd}
          </button>
          {p ? (
            <button type="button" disabled={busy} aria-label={`${t.photoRemove}: ${name}`} onClick={remove} className={`${buttonClass('ghost', 'sm')} text-danger`}>
              {t.photoRemove}
            </button>
          ) : null}
        </div>
        <p className={`text-sm ${p?.status === 'REJECTED' ? 'text-danger' : 'text-ink-3'}`}>{!p ? imageRuleHint('services', lang) : p.status === 'PENDING' ? t.photoWait : p.status === 'REJECTED' ? t.photoNo(p.reason ?? '') : t.photoOk}</p>
        {err ? <p role="alert" className="text-sm text-danger">{err}</p> : null}
      </div>
      <input
        ref={file}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-label={`${t.photo}: ${name}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void send(f);
        }}
      />
    </div>
  );
}
