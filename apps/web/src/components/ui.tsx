import type { ReactNode } from 'react';
import { plainCode } from '@fb/shared-types/dist/plain-code';
import { Icon } from './icons';

/**
 * §9 base UI: ek hi radius/shadow family, har interactive element ke saare states,
 * skeleton (spinner nahi), aur 48px tap targets.
 */
type ButtonVariant = 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

/**
 * Buttons are CSS component classes (globals.css → `.fb-btn*`), not a long utility string: the same
 * look, but a product grid of 30 "खरीदें" buttons now sends ~30 bytes of class per button instead of
 * ~420 — in the HTML and again in the page data. Variant/size names map 1:1 to the classes.
 */
// Written out in full (not `fb-btn-${variant}`) so Tailwind's content scan sees every class name and keeps it.
const VARIANT: Record<ButtonVariant, string> = {
  primary: 'fb-btn-primary',
  gold: 'fb-btn-gold',
  secondary: 'fb-btn-secondary',
  ghost: 'fb-btn-ghost',
  danger: 'fb-btn-danger',
};
const SIZE: Record<Size, string> = { sm: 'fb-btn-sm', md: 'fb-btn-md', lg: 'fb-btn-lg' };

export function buttonClass(variant: ButtonVariant = 'primary', size: Size = 'md', full = false): string {
  return `fb-btn ${VARIANT[variant]} ${SIZE[size]}${full ? ' w-full' : ''}`;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }): ReactNode {
  return <div className={`fb-card p-3 ${className}`}>{children}</div>;
}

export function Badge({ children, tone = 'ok' }: { children: ReactNode; tone?: 'ok' | 'warn' | 'danger' | 'info' | 'muted' }): ReactNode {
  const tones: Record<string, string> = {
    ok: 'bg-em-100 text-em-800',
    warn: 'bg-au-100 text-au-800',
    danger: 'bg-[#fdecea] text-danger',
    info: 'bg-[#e7f1f6] text-info',
    muted: 'bg-g-50 text-ink-2',
  };
  return <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold ${tones[tone]}`}>{typeof children === 'string' ? plainCode(children) : children}</span>;
}

export function Skeleton({ className = '' }: { className?: string }): ReactNode {
  return <div className={`fb-skeleton ${className}`} aria-hidden="true" />;
}

/** §18 — har data view pe loading + empty + error, teenon. */
export function EmptyState({ icon, title, body, action }: { icon: string; title: string; body?: string; action?: ReactNode }): ReactNode {
  return (
    <div className="fb-empty flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <div className="fb-empty-pic grid h-16 w-16 place-items-center rounded-full border border-au-300 bg-au-50 text-em-700" aria-hidden="true">
        {/^[a-z0-9-]+$/.test(icon) ? <Icon name={icon} size={30} stroke={1.5} /> : <span className="text-2xl">{icon}</span>}
      </div>
      <p className="fb-empty-title fb-display text-xl text-ink">{title}</p>
      {body ? <p className="max-w-sm text-base text-ink-2">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Stars({ avg, count }: { avg: string | number; count: number }): ReactNode {
  if (!count) return null;
  const v = Math.round(Number(avg) * 10) / 10;
  return (
    <span className="inline-flex items-center gap-1 text-sm text-ink-2" aria-label={`रेटिंग ${v} — ${count} लोगों ने दी`}>
      <span className="text-au-600" aria-hidden="true">★</span>
      <span className="font-semibold text-ink">{v}</span>
      <span className="text-ink-3">({count})</span>
    </span>
  );
}

export function SectionTitle({ children, href, more }: { children: ReactNode; href?: string; more?: string }): ReactNode {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-2">
      <h2 className="fb-display text-xl text-ink">{children}</h2>
      {href ? (
        <a className="text-base font-semibold text-em-700 underline-offset-2 hover:underline" href={href}>
          {more}
        </a>
      ) : null}
    </div>
  );
}
