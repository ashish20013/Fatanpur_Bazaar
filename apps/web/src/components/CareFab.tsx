import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Lang } from '@/lib/i18n';
import { Icon } from './icons';

/** C232 (owner 27 Dec) — customer care from every screen, signed in or not: this and the menu are its only two doors.
 *  A plain link (home budget); globals.css keeps it above whatever is pinned to the bottom and off the chat screens. */
export function CareFab({ lang, href = '/chat' }: { lang: Lang; href?: string }): ReactNode {
  const label = lang === 'hi' ? 'कस्टमर केयर से बात करें' : 'Talk to customer care';
  return (
    <Link href={href} prefetch={false} aria-label={label} title={label} className="fb-care">
      <Icon name="headset" size={24} />
    </Link>
  );
}
