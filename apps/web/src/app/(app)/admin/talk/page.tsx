import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { talkWords, type TalkAdminView } from '@fb/shared-types';
import { TalkAdmin } from '@/components/admin/TalkAdmin';
import { authed, getMe } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C301 — who may write to whom and call whom; the Global Admin alone. */
export default async function Page(): Promise<ReactNode> {
  const [lang, me] = await Promise.all([staffLang(), getMe()]);
  if (!me?.isGlobalAdmin) notFound();
  const view = await authed<TalkAdminView>('/admin/talk-rules');
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{talkWords[lang].menu}</h1>
      <TalkAdmin lang={lang} initial={view} />
    </div>
  );
}
