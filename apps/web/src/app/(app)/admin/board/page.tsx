import Link from 'next/link';
import type { ReactNode } from 'react';
import { BOARD_PATH, type BoardPost, type BoardPosterRow } from '@fb/shared-types';
import { BoardPosters, BoardPosts } from '@/components/admin/BoardAdmin';
import { Pagination } from '@/components/list';
import { buttonClass } from '@/components/ui';
import { boardText } from '@/lib/board';
import { authedPaged } from '@/lib/data';

export const dynamic = 'force-dynamic';

const TABS = { PENDING: 'To check', LIVE: 'Showing', REJECTED: 'Refused', posters: 'People asking to post', APPROVED: 'People who may post', STOPPED: 'Stopped' } as const;
type Tab = keyof typeof TABS;

/** C273 — the notice board for the admin. API gate: board.manage. */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; page?: string }> }): Promise<ReactNode> {
  const sp = await searchParams;
  const tab = (Object.keys(TABS) as Tab[]).find((t) => t === sp.tab) ?? 'PENDING';
  const page = Math.max(1, Math.min(200, Number(sp.page ?? 1) || 1));
  const people = tab === 'posters' || tab === 'APPROVED' || tab === 'STOPPED';
  const [posts, posters] = await Promise.all([
    people ? null : authedPaged<BoardPost & { userId: number; phone: string }>(`/admin/board?status=${tab}&page=${page}`),
    people ? authedPaged<BoardPosterRow>(`/admin/board/posters?status=${tab === 'posters' ? 'PENDING' : tab}&page=${page}`) : null,
  ]);
  const w = boardText('en');
  const list = (posts ?? posters)!;
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Notice board</h1>
      <p className="text-base text-ink-3">Fertiliser news, schemes, jobs, lawyers and land. Each category has its own switch in Features.</p>
      <div className="flex flex-wrap gap-2">
        {(['SCHEME', 'JOB'] as const).map((k) => (
          <Link key={k} href={`/mera/posts/new/${BOARD_PATH[k]}`} prefetch={false} className={buttonClass('primary', 'md')}>
            {w.add[k]}
          </Link>
        ))}
      </div>
      <nav className="flex flex-wrap gap-2" aria-label="Show">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <Link key={t} href={`/admin/board?tab=${t}`} aria-current={t === tab ? 'page' : undefined} className={buttonClass(t === tab ? 'primary' : 'ghost', 'sm')}>
            {TABS[t]}
          </Link>
        ))}
      </nav>
      {list.items.length ? null : <p className="text-base text-ink-3">Nothing here.</p>}
      {posts ? <BoardPosts rows={posts.items} /> : <BoardPosters rows={posters!.items} />}
      <Pagination lang="en" basePath="/admin/board" meta={list.meta} query={`tab=${tab}`} />
    </div>
  );
}
