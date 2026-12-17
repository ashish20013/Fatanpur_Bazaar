import Link from 'next/link';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Breadcrumbs } from '@/components/list';
import { EmptyState } from '@/components/ui';
import { getShops } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'दुकानें', description: 'फतनपुर बाज़ार की सभी दुकानें — किसी एक दुकान से या कई दुकानों से एक ही कार्ट में खरीदें। रानीगंज, प्रतापगढ़।', path: '/dukan' });
}

/** v2 P3d — every shop a customer can buy from (A37). */
export default async function ShopsPage(): Promise<ReactNode> {
  const [lang, shops] = await Promise.all([currentLang(), getShops()]);
  const t = dict(lang);
  const name = (s: { name: string; nameHi: string | null }): string => (lang === 'hi' ? (s.nameHi ?? s.name) : s.name);
  return (
    <div className="fb-container space-y-4 py-4">
      <Breadcrumbs items={[{ name: t.nav.home, path: '/' }, { name: t.shops.shopsTitle, path: '/dukan' }]} />
      <h1 className="fb-display text-3xl leading-tight">{t.shops.shopsTitle}</h1>
      <p className="text-base text-ink-2">{t.shops.shopsIntro}</p>
      {shops.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shops.map((s) => (
            <li key={s.slug}>
              <Link href={`/dukan/${s.slug}`} className="block min-h-12 rounded-lg border border-line bg-white p-4 no-underline hover:border-g-700">
                <span className="block text-lg font-bold text-ink">{name(s)}</span>
                <span className="mt-1 block text-base text-ink-3">
                  {s.isDefault ? t.shops.ourShop : (lang === 'hi' ? (s.villageHi ?? s.village) : s.village) ?? ''}
                  {' · '}
                  {t.shops.items(s.itemCount)}
                  {s.ratingCount > 0 ? ` · ${t.shops.rating(s.ratingAvg, s.ratingCount)}` : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon="basket" title={t.shops.none} />
      )}
    </div>
  );
}
