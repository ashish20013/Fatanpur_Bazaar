'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { BoardPost, BoardPosterRow } from '@fb/shared-types';
import { landPrice } from '@fb/shared-types/dist/board';
import { boardWords } from '@fb/shared-types/dist/board-words';
import { call } from '@/lib/client';
import { PUBLIC_API_URL } from '@/lib/env';
import { formatDate, imageUrl } from '@/lib/format';
import { buttonClass } from '../ui';
import { AdminKycDocs } from './AdminKycDocs';
import { useAdminAction } from './admin-client';
import { inputCls } from './form-kit';

type Post = BoardPost & { userId: number; phone: string };
const w = boardWords.en;

/** A name for the button, the address it calls, and whether the person must be told why. */
interface Act {
  label: string;
  path: string;
  why?: boolean;
}

function Decide({ id, acts, remove }: { id: string; acts: Act[]; remove?: number }): React.ReactNode {
  const a = useAdminAction();
  const [why, setWhy] = useState('');
  const [sure, setSure] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        {acts.some((x) => x.why) ? (
          <label className="block min-w-48 flex-1 text-sm">
            Reason (the person sees it)
            <input name={`why-${id}`} className={`${inputCls} mt-1`} value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} />
          </label>
        ) : null}
        {acts.map((x) => (
          <button key={x.label} type="button" className={buttonClass(x.why ? 'secondary' : 'primary', 'md')} disabled={a.busy !== null || (x.why && why.trim().length < 3)} onClick={() => void a.run(x.label, () => call(x.path, { method: 'POST', body: x.why ? { reason: why.trim() } : {} }), 'Done, the person was told.')}>
            {x.label}
          </button>
        ))}
        {remove ? (
          <button type="button" className={`${buttonClass(sure ? 'danger' : 'ghost', 'md')} ${sure ? '' : 'text-danger'}`} disabled={a.busy !== null} onClick={() => (sure ? void a.run('remove', () => call(`/board/posts/${remove}`, { method: 'DELETE' }), 'Removed.') : setSure(true))}>
            {sure ? 'Remove for good' : 'Remove'}
          </button>
        ) : null}
      </div>
      {a.err ? <p role="alert" className="text-base text-danger">{a.err}</p> : null}
    </div>
  );
}

const Fact = ({ label, v }: { label: string; v: string | null | undefined }): React.ReactNode => (v ? <p className="whitespace-pre-line text-base"><span className="text-ink-3">{label}:</span> {v}</p> : null);

export function BoardPosts({ rows }: { rows: Post[] }): React.ReactNode {
  return (
    <ul className="fb-list">
      {rows.map((p) => (
        <li key={p.id} className="space-y-2 p-3">
          <div className="flex gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- made at its final size by our own server */}
            {p.photo ? <img src={imageUrl(p.photo.sm, PUBLIC_API_URL) ?? undefined} alt="" width={80} height={80} loading="lazy" className="h-20 w-20 rounded object-cover" /> : null}
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-body font-semibold">{p.title}</p>
              <p className="text-sm text-ink-3">
                {[w.name[p.kind], p.part ? w.part[p.part] : null, p.villageText, formatDate(p.createdAt, 'en'), `${p.by ?? ''} ${p.phone}`.trim()].filter(Boolean).join(' · ')}
              </p>
              {p.own?.reports ? <p className="text-sm font-semibold text-danger">Said to be wrong: {p.own.reports}</p> : null}
              {p.own?.reason && p.own.reason !== 'REPORTED' ? <p className="text-sm text-danger">Reason given: {p.own.reason}</p> : null}
              <Fact label={w.org} v={p.org} />
              <Fact label={w.details} v={p.body} />
              <Fact label={w.area} v={p.land ? `${p.land.area} ${w.unit[p.land.unit]}, ${p.land.price === null ? 'no price' : landPrice(p.land.price, 'en')}, location right to ${p.land.accuracyM} m` : null} />
              {p.lawyer ? (
                <>
                  <Fact label={w.enrolNo} v={`${p.lawyer.enrolNo}, ${p.lawyer.council}`} />
                  <Fact label={w.court} v={`${p.lawyer.court}; ${p.lawyer.tehsil}, ${p.lawyer.district}`} />
                  <Fact label={w.qualification} v={p.lawyer.qualification} />
                  <Fact label={w.practice} v={p.lawyer.practice} />
                </>
              ) : null}
              {p.linkUrl ? <a href={p.linkUrl} target="_blank" rel="noopener noreferrer" className="break-all text-sm">{p.linkUrl}</a> : null}
              {p.land ? <a href={`https://www.google.com/maps/search/?api=1&query=${p.land.lat},${p.land.lng}`} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold">Open on the map</a> : null}
            </div>
          </div>
          {p.kind === 'LAWYER' ? <AdminKycDocs path={`/admin/board/papers/${p.userId}`} reviewBase={`/admin/board/papers/${p.userId}`} /> : null}
          <Link href={`/mera/posts/${p.id}`} prefetch={false} className={buttonClass('ghost', 'sm')}>
            Edit
          </Link>
          <Decide
            id={`p${p.id}`}
            remove={p.id}
            acts={[...(p.own?.status !== 'LIVE' ? [{ label: p.own?.reports ? 'It is fine, show it again' : 'Approve and show', path: `/admin/board/${p.id}/approve` }] : []), ...(p.own?.status !== 'REJECTED' ? [{ label: 'Refuse', path: `/admin/board/${p.id}/reject`, why: true }] : [])]}
          />
        </li>
      ))}
    </ul>
  );
}

export function BoardPosters({ rows }: { rows: BoardPosterRow[] }): React.ReactNode {
  return (
    <ul className="fb-list">
      {rows.map((p) => (
        <li key={p.id} className="space-y-2 p-3">
          <p className="text-body font-semibold">
            {p.name} <span className="text-sm font-normal text-ink-3">· {p.kind === 'CSC' ? `CSC ID ${p.centreNo ?? ''}` : 'Other person'} · {p.villageText} · {p.phone} · {p.posts} posts</span>
          </p>
          {p.about ? <p className="text-base">{p.about}</p> : null}
          {p.reason ? <p className="text-sm text-danger">Reason given: {p.reason}</p> : null}
          <AdminKycDocs path={`/admin/board/papers/${p.userId}`} reviewBase={`/admin/board/papers/${p.userId}`} />
          <Decide
            id={`c${p.id}`}
            acts={
              p.status === 'APPROVED'
                ? [{ label: 'Stop him from posting', path: `/admin/board/posters/${p.id}/stop`, why: true }]
                : [{ label: 'Approve', path: `/admin/board/posters/${p.id}/approve` }, ...(p.status === 'PENDING' ? [{ label: 'Refuse', path: `/admin/board/posters/${p.id}/reject`, why: true }] : [])]
            }
          />
        </li>
      ))}
    </ul>
  );
}
