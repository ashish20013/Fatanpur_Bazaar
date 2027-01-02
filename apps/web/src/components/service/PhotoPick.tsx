'use client';

import { useEffect, useRef, useState } from 'react';
import { imageRuleHint, type PhotoSubject, type ServicePhoto, type ServiceVideo } from '@fb/shared-types';
import { youtubeId } from '@fb/shared-types/dist/how-videos';
import { listingWords } from '@fb/shared-types/dist/listing-words';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl } from '@/lib/format';
import { call, errText } from '@/lib/client';
import { checkImageFile } from '@/lib/image-check';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { feedback as nsFeedback } from '@/lib/i18n/ns/feedback';
import { buttonClass } from '../ui';

/** All my photos (or videos) come with one request, however many jobs or tests are on the page. */
function shared<T>(path: string): { get: () => Promise<T[]>; drop: () => void } {
  let mine: Promise<T[]> | null = null;
  let at = 0;
  return {
    get: () => {
      if (!mine || Date.now() - at > 15_000) {
        at = Date.now();
        mine = call<T[]>(path).catch(() => []);
      }
      return mine;
    },
    drop: () => void (mine = null),
  };
}
const photos = shared<ServicePhoto>('/service-photos');
const videos = shared<ServiceVideo>('/service-videos');

/** The photo of one thing he has listed, sent to the server. */
export async function sendPhoto(lang: Lang, subject: PhotoSubject, id: number, f: File): Promise<ServicePhoto> {
  const fd = new FormData();
  fd.append('photo', f);
  const res = await fetch(`/api/bff/service-photos/${subject}/${id}`, { method: 'POST', body: fd, headers: { 'x-requested-with': 'fb-web' }, credentials: 'same-origin' });
  const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: ServicePhoto; error?: { message: string; messageEn?: string } } | null;
  if (!res.ok || !json?.data) throw new Error((lang === 'en' ? json?.error?.messageEn : undefined) ?? json?.error?.message ?? '—');
  photos.drop();
  return json.data;
}
/** C312 — its YouTube link; null takes it away. */
export async function sendVideo(subject: PhotoSubject, id: number, link: string | null): Promise<ServiceVideo | null> {
  const r = await call<{ video: ServiceVideo | null }>(`/service-videos/${subject}/${id}`, { method: 'PUT', body: { link } });
  videos.drop();
  return r.video;
}

/** C234, C312 — the owner's photo and video of one service: put, change, remove, and whether customers see it yet. */
export function PhotoPick({ lang, subject, id, name, now = null }: { lang: Lang; subject: PhotoSubject; id: number; name: string; now?: string | null }): React.ReactNode {
  const t = pickNs(lang, { f: nsFeedback }).f;
  const [p, setP] = useState<ServicePhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    void photos.get().then((all) => live && setP(all.find((x) => x.subject === subject && x.subjectId === id) ?? null));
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
      setP(await sendPhoto(lang, subject, id, f));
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
        photos.drop();
        setP(null);
      }, () => undefined)
      .finally(() => setBusy(false));
  };

  return (
    <div className="flex items-start gap-3">
      {p && p.status !== 'REJECTED' ? (
        // eslint-disable-next-line @next/next/no-img-element -- made at its final size by our own server
        <img src={imageUrl(p.sm, PUBLIC_API_URL) ?? undefined} width={300} height={300} alt={name} className="h-20 w-20 shrink-0 rounded-lg object-cover" />
      ) : now ? (
        // eslint-disable-next-line @next/next/no-img-element -- the picture the catalog has of it
        <img src={imageUrl(now, PUBLIC_API_URL) ?? undefined} width={300} height={300} alt={name} className="h-20 w-20 shrink-0 rounded-lg object-cover" />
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
        <VideoPick lang={lang} subject={subject} id={id} name={name} />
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

/** C312 — the YouTube link that goes with the photo. */
function VideoPick({ lang, subject, id, name }: { lang: Lang; subject: PhotoSubject; id: number; name: string }): React.ReactNode {
  const w = listingWords[lang];
  const [v, setV] = useState<ServiceVideo | null>(null);
  const [link, setLink] = useState<string | null>(null); // null = the field is closed
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void videos.get().then((all) => live && setV(all.find((x) => x.subject === subject && x.subjectId === id) ?? null));
    return () => {
      live = false;
    };
  }, [subject, id]);
  const save = (to: string | null): void => {
    if (to !== null && !youtubeId(to)) return setErr(w.videoBad);
    setBusy(true);
    setErr(null);
    void sendVideo(subject, id, to)
      .then((r) => {
        setV(r);
        setLink(null);
      }, (e: unknown) => setErr(errText(e, lang)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        {link === null ? (
          <button type="button" disabled={busy} aria-label={`${v ? w.vChange : w.vAdd}: ${name}`} onClick={() => setLink('')} className={buttonClass('ghost', 'sm')}>
            {v ? w.vChange : w.vAdd}
          </button>
        ) : null}
        {v ? (
          <button type="button" disabled={busy} aria-label={`${w.vRemove}: ${name}`} onClick={() => save(null)} className={`${buttonClass('ghost', 'sm')} text-danger`}>
            {w.vRemove}
          </button>
        ) : null}
      </div>
      {link !== null ? (
        <div className="space-y-2">
          <label className="block text-sm">
            {w.video}
            <input type="url" inputMode="url" value={link} maxLength={300} onChange={(e) => setLink(e.target.value.trim())} placeholder="https://youtu.be/…" className="mt-1 h-12 w-full rounded-lg border border-line bg-white px-3 text-base" />
          </label>
          <p className="text-sm text-ink-3">{w.videoHint}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !link} onClick={() => save(link)} className={buttonClass('secondary', 'sm')}>{w.vSave}</button>
            <button type="button" disabled={busy} onClick={() => { setLink(null); setErr(null); }} className={buttonClass('ghost', 'sm')}>{w.cancel}</button>
          </div>
        </div>
      ) : null}
      {v ? <p className={`text-sm ${v.status === 'REJECTED' ? 'text-danger' : 'text-ink-3'}`}>{v.status === 'PENDING' ? w.vWait : v.status === 'REJECTED' ? w.vNo(v.reason ?? '') : w.vOk}</p> : null}
      {err ? <p role="alert" className="text-sm text-danger">{err}</p> : null}
    </div>
  );
}
