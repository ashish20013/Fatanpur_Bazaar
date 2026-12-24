import Link from 'next/link';
import type { ReactNode } from 'react';
import { joinHref, joinOpen, type JoinRole } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { join as nsJoin } from '@/lib/i18n/ns/join';
import { getShell } from '@/lib/shell';
import { buttonClass } from './ui';

/** v2 P12c (C177) — on every category's page: the registration that belongs to this category. Nothing while it is switched off. */
export function JoinCard({ lang, role, slug, name, settings }: { lang: Lang; role: JoinRole | null | undefined; slug: string; name: string; settings: Record<string, string | null | undefined> }): ReactNode {
  if (!role || !joinOpen(role, settings)) return null;
  const t = pickNs(lang, { join: nsJoin }).join;
  return (
    <section id="judein" className="fb-card mt-6 flex scroll-mt-40 flex-wrap items-center justify-between gap-3 p-4">
      <p className="min-w-0 flex-1 basis-60 text-base text-ink-2">{t.cardLead[role](name)}</p>
      <Link href={joinHref(role, slug)} prefetch={false} className={buttonClass('secondary', 'md')}>
        {t.cardCta[role]}
      </Link>
    </section>
  );
}

/** The same on a feature's own page (list, rates, rides…): its category says who can join. */
export async function FeatureJoin({ slug }: { slug: string }): Promise<ReactNode> {
  const s = await getShell();
  const c = s.home.rail.find((x) => x.slug === slug);
  return c ? <JoinCard lang={s.lang} role={c.joinRole} slug={c.slug} name={s.lang === 'hi' ? (c.nameHi ?? c.name) : c.name} settings={s.settings.raw} /> : null;
}
