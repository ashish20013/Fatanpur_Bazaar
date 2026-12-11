import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { TextsAdmin } from '@/components/admin/TextsAdmin';
import { getMe } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P2.4 (A32 / C32) — owner-only. A scoped admin gets a 404 here and a 403 from the API. */
export default async function Page(): Promise<ReactNode> {
  const me = await getMe();
  if (!me?.isGlobalAdmin) notFound();
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Text / शब्द (owner)</h1>
      <p className="text-base text-ink-2">
        Change the Hindi or English wording of any line on the website and the app. Plain text only. &quot;Reset&quot; brings back the original. Changes show within about a minute.
      </p>
      <TextsAdmin />
    </div>
  );
}
