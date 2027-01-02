'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl } from '@/lib/format';
import { call, errText } from '@/lib/client';
import { SellerVideo } from '../SellerVideo';
import { Badge, buttonClass } from '../ui';

export type PhotoRow = { id: number; subject: string; name: string; url: string; sm: string; by: string | null; at: string };
export type VideoRow = { id: number; subject: string; name: string; youtubeId: string; by: string | null; at: string };
export type ReviewRow = { id: number; source: 'SERVICE' | 'PRODUCT'; subject: string; about: string | null; what: string | null; rating: number; comment: string | null; shown: boolean; waiting: boolean; by: string | null; at: string };
const WHAT: Record<string, string> = { WORK_AD: 'Worker’s job', CARE_SERVICE: 'Test / hospital service', SELLER: 'Shop, store or centre', DOCTOR: 'Doctor', LISTING: 'School / coaching / library', VEHICLE: 'Vehicle', OFFER: 'Shop’s item', MED_ITEM: 'Medicine', WORKER: 'Worker', RIDER: 'Rider', PRODUCT: 'Product', ORDER: 'Order' };
const day = (iso: string): string => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });

/** C234, C235 — photos to look at before customers see them, and every review (waiting ones: a link, a number, a school). */
export function FeedbackAdmin({ tab, waiting, photos, videos, reviews }: { tab: 'PHOTOS' | 'VIDEOS' | 'REVIEWS'; waiting: boolean; photos: PhotoRow[]; videos: VideoRow[]; reviews: ReviewRow[] }): React.ReactNode {
  const router = useRouter();
  const [why, setWhy] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = (path: string, body: unknown): void => {
    setBusy(true);
    setErr(null);
    void call(path, { method: 'POST', body })
      .then(() => router.refresh(), (e: unknown) => setErr(errText(e, 'en')))
      .finally(() => setBusy(false));
  };
  const link = (label: string, t: string, w: boolean): React.ReactNode => (
    <Link href={`/admin/feedback?tab=${t}&waiting=${w ? 1 : 0}`} aria-current={tab === t && waiting === w ? 'page' : undefined} className={buttonClass(tab === t && waiting === w ? 'primary' : 'secondary', 'sm')}>
      {label}
    </Link>
  );
  return (
    <div className="space-y-3">
      <nav className="flex flex-wrap gap-2" aria-label="Photos, videos and reviews">
        {link('Photos to check', 'PHOTOS', true)}
        {link('Photos shown', 'PHOTOS', false)}
        {link('Videos to check', 'VIDEOS', true)}
        {link('Videos shown', 'VIDEOS', false)}
        {link('Reviews to check', 'REVIEWS', true)}
        {link('All reviews', 'REVIEWS', false)}
      </nav>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {tab === 'PHOTOS' ? (
        photos.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {photos.map((p) => (
              <li key={p.id} className="fb-card space-y-2 p-3 text-base">
                {/* eslint-disable-next-line @next/next/no-img-element -- made at its final size by our own server */}
                <img src={imageUrl(p.url, PUBLIC_API_URL) ?? undefined} width={600} height={600} alt={p.name} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
                <p className="font-semibold">{p.name}</p>
                <p className="text-sm text-ink-3">{WHAT[p.subject] ?? p.subject}{p.by ? ` · ${p.by}` : ''} · {day(p.at)}</p>
                <input aria-label={`Reason: ${p.name}`} placeholder="Reason, if you refuse it" maxLength={200} value={why[p.id] ?? ''} onChange={(e) => setWhy({ ...why, [p.id]: e.target.value })} className="h-11 w-full rounded border border-line-2 px-3" />
                <div className="flex gap-2">
                  {waiting ? <button type="button" disabled={busy} onClick={() => go(`/admin/feedback/photos/${p.id}`, { ok: true })} className={buttonClass('primary', 'sm')}>Show it</button> : null}
                  <button type="button" disabled={busy || (why[p.id] ?? '').trim().length < 3} onClick={() => go(`/admin/feedback/photos/${p.id}`, { ok: false, reason: why[p.id]!.trim() })} className={buttonClass('secondary', 'sm')}>{waiting ? 'Refuse' : 'Take down'}</button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="fb-card p-4 text-base">{waiting ? 'No photo is waiting.' : 'No photos yet.'}</p>
        )
      ) : tab === 'VIDEOS' ? (
        videos.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((v) => (
              <li key={v.id} className="fb-card space-y-2 p-3 text-base">
                <p className="font-semibold">{v.name}</p>
                <p className="text-sm text-ink-3">{WHAT[v.subject] ?? v.subject}{v.by ? ` · ${v.by}` : ''} · {day(v.at)}</p>
                <SellerVideo youtubeId={v.youtubeId} play="▶ Watch it" title={v.name} />
                <input aria-label={`Reason: ${v.name}`} placeholder="Reason, if you refuse it" maxLength={200} value={why[v.id] ?? ''} onChange={(e) => setWhy({ ...why, [v.id]: e.target.value })} className="h-11 w-full rounded border border-line-2 px-3" />
                <div className="flex gap-2">
                  {waiting ? <button type="button" disabled={busy} onClick={() => go(`/admin/feedback/videos/${v.id}`, { ok: true })} className={buttonClass('primary', 'sm')}>Show it</button> : null}
                  <button type="button" disabled={busy || (why[v.id] ?? '').trim().length < 3} onClick={() => go(`/admin/feedback/videos/${v.id}`, { ok: false, reason: why[v.id]!.trim() })} className={buttonClass('secondary', 'sm')}>{waiting ? 'Refuse' : 'Take down'}</button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="fb-card p-4 text-base">{waiting ? 'No video is waiting.' : 'No videos yet.'}</p>
        )
      ) : reviews.length ? (
        <ul className="space-y-2">
          {reviews.map((r) => (
            <li key={`${r.source}-${r.id}`} className="fb-card space-y-1 p-3 text-base">
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-au-700" aria-label={`${r.rating} of 5`}>{'★'.repeat(r.rating)}</span>
                <b>{r.about ?? r.what ?? WHAT[r.subject] ?? r.subject}</b>
                {r.waiting ? <Badge tone="warn">waiting</Badge> : r.shown ? null : <Badge tone="muted">hidden</Badge>}
              </p>
              {r.comment ? <p>{r.comment}</p> : null}
              <p className="text-sm text-ink-3">{WHAT[r.source === 'PRODUCT' ? 'PRODUCT' : r.subject] ?? r.subject}{r.about && r.what ? ` · ${r.what}` : ''}{r.by ? ` · by ${r.by}` : ''} · {day(r.at)}</p>
              <div className="flex gap-2">
                {r.shown ? null : <button type="button" disabled={busy} onClick={() => (r.source === 'PRODUCT' ? void call(`/admin/reviews/${r.id}`, { method: 'PATCH', body: { approve: true } }).then(() => router.refresh(), (e: unknown) => setErr(errText(e, 'en'))) : go(`/admin/feedback/reviews/${r.id}`, { show: true }))} className={buttonClass('primary', 'sm')}>Show</button>}
                {r.shown || r.waiting ? <button type="button" disabled={busy} onClick={() => (r.source === 'PRODUCT' ? void call(`/admin/reviews/${r.id}`, { method: 'PATCH', body: { approve: false } }).then(() => router.refresh(), (e: unknown) => setErr(errText(e, 'en'))) : go(`/admin/feedback/reviews/${r.id}`, { show: false }))} className={buttonClass('secondary', 'sm')}>Hide</button> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fb-card p-4 text-base">{waiting ? 'No review is waiting.' : 'No reviews yet.'}</p>
      )}
    </div>
  );
}
