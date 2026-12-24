import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { WorkerPanel } from '@/components/WorkerPanel';
import { authed, getMeOrFail } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

type Home = { available: boolean; skills: { id: number; name: string; nameHi: string | null }[]; skillChoices: { id: number; name: string; nameHi: string | null }[]; walletBalance: string };

/** v2 P9c-2 (C156) — the worker panel (approved WORKER accounts). */
export default async function WorkerHome(): Promise<ReactNode> {
  const [lang, me] = await Promise.all([currentLang(), getMeOrFail()]);
  if (!me) redirect(`/login?next=${encodeURIComponent('/worker')}`);
  if (me.role !== 'WORKER') redirect('/mera');
  const home = await authed<Home>('/worker/home');
  return <WorkerPanel lang={lang} initial={home} />;
}
