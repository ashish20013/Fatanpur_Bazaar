import type { ReactNode } from 'react';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl } from '@/lib/format';
import { ProductArt } from './ProductArt';
import { SafeImg } from './SafeImg';

/**
 * A product's picture. Real photo when the owner has uploaded one; otherwise a designed label tile
 * (category colour + a coloured drawing + the Hindi name) — honest, crisp, and a few bytes over 3G,
 * because every drawing is one <use> into the shared sprite. We never fake a photo: the drawing is
 * plainly a drawing, carries no brand or packaging, and disappears the moment a real photo is
 * uploaded for that product.
 */
export function ProductVisual({
  name,
  nameHi,
  image,
  icon,
  family,
  lang,
  size = 'md',
  priority = false,
  width = 300,
}: {
  name: string;
  nameHi: string | null;
  image: string | null;
  icon: string | null | undefined;
  family: string | null | undefined;
  lang: 'hi' | 'en';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  priority?: boolean;
  width?: number;
}): ReactNode {
  const src = imageUrl(image, PUBLIC_API_URL);
  const art = { name, nameHi, icon, family, lang, size };
  if (!src) return <ProductArt {...art} />;
  return (
    <SafeImg
      src={src}
      alt={lang === 'hi' ? (nameHi ?? name) : name}
      width={width}
      height={width}
      loading={priority ? 'eager' : 'lazy'}
      decoding={priority ? 'sync' : 'async'}
      fetchPriority={priority ? 'high' : 'auto'}
      className="aspect-square h-full w-full bg-white object-contain"
      fallbackArt={art}
    />
  );
}
