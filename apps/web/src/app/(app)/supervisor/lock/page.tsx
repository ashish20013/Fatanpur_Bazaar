import type { ReactNode } from 'react';
import { lockWords } from '@fb/shared-types/dist/accounts';
import { SecondLock } from '@/components/admin/SecondLock';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C268 — each person's own second lock (authenticator app). */
export default async function Page(): Promise<ReactNode> {
  const lang = await staffLang();
  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-xl font-bold">{lockWords[lang].title}</h1>
      <SecondLock lang={lang} />
    </div>
  );
}
