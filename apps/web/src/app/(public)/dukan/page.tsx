import Link from 'next/link';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Breadcrumbs } from '@/components/list';
import { Icon } from '@/components/icons';
import { EmptyState } from '@/components/ui';
import { getPartners, getShops } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'दुकानें', description: 'फतनपुर बाज़ार की सभी दुकानें — किसी एक दुकान से या कई दुकानों से एक ही कार्ट में खरीदें। रानीगंज, प्रतापगढ़।', path: '/dukan' });
}

/** v2 P3d — every shop a customer can buy from (A37). */
export default async function ShopsPage(): Promise<ReactNode> {
  const [lang, shops, all] = await Promise.all([currentLang(), getShops(), getPartners()]);
  const others = all.filter((p) => p.kind !== 'SHOP');
  const t = dict(lang);
  const name = (s: { name: string; nameHi: string | null }): string => (lang === 'hi' ? (s.nameHi ?? s.name) : s.name);
  return (
    <div className="fb-container space-y-4 py-4">
      <Breadcrumbs items={[{ name: t.nav.home, path: '/' }, { name: t.shops.shopsTitle, path: '/dukan' }]} />
      <h1 className="fb-display text-3xl leading-tight">{t.shops.shopsTitle}</h1>
      <p className="text-base text-ink-2">{t.shops.shopsIntro}</p>
      {shops.length ? (
        <ul className="fb-list">
          {shops.map((s) => (
            <li key={s.slug}>
              <Link href={`/dukan/${s.slug}`} className="fb-row">
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold text-ink">{name(s)}</span>
                  <span className="block text-base text-ink-3">
                    {[s.isDefault ? t.shops.ourShop : lang === 'hi' ? (s.villageHi ?? s.village) : s.village, s.itemCount ? t.shops.items(s.itemCount) : t.shops.soon, s.ratingCount > 0 ? t.shops.rating(s.ratingAvg, s.ratingCount) : null].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon="basket" title={t.shops.none} />
      )}
      {others.length ? (
        <>
          <h2 className="text-xl font-bold">{t.shops.others}</h2>
          <ul className="fb-list">
            {others.map((p) => (
              <li key={`${p.kind}-${p.href}-${p.name}`}>
                <Link href={p.href} prefetch={false} className="fb-row">
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold text-ink">{name(p)}</span>
                    <span className="block text-base text-ink-3">{t.shops.kinds[p.kind]}</span>
                  </span>
                  <Icon name="chevron-right" size={20} className="shrink-0 text-ink-3" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
