import type { ReactNode } from 'react';
import Link from 'next/link';
import type { MedOrderListItem } from '@fb/shared-types';
import { MedOrderList } from '@/components/medical/MedOrderList';
import { buttonClass } from '@/components/ui';
import { authed } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P14g — my medicine orders. They stay readable while the feature is off. */
export default async function Page(): Promise<ReactNode> {
  const [lang, items] = await Promise.all([currentLang(), authed<MedOrderListItem[]>('/med/orders')]);
  const m = pickNs(lang, { m: nsMed }).m;
  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <h1 className="text-xl font-bold">{m.mine}</h1>
      {items.length ? <MedOrderList lang={lang} items={items} base="/mera/dawa" /> : <p className="fb-card p-4 text-base">{m.noneMine}</p>}
      <Link href="/medical" className={buttonClass('secondary', 'md', true)}>{m.title}</Link>
    </div>
  );
}
