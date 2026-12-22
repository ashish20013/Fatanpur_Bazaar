import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { buttonClass } from '@/components/ui';
import { getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { invite as nsInvite } from '@/lib/i18n/ns/invite';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** v2 P8c (C151) — an Android visitor with an invite: the app (Play link carrying ref=CODE) or the website. */
export default async function Page({ params }: { params: Promise<{ code: string }> }): Promise<ReactNode> {
  const code = (await params).code.toUpperCase();
  if (!/^[A-Z2-9]{6,12}$/.test(code)) notFound();
  const [lang, settings] = await Promise.all([currentLang(), getSettings()]);
  const t = pickNs(lang, { invite: nsInvite }).invite;
  const play = String(settings.raw.playstore_url ?? '');
  const ok = /^https:\/\/play\.google\.com\//.test(play);
  const url = ok ? new URL(play) : null;
  // Play passes `referrer` (URL-encoded) to the app's Install Referrer once, after install.
  if (url) url.searchParams.set('referrer', `utm_source=referral&utm_medium=invite&ref=${code}`);
  return (
    <div className="mx-auto max-w-md space-y-4 py-6">
      <h1 className="text-xl font-bold">{t.title}</h1>
      <p className="text-base text-ink-2">{t.body}</p>
      <p className="text-sm text-ink-3">{t.code(code)}</p>
      {url ? (
        <div className="space-y-1">
          <a href={url.toString()} className={buttonClass('primary', 'lg', true)} rel="noopener">
            {t.app}
          </a>
          <p className="text-sm text-ink-3">{t.appHelp}</p>
        </div>
      ) : null}
      <Link href="/?invite=1" className={buttonClass('secondary', 'lg', true)}>
        {t.web}
      </Link>
    </div>
  );
}
