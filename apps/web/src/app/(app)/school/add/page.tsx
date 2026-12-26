import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import type { ListingView } from '@fb/shared-types';
import { SchoolForm } from '@/components/SchoolForm';
import { ApiError } from '@/lib/api';
import { authed, getMeOrFail, getVillages } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { schools as nsSchools } from '@/lib/i18n/ns/schools';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P9b-2 (C154) — a school / coaching sends its details for review (signed in; 404 while `schools` is off). */
export default async function Page(): Promise<ReactNode> {
  const [lang, me] = await Promise.all([currentLang(), getMeOrFail()]);
  if (!me) redirect(`/login?next=${encodeURIComponent('/school/add')}`);
  let mine: ListingView[];
  try {
    mine = await authed<ListingView[]>('/listings/mine');
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const villages = await getVillages();
  const t = pickNs(lang, { schools: nsSchools }).schools;
  return (
    <div className="mx-auto max-w-xl space-y-3">
      <h1 className="text-xl font-bold">{t.addTitle}</h1>
      <p className="text-base text-ink-2">{t.addLead}</p>
      <SchoolForm lang={lang} villages={villages} mine={mine} />
    </div>
  );
}
