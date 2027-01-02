'use client';

import { useState } from 'react';

/**
 * v2 P3c — a shop's YouTube video (A35). Nothing from YouTube loads until the customer taps:
 * no iframe, no thumbnail, no cookie (youtube-nocookie). Keeps the product page light on 3G.
 */
export function SellerVideo({ youtubeId, play, note, title }: { youtubeId: string; play: string; note?: string; title: string }) {
  const [open, setOpen] = useState(false);
  if (!/^[\w-]{11}$/.test(youtubeId)) return null;
  if (!open) {
    return (
      <div className="mt-3">
        <button type="button" onClick={() => setOpen(true)} className="fb-btn fb-btn-secondary min-h-12 w-full sm:w-auto">
          {play}
        </button>
        {note ? <p className="mt-1 text-sm text-ink-3">{note}</p> : null}
      </div>
    );
  }
  return (
    <div className="mt-3 aspect-video w-full overflow-hidden rounded-lg bg-black">
      <iframe
        className="h-full w-full"
        src={`https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&rel=0`}
        title={title}
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}
