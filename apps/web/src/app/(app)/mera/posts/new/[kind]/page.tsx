import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { boardKindOf, needsPoster, type BoardPost, type BoardRights } from '@fb/shared-types';
import { BoardForm } from '@/components/board/BoardForm';
import { boardText } from '@/lib/board';
import { authed, getVillages } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function Page({ params }: { params: Promise<{ kind: string }> }): Promise<ReactNode> {
  const kind = boardKindOf((await params).kind);
  if (!kind) notFound();
  const [lang, rights, villages, mine] = await Promise.all([currentLang(), authed<BoardRights>('/board/rights'), getVillages(), kind === 'LAWYER' ? authed<BoardPost[]>('/board/mine') : []]);
  if (!rights.open.includes(kind)) notFound();
  if (needsPoster(kind) && !rights.canPost.includes(kind)) redirect('/mera/csc');
  const already = mine.find((p) => p.kind === kind);
  if (already) redirect(`/mera/posts/${already.id}`); // a lawyer has one entry
  const w = boardText(lang);
  return (
    <div className="mx-auto max-w-xl space-y-3">
      <h1 className="text-xl font-bold">{w.add[kind]}</h1>
      <BoardForm kind={kind} lang={lang} villages={villages} />
    </div>
  );
}
