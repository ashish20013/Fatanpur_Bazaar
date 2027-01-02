import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { roleWords } from '@fb/shared-types';
import { RolesAdmin } from '@/components/admin/RolesAdmin';
import { getMe } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C292 — one number, several kinds of work: given and taken here, by the Global Admin alone. */
export default async function Page(): Promise<ReactNode> {
  const [lang, me] = await Promise.all([staffLang(), getMe()]);
  if (!me?.isGlobalAdmin) notFound();
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{roleWords[lang].menu}</h1>
      <RolesAdmin lang={lang} />
    </div>
  );
}
