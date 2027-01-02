import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { FeaturesAdmin } from '@/components/admin/FeaturesAdmin';
import { LoadError } from '@/components/admin/form-kit';
import { authed, getMe } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P2.2 — owner-only (global admin). A scoped admin gets a 404 here and a 403 from the API. */
export default async function Page(): Promise<ReactNode> {
  const me = await getMe();
  if (!me?.isGlobalAdmin) notFound();
  const rows = await authed<{ key: string; value: string | null }[]>('/admin/settings').catch(() => null);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Features</h1>
      <p className="text-base text-ink-2">Switch a feature or a whole category group on or off for the website and the app. OFF means it disappears completely — links, pages and search results.</p>
      {rows ? <FeaturesAdmin values={Object.fromEntries(rows.map((r) => [r.key, r.value]))} /> : <LoadError what="features" href="/admin/features" />}
    </div>
  );
}
