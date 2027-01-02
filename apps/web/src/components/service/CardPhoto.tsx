import type { CardExtras } from '@fb/shared-types';
import { listingWords } from '@fb/shared-types/dist/listing-words';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { feedback as nsFeedback } from '@/lib/i18n/ns/feedback';
import { SellerVideo } from '../SellerVideo';

/** The square photo of a service (C234); `fallback` stands in its place when there is none. */
export function CardPhoto({ photo, alt, big = false, fallback = null }: { photo?: CardExtras['photo']; alt: string; big?: boolean; fallback?: React.ReactNode }): React.ReactNode {
  if (!photo) return fallback;
  const size = big ? 600 : 300;
  // eslint-disable-next-line @next/next/no-img-element -- made at its final size by our own server
  return <img src={imageUrl(big ? photo.url : photo.sm, PUBLIC_API_URL) ?? undefined} width={size} height={size} alt={alt} loading={big ? 'eager' : 'lazy'} decoding="async" className={`aspect-square shrink-0 rounded-lg bg-paper-2 object-cover ${big ? 'w-full max-w-[320px]' : 'h-20 w-20'}`} />;
}

/** C312 — the accepted YouTube video of a service or medicine; nothing of it loads before the tap. */
export function CardVideo({ video, name, lang }: { video?: CardExtras['video']; name: string; lang: Lang }): React.ReactNode {
  return video ? <SellerVideo youtubeId={video} play={listingWords[lang].play} title={name} /> : null;
}

/** "★ 4.6 · 12 रिव्यू" */
export function RatingLine({ rating, lang }: { rating?: CardExtras['rating']; lang: Lang }): React.ReactNode {
  const t = pickNs(lang, { f: nsFeedback }).f;
  return rating ? (
    <span className="whitespace-nowrap text-base font-semibold">
      <span aria-hidden="true" className="text-au-700">★</span> {t.count(rating.avg, rating.count)}
    </span>
  ) : null;
}
