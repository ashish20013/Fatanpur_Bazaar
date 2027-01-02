'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { ListPhotoView } from '@fb/shared-types';
import { call } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { photoList as nsPhotoList } from '@/lib/i18n/ns/photoList';
import { Icon } from './icons';
import { buttonClass } from './ui';

export interface PhotoMode {
  signedIn: boolean;
  /** ?photo= from the notification */
  id: number | null;
  minutes: number;
  days: number;
}

/** A phone photo is 3–8 MB; 1800 px is all the server keeps, so a slow connection sends only that. */
async function smaller(f: File): Promise<Blob> {
  try {
    const b = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1800 / Math.max(b.width, b.height));
    if (k === 1 && f.size < 700_000) return f;
    const c = document.createElement('canvas');
    c.width = Math.round(b.width * k);
    c.height = Math.round(b.height * k);
    c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height);
    return (await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.82))) ?? f;
  } catch {
    return f; // the server decides
  }
}

/** v2 P11e (C170, A46) — send a photo of a written list; customer care write it, and it opens in the box above. */
export function PhotoList({ lang, bulk, mode, onText }: { lang: Lang; bulk: boolean; mode: PhotoMode; onText: (text: string) => void }): React.ReactNode {
  const t = pickNs(lang, { p: nsPhotoList }).p;
  const [mine, setMine] = useState<ListPhotoView[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const load = (): void => void call<ListPhotoView[]>('/list-photos/mine').then((r) => setMine(r.filter((x) => x.bulk === bulk).slice(0, 3)), () => undefined);
  const open = (p: ListPhotoView): void => {
    if (!p.text) return setNote({ bad: true, text: p.status === 'NEW' ? t.waiting : t.gone });
    onText(p.text);
    setNote({ bad: false, text: t.opened });
  };
  useEffect(() => {
    if (!mode.signedIn) return;
    load();
    if (mode.id) call<ListPhotoView>(`/list-photos/${mode.id}`).then(open, () => setNote({ bad: true, text: t.gone }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(f: File): Promise<void> {
    setBusy(true);
    setNote(null);
    try {
      const fd = new FormData();
      if (bulk) fd.append('bulk', '1');
      fd.append('photo', await smaller(f), 'list.jpg');
      const res = await fetch('/api/bff/list-photos', { method: 'POST', body: fd, headers: { 'x-requested-with': 'fb-web' }, credentials: 'same-origin' });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: { message: string; messageEn?: string } } | null;
      if (!res.ok || !json?.ok) throw new Error((lang === 'en' && json?.error?.messageEn) || json?.error?.message || '—');
      setNote({ bad: false, text: t.sent });
      load();
    } catch (e) {
      setNote({ bad: true, text: e instanceof Error ? e.message : '—' });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <section className="fb-card space-y-2 p-4" aria-labelledby="pl-t">
      <h2 id="pl-t" className="text-lg font-bold">
        {t.title}
      </h2>
      {note ? <p role={note.bad ? 'alert' : 'status'} className={`text-base font-semibold ${note.bad ? 'text-danger' : 'text-em-700'}`}>{note.text}</p> : null}
      {mine.length ? (
        <ul className="space-y-2">
          {mine.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line p-3 text-base">
              <span>
                {p.status === 'NEW' ? `${t.waiting}…` : p.status === 'READY' && p.text ? t.ready : t.closed}
                {p.status === 'CLOSED' && p.reason ? ` — ${p.reason}` : ''}
              </span>
              {p.status === 'READY' && p.text ? (
                <button type="button" className={buttonClass('secondary', 'md')} onClick={() => open(p)}>
                  {t.open}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-base text-ink-2">{t.how(mode.minutes)}</p>
      <p className="text-base text-ink-2">{t.tip}</p>
      {mode.signedIn ? (
        <>
          <input ref={input} id="pl-f" type="file" accept="image/*" className="peer sr-only" disabled={busy} onChange={(e) => e.target.files?.[0] && void send(e.target.files[0])} />
          <label htmlFor="pl-f" className={`${buttonClass('secondary', 'lg', true)} cursor-pointer peer-focus-visible:outline peer-focus-visible:outline-2`}>
            <Icon name="photo" size={22} /> {busy ? t.sending : t.pick}
          </label>
        </>
      ) : (
        <Link href={`/login?next=${bulk ? '/bada-order' : '/list'}`} className={buttonClass('secondary', 'lg', true)}>
          {t.login}
        </Link>
      )}
      <p className="text-sm text-ink-3">{t.keep(mode.days)}</p>
    </section>
  );
}
