import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { PartnerApply, type MyApplication } from '@/components/PartnerApply';
import { ApiError, safeApi } from '@/lib/api';
import { authed, getMeOrFail } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { currentLang } from '@/lib/session';
import { isFeatureOn } from '@fb/shared-types';
import { getShell, staffHome } from '@/lib/shell';
import { buttonClass } from '@/components/ui';

export const dynamic = 'force-dynamic';

/**
 * v2 P2.1 — "सेलर / वर्कर / राइडर बनें".
 *
 * Whether this page exists is decided by the API, not here: while the owner keeps
 * `feature_partner_apply_enabled` OFF, `/partners/applications/mine` answers 404 and so does this page.
 * Only customers apply — anybody who already has a role goes back to their account.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ category?: string; role?: string }> }): Promise<ReactNode> {
  const [lang, me, sp] = await Promise.all([currentLang(), getMeOrFail(), searchParams]);
  // v2 P9b — came from a category page's "इस श्रेणी में दुकान जोड़ें"
  const slug = sp.category && /^[a-z0-9-]{2,80}$/.test(sp.category) ? sp.category : null;
  // v2 P9d-1 — "डॉक्टर के रूप में जुड़ें" on a doctor category page
  const doctorDoor = sp.role === 'DOCTOR';
  // v2 P12c — came from one category's registration: only that form is shown
  const only = (['SELLER', 'DELIVERY_BOY', 'WORKER', 'DOCTOR'] as const).find((r) => r === sp.role) ?? null;
  const back = `/mera/partner?${new URLSearchParams({ ...(slug ? { category: slug } : {}), ...(only ? { role: only } : {}) }).toString()}`;
  if (!me) redirect(slug || only ? `/login?next=${encodeURIComponent(back)}` : '/login');
  if (me.role !== 'CUSTOMER') {
    // said here, not a silent jump to the account page: people did not know why the form would not open
    const w = dict(lang).partner;
    const name = me.role === 'SELLER' ? w.roleSeller : me.role === 'WORKER' ? w.roleWorker : me.role === 'DELIVERY_BOY' ? w.roleRider : me.role === 'DOCTOR' ? w.roleDoctor : w.staffWord;
    return (
      <div className="mx-auto max-w-xl space-y-3">
        <h1 className="text-xl font-bold">{w.alreadyTitle}</h1>
        <p className="text-body">{w.already(name)}</p>
        <Link href={staffHome(me.role) ?? '/mera'} prefetch={false} className={buttonClass('primary', 'md')}>{w.alreadyOpen}</Link>
      </div>
    );
  }
  let apps: MyApplication[];
  try {
    apps = await authed<MyApplication[]>('/partners/applications/mine');
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const t = dict(lang).partner;
  const doctorOn = isFeatureOn((await getShell()).settings.raw, 'doctor');
  const cat = slug ? await safeApi<{ slug: string; name: string; nameHi: string | null; feature?: string | null } | null>(`/catalog/categories/${slug}`, null, 300) : null;
  const category = cat ? { slug: cat.slug, name: lang === 'hi' ? (cat.nameHi ?? cat.name) : cat.name, medical: cat.feature === 'medstore', rides: cat.feature === 'rides', care: cat.feature === 'labs' ? ('LAB' as const) : cat.feature === 'hospital' ? ('HOSPITAL' as const) : undefined } : null;
  return (
    <div className="mx-auto max-w-xl space-y-3">
      <h1 className="text-xl font-bold">{t.applyTitle}</h1>
      <p className="text-base text-ink-2">{t.applyLead}</p>
      <PartnerApply lang={lang} apps={apps} defaultName={me.name ?? ''} category={category} only={only === 'DOCTOR' && !doctorOn ? null : only} doctorDoor={doctorDoor && doctorOn} />
    </div>
  );
}
