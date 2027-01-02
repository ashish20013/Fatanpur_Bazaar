import type { ReactNode } from 'react';
import { FeedbackAdmin, type PhotoRow, type ReviewRow, type VideoRow } from '@/components/admin/FeedbackAdmin';
import { Pagination } from '@/components/list';
import { authedPaged } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** C234, C235 — API gate: content.manage. */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; waiting?: string; page?: string }> }): Promise<ReactNode> {
  const sp = await searchParams;
  const tab = sp.tab === 'REVIEWS' || sp.tab === 'VIDEOS' ? sp.tab : 'PHOTOS';
  const waiting = sp.waiting !== '0';
  const page = Math.max(1, Math.min(500, Number(sp.page ?? 1) || 1));
  const r = await authedPaged<PhotoRow | VideoRow | ReviewRow>(`/admin/feedback?what=${tab}&waiting=${waiting ? 1 : 0}&page=${page}`);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Photos, videos and reviews</h1>
      <FeedbackAdmin tab={tab} waiting={waiting} photos={tab === 'PHOTOS' ? (r.items as PhotoRow[]) : []} videos={tab === 'VIDEOS' ? (r.items as VideoRow[]) : []} reviews={tab === 'REVIEWS' ? (r.items as ReviewRow[]) : []} />
      <Pagination lang="en" basePath="/admin/feedback" meta={r.meta} query={`tab=${tab}&waiting=${waiting ? 1 : 0}`} />
    </div>
  );
}
