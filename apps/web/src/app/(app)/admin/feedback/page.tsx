import type { ReactNode } from 'react';
import { FeedbackAdmin, type PhotoRow, type ReviewRow } from '@/components/admin/FeedbackAdmin';
import { Pagination } from '@/components/list';
import { apiPaged } from '@/lib/api';
import { accessToken } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C234, C235 — API gate: content.manage. */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; waiting?: string; page?: string }> }): Promise<ReactNode> {
  const sp = await searchParams;
  const tab = sp.tab === 'REVIEWS' ? 'REVIEWS' : 'PHOTOS';
  const waiting = sp.waiting !== '0';
  const page = Math.max(1, Math.min(500, Number(sp.page ?? 1) || 1));
  const r = await apiPaged<PhotoRow | ReviewRow>(`/admin/feedback?what=${tab}&waiting=${waiting ? 1 : 0}&page=${page}`, { token: await accessToken() });
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Photos and reviews</h1>
      <FeedbackAdmin tab={tab} waiting={waiting} photos={tab === 'PHOTOS' ? (r.items as PhotoRow[]) : []} reviews={tab === 'REVIEWS' ? (r.items as ReviewRow[]) : []} />
      <Pagination lang="en" basePath="/admin/feedback" meta={r.meta} query={`tab=${tab}&waiting=${waiting ? 1 : 0}`} />
    </div>
  );
}
