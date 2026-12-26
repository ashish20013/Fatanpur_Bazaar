import type { ReactNode } from 'react';
import type { ListPhotoView } from '@fb/shared-types';
import { ListPhotosAdmin } from '@/components/admin/ListPhotosAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P11e (C170) — photos of written lists. API gate: support.manage. */
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }): Promise<ReactNode> {
  const raw = (await searchParams).status ?? 'NEW';
  const status = ['NEW', 'READY', 'CLOSED'].includes(raw) ? raw : 'NEW';
  const rows = await authed<ListPhotoView[]>(`/admin/list-photos?status=${status}`);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">List photos</h1>
      <p className="text-base text-ink-3">Write what the list says. The customer checks it and adds it to the cart himself. Not for doctors&apos; prescriptions — close those.</p>
      <ListPhotosAdmin rows={rows} status={status} base="/supervisor/list-photos" />
    </div>
  );
}
