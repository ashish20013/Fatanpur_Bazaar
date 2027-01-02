import type { ReactNode } from 'react';

/**
 * Our own picture with a play mark; the player takes its place on a tap. No script: a closed <details>
 * is not drawn, and a lazy iframe that is not drawn is not loaded, so YouTube is not contacted before the tap.
 */
export function VideoBox({ src, name, playLabel, imageUrl }: { src: string; name: string; playLabel: string; imageUrl: string | null }): ReactNode {
  return (
    <details className="group relative aspect-video bg-em-900">
      <summary aria-label={playLabel} className="absolute inset-0 grid cursor-pointer list-none place-items-center group-open:hidden [&::-webkit-details-marker]:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element -- already 480×270 and under 20 KB */}
        {imageUrl ? <img src={imageUrl} alt="" width={480} height={270} loading="lazy" className="absolute inset-0 h-full w-full object-cover" /> : null}
        <span className="relative grid h-14 w-14 place-items-center rounded-full bg-card text-2xl text-em-700 shadow">▶</span>
      </summary>
      <iframe className="absolute inset-0 h-full w-full" src={src} title={name} loading="lazy" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
    </details>
  );
}
