import Link from 'next/link';
import type { ReactNode } from 'react';

/** The owner's wordmark (Marcellus, gold on emerald) — an SVG, crisp at any size, cached once. On a phone the full name is on one line (C223). */
export function Logo({ label, height = 38 }: { label: string; height?: number }): ReactNode {
  const width = Math.round((height * 397) / 150);
  return (
    <Link href="/" aria-label={label} className="flex shrink-0 items-center rounded-sm py-0.5">
      <picture className="contents">
        <source media="(min-width: 1024px)" srcSet="/brand/wordmark.svg" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/brand/wordmark-line.svg"
          alt={label}
          width={width}
          height={height}
          decoding="async"
          fetchPriority="high"
          className="block h-auto w-[104px] font-semibold text-white max-lg:aspect-[731/104] min-[350px]:w-[116px] lg:h-[40px] lg:w-auto"
        />
      </picture>
    </Link>
  );
}
