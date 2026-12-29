import type { ReactNode } from 'react';
import type { Lang } from '@/lib/i18n';
import { breadcrumbLd } from '@/lib/seo';
import { Breadcrumbs } from './list';
import { JsonLd } from './JsonLd';

/** Home › … › this page: the line for people and the same thing for search engines. */
export function Trail({ lang, at }: { lang: Lang; at: { name: string; path: string }[] }): ReactNode {
  const items = [{ name: lang === 'hi' ? 'होम' : 'Home', path: '/' }, ...at];
  return (
    <>
      <JsonLd data={breadcrumbLd(items)} />
      <Breadcrumbs items={items} />
    </>
  );
}
