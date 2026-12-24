import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { JOIN_ROLES, joinHref, joinOpen } from '@fb/shared-types';
import { Breadcrumbs } from '@/components/list';
import { CategoryTiles } from '@/components/CategoryTiles';
import { JsonLd } from '@/components/JsonLd';
import { pickNs } from '@/lib/i18n/pick';
import { join as nsJoin } from '@/lib/i18n/ns/join';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { getShell } from '@/lib/shell';

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'हमारे साथ जुड़ें — दुकान, राइडर, मिस्त्री, डॉक्टर रजिस्ट्रेशन', description: 'फतनपुर बाज़ार (रानीगंज, प्रतापगढ़) पर अपनी दुकान जोड़ें, डिलीवरी बॉय या राइडर बनें, मिस्त्री, मज़दूर या डॉक्टर के रूप में रजिस्ट्रेशन करें।', path: '/judein' });
}

/** v2 P12c (C177) — every registration, by category: pick the category, its own form opens. Menu and footer lead here. */
export default async function Page(): Promise<ReactNode> {
  const { lang, home, settings } = await getShell();
  const t = pickNs(lang, { join: nsJoin }).join;
  const groups = JOIN_ROLES.filter((r) => joinOpen(r, settings.raw)).map((role) => ({ role, items: home.rail.filter((c) => c.joinRole === role) })).filter((g) => g.items.length);
  const crumbs = [
    { name: lang === 'hi' ? 'होम' : 'Home', path: '/' },
    { name: t.title, path: '/judein' },
  ];
  return (
    <div className="fb-container space-y-6 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <div>
        <Breadcrumbs items={crumbs} />
        <h1 className="fb-display text-2xl">{t.title}</h1>
        <p className="mt-1 text-base text-ink-2">{groups.length ? t.lead : t.none}</p>
      </div>
      {groups.map(({ role, items }) => (
        <section key={role} id={role.toLowerCase()} aria-labelledby={`j-${role}`} className="scroll-mt-40">
          <h2 id={`j-${role}`} className="mb-2 text-xl font-bold">{t.role[role]}</h2>
          <CategoryTiles lang={lang} items={items} href={(c) => joinHref(role, c.slug)} />
        </section>
      ))}
    </div>
  );
}
