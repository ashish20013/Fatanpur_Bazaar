import Link from 'next/link';
import type { ReactNode } from 'react';
import { BOARD_PATH, boardHref, needsPoster, type BoardPost, type BoardRights } from '@fb/shared-types';
import { RemovePost } from '@/components/board/RemovePost';
import { KycDocs } from '@/components/KycDocs';
import { CardPhoto } from '@/components/service/CardPhoto';
import { buttonClass } from '@/components/ui';
import { boardText, dayText, placeText } from '@/lib/board';
import { authed } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C273 — everything I have put on the notice board, and where I add more. */
export default async function Page({ searchParams }: { searchParams: Promise<{ done?: string }> }): Promise<ReactNode> {
  const [lang, sp, posts, rights] = await Promise.all([currentLang(), searchParams, authed<BoardPost[]>('/board/mine'), authed<BoardRights>('/board/rights')]);
  const w = boardText(lang);
  const lawyer = posts.find((p) => p.kind === 'LAWYER' && p.own?.status !== 'LIVE');
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-xl font-bold">{w.mine}</h1>
      {sp.done ? <p role="status" className="rounded bg-em-50 p-3 text-base text-em-800">{sp.done === 'wait' ? w.waiting : w.posted}</p> : null}
      <div className="flex flex-wrap gap-2">
        {rights.canPost.filter((k) => k !== 'LAWYER' || !posts.some((p) => p.kind === k)).map((k) => (
          <Link key={k} href={`/mera/posts/new/${BOARD_PATH[k]}`} prefetch={false} className={buttonClass('secondary', 'sm')}>
            {w.add[k]}
          </Link>
        ))}
      </div>
      {posts.length ? null : <p className="text-base text-ink-3">{w.noneMine}</p>}
      <ul className="fb-list">
        {posts.map((p) => {
          const live = p.own?.status === 'LIVE';
          return (
            <li key={p.id} id={`p${p.id}`} className="flex gap-3 p-3">
              <CardPhoto photo={p.photo ?? undefined} alt={p.title} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-body font-semibold">{live && (needsPoster(p.kind) || p.kind === 'LAND') ? <Link href={boardHref(p)}>{p.title}</Link> : p.title}</p>
                <p className="text-sm text-ink-3">{[w.name[p.kind], placeText(p, lang)].filter(Boolean).join(' · ')}</p>
                <p className={`text-sm font-semibold ${live ? 'text-em-700' : 'text-a-700'}`}>
                  {w.status[p.own!.status]}
                  {p.own!.reason ? `: ${p.own!.reason === 'REPORTED' ? w.reported : p.own!.reason}` : ''}
                </p>
                {p.expiresAt && live ? <p className="text-sm text-ink-3">{w.goes(dayText(p.expiresAt, lang))}</p> : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/mera/posts/${p.id}`} prefetch={false} className={buttonClass('secondary', 'sm')}>
                    {w.edit}
                  </Link>
                  <RemovePost id={p.id} lang={lang} label={p.kind === 'LAND' ? w.sold : undefined} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {lawyer ? (
        <div className="space-y-2">
          <p className="text-base">{w.barPapers}</p>
          <KycDocs lang={lang} kinds={['BAR_ID']} all />
        </div>
      ) : null}
    </div>
  );
}
