import { Trail } from '@/components/Trail';
import Link from 'next/link';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { ProductDetail } from '@fb/shared-types';
import { EnquiryForm } from '@/components/EnquiryForm';
import { buttonClass } from '@/components/ui';
import { publicApi } from '@/lib/api';
import { dict } from '@/lib/i18n';
import { getShell } from '@/lib/shell';

// Private: a form, not content (MASTER §13 — robots Disallow + noindex).
export const metadata: Metadata = { title: 'पूछताछ करें — फतनपुर बाज़ार', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** MASTER §6 — "पूछताछ करें" for a product whose buying is switched off (or any question). */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }): Promise<ReactNode> {
  const sp = await searchParams;
  const { lang, me } = await getShell();
  const t = dict(lang);
  const slug = sp.p && /^[a-z0-9-]{1,220}$/.test(sp.p) ? sp.p : null;
  const p = slug ? await publicApi<ProductDetail>(`/catalog/products/${slug}`, 60).catch(() => null) : null;
  const item = p ? (lang === 'hi' ? (p.nameHi ?? p.name) : p.name) : lang === 'hi' ? 'एक सामान' : 'an item';
  const next = `/puchtach${slug ? `?p=${slug}` : ''}`;
  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 py-6">
      <Trail lang={lang} at={[...(p ? [{ name: item, path: `/product/${p.slug}` }] : []), { name: t.sellers.askTitle, path: '/puchtach' }]} />
      <h1 className="fb-display text-2xl">{t.sellers.askTitle}</h1>
      {p ? <p className="text-lg font-semibold">{item}</p> : null}
      <p className="text-base text-ink-2">{t.sellers.askHelp}</p>
      {me ? (
        <EnquiryForm lang={lang} productId={p?.id ?? null} item={item} name={me.name ?? null} />
      ) : (
        <Link href={`/login?next=${encodeURIComponent(next)}`} className={buttonClass('primary', 'md', true)}>{t.sellers.askLogin}</Link>
      )}
    </div>
  );
}
