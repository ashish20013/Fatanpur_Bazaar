import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { BoardForm } from '@/components/board/BoardForm';
import { boardPost, boardText } from '@/lib/board';
import { getVillages } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Mine, or anybody's for the admin: only those two get `own` from the server. */
export default async function Page({ params }: { params: Promise<{ id: string }> }): Promise<ReactNode> {
  const { id } = await params;
  if (!/^\d{1,12}$/.test(id)) notFound();
  const [lang, post, villages] = await Promise.all([currentLang(), boardPost(Number(id)), getVillages()]);
  if (!post.own) notFound();
  const w = boardText(lang);
  return (
    <div className="mx-auto max-w-xl space-y-3">
      <h1 className="text-xl font-bold">{w.edit}: {w.name[post.kind]}</h1>
      <BoardForm kind={post.kind} lang={lang} villages={villages} post={post} />
    </div>
  );
}
