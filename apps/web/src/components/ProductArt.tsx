import type { ReactNode } from 'react';
import { tileLook } from '@/lib/tones';
import { ColourArt } from './icons';

export type ProductArtProps = {
  name: string;
  nameHi: string | null;
  icon: string | null | undefined;
  family: string | null | undefined;
  lang: 'hi' | 'en';
  size?: 'xs' | 'sm' | 'md' | 'lg';
};

/**
 * The designed label tile shown when a product has no photo (or its photo fails to load): category
 * colour + a coloured drawing (+ the name on the large size). No 'use client' — rendered by the server
 * for products without a photo, and by SafeImg in the browser only when a photo actually fails, so the
 * tile is never sent as page data for products that do have a photo.
 */
export function ProductArt({ name, nameHi, icon, family, lang, size = 'md' }: ProductArtProps): ReactNode {
  const title = lang === 'hi' ? (nameHi ?? name) : name;
  // Seeded with the product's own English name so the same item always looks the same.
  const tone = tileLook(family, name);
  const short = (nameHi ?? name).replace(/\s*\(.*\)\s*$/, '');
  const en = name.replace(/\s*\(.*\)\s*$/, '');
  const artSize = { xs: 28, sm: 38, md: 60, lg: 150 }[size];
  const iconSize = { xs: 20, sm: 26, md: 32, lg: 108 }[size];
  return (
    <div
      className="fb-tile aspect-square h-full w-full"
      style={{ '--tile-bg': tone.bg, '--tile-fg': tone.fg, backgroundImage: tone.gradient } as React.CSSProperties}
      role="img"
      aria-label={title}
    >
      <div className="fb-tile-in">
        <ColourArt
          name={`art-${icon ?? ''}`}
          fallback={icon ?? 'basket'}
          size={artSize}
          fallbackSize={iconSize}
          fallbackStroke={size === 'lg' ? 1.25 : 1.4}
          className={size === 'md' ? 'fb-art-md' : ''}
        />
        {size === 'lg' ? (
          <>
            <span className="fb-tile-name fb-tile-name-lg">{short}</span>
            <span className="fb-tile-en fb-tile-en-lg">{en}</span>
          </>
        ) : null}
      </div>
    </div>
  );
}
