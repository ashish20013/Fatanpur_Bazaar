import Link from 'next/link';
import type { ReactNode } from 'react';
import type { RootCategory } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl } from '@/lib/format';
import { ColourArt } from './icons';

/** v2 P12c — picture + name, three or more across: the services on the home page, the registrations on /judein. */
export function CategoryTiles({ lang, items, href }: { lang: Lang; items: RootCategory[]; href?: (c: RootCategory) => string }): ReactNode {
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
      {items.map((c) => {
        const src = imageUrl(c.image, PUBLIC_API_URL);
        return (
          <li key={c.id}>
            <Link href={href ? href(c) : (c.href ?? `/${c.slug}`)} prefetch={false} className="fb-card block overflow-hidden text-center no-underline">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {src ? <img src={src} alt="" width={320} height={320} loading="lazy" decoding="async" className="aspect-square w-full object-cover" /> : <span className="grid aspect-square place-items-center bg-au-50"><ColourArt name={`cat-${c.slug}`} fallback={c.icon ?? 'basket'} size={44} /></span>}
              <span className="block px-1 py-2 text-base font-semibold leading-tight text-ink">{lang === 'hi' ? (c.nameHi ?? c.name) : c.name}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
