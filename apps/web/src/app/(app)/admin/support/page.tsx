import type { ReactNode } from 'react';
import { isFeatureOn, type SupportThreadRow } from '@fb/shared-types';
import { SupportHub } from '@/components/support/SupportHub';
import { authed, getMe, getSettings } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P6a — customer care hub (MASTER §9.1). */
export default async function Page({ searchParams }: { searchParams: Promise<{ t?: string }> }): Promise<ReactNode> {
  const [sp, me, settings] = await Promise.all([searchParams, getMe(), getSettings()]);
  const on = isFeatureOn(settings.raw, 'support_chat');
  const rows = await authed<SupportThreadRow[]>('/admin/support/threads?status=OPEN').catch(() => [] as SupportThreadRow[]);
  const openId = sp.t && /^\d+$/.test(sp.t) ? Number(sp.t) : null;
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Customer care</h1>
      {on ? null : <p className="rounded bg-a-100 px-3 py-2 text-base">Chat is OFF for customers (Global Admin → Features → Customer care chat). You can still read old conversations.</p>}
      <SupportHub initial={rows} openId={openId} meId={me?.id ?? 0} />
    </div>
  );
}
