import type { ReactNode } from 'react';
import type { Lang } from '@/lib/i18n';
import { Icon } from './icons';

/** C232 — customer care from every screen, signed in or not. Owner 31 Dec: a small box at the right, half way up, never a
 *  whole page. No script of its own (home budget): the browser opens the <details>, and only then loads what is in it. */
export function CareFab({ lang }: { lang: Lang }): ReactNode {
  const label = lang === 'hi' ? 'कस्टमर केयर से बात करें' : 'Talk to customer care';
  return (
    <details className="fb-care">
      <summary aria-label={label} title={label}>
        <Icon name="headset" size={24} className="fb-care-open" />
        <Icon name="x" size={22} className="fb-care-close" />
      </summary>
      <iframe src="/chat-box" title={label} loading="lazy" />
    </details>
  );
}
