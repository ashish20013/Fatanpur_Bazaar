import type { ReactNode } from 'react';
import { peopleWords } from '@fb/shared-types/dist/accounts';
import { PeopleAdmin } from '@/components/admin/PeopleAdmin';
import { getMe } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C267 — customers, partners and staff in one list: block, unblock, remove. */
export default async function Page(): Promise<ReactNode> {
  const [lang, me] = await Promise.all([staffLang(), getMe()]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{peopleWords[lang].title}</h1>
      <PeopleAdmin lang={lang} canRemove={Boolean(me?.isGlobalAdmin || me?.permissions.includes('accounts.remove'))} />
    </div>
  );
}
