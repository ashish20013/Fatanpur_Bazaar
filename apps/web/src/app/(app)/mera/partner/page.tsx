import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { PartnerApply, type MyApplication } from '@/components/PartnerApply';
import { ApiError } from '@/lib/api';
import { authed, getMe } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * v2 P2.1 — "सेलर / वर्कर / राइडर बनें".
 *
 * Whether this page exists is decided by the API, not here: while the owner keeps
 * `feature_partner_apply_enabled` OFF, `/partners/applications/mine` answers 404 and so does this page.
 * Only customers apply — anybody who already has a role goes back to their account.
 */
export default async function Page(): Promise<ReactNode> {
  const [lang, me] = await Promise.all([currentLang(), getMe()]);
  if (!me) redirect('/login');
  if (me.role !== 'CUSTOMER') redirect('/mera');
  let apps: MyApplication[];
  try {
    apps = await authed<MyApplication[]>('/partners/applications/mine');
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const t = dict(lang).partner;
  return (
    <div className="mx-auto max-w-xl space-y-3">
      <h1 className="text-xl font-bold">{t.applyTitle}</h1>
      <p className="text-base text-ink-2">{t.applyLead}</p>
      <PartnerApply lang={lang} apps={apps} defaultName={me.name ?? ''} />
    </div>
  );
}
