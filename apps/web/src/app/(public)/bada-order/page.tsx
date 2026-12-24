import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { FeatureJoin } from '@/components/JoinCard';
import { isFeatureOn } from '@fb/shared-types';
import { BulkForm } from '@/components/BulkForm';
import { JsonLd } from '@/components/JsonLd';
import { Breadcrumbs } from '@/components/list';
import { pickNs } from '@/lib/i18n/pick';
import { bulk as nsBulk } from '@/lib/i18n/ns/bulk';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { photoMode } from '@/lib/photo-mode';
import { getShell } from '@/lib/shell';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'शादी, पूजा का बड़ा ऑर्डर', description: 'शादी, पूजा या पार्टी का पूरा सामान एक लिस्ट में मंगाएं — फतनपुर बाज़ार, रानीगंज, प्रतापगढ़। लिस्ट भेजें, पक्का दाम लें, तय दिन घर पर डिलीवरी।', path: '/bada-order' });
}

/** v2 P11d (C169, A47) — big orders (flag `bulk_order`). Anyone can make the list; sending it needs a login. */
export default async function Page({ searchParams }: { searchParams: Promise<{ photo?: string }> }): Promise<ReactNode> {
  const s = await getShell();
  const raw = s.settings.raw;
  if (!isFeatureOn(raw, 'bulk_order')) notFound();
  const t = pickNs(s.lang, { b: nsBulk }).b;
  const min = Math.max(0, Number(raw.bulk_min_days ?? 1) || 0);
  const minDate = new Date(Date.now() + 5.5 * 3_600_000 + min * 86_400_000).toISOString().slice(0, 10);
  const crumbs = [
    { name: s.lang === 'hi' ? 'होम' : 'Home', path: '/' },
    { name: t.title, path: '/bada-order' },
  ];
  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 pb-24 pt-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <Breadcrumbs items={crumbs} />
      <h1 className="fb-display text-2xl">{t.title}</h1>
      <p className="text-base text-ink-2">{t.lead}</p>
      <ol className="fb-card list-decimal space-y-1 p-4 pl-9 text-base">
        {t.how.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ol>
      <p className="text-base font-semibold text-em-700">{t.soon(Number(raw.bulk_contact_hours ?? 6) || 6)}</p>
      {s.me ? (
        <Link href="/mera/bada-order" prefetch={false} className="inline-flex min-h-12 items-center text-base font-semibold text-em-700">
          {t.mine} →
        </Link>
      ) : null}
      <BulkForm
        lang={s.lang}
        signedIn={Boolean(s.me)}
        addresses={s.addresses}
        defaults={{ receiverName: s.me?.name ?? '', phone: s.me?.phone ?? '', district: s.settings.defaultDistrict, pincode: s.settings.defaultPincode, requireLocation: s.settings.requireLocation, map: s.settings.map }}
        voiceOn={raw.list_voice_enabled !== '0'}
        guideOn={isFeatureOn(raw, 'voice_guide')}
        minDate={minDate}
        photo={photoMode(raw, Boolean(s.me), (await searchParams).photo)}
      />
      <FeatureJoin slug="bada-order" />
    </div>
  );
}
