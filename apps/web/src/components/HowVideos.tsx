import { youtubePlayerUrl, youtubeWatchUrl, type HowVideo } from '@fb/shared-types';
import type { ReactNode } from 'react';
import type { Lang } from '@/lib/i18n';
import { sections as nsSections } from '@/lib/i18n/ns/sections';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl } from '@/lib/format';
import { pickNs } from '@/lib/i18n/pick';
import { VideoBox } from './VideoBox';

/** C284 — the owner's videos under "How to order": plays here on a tap, or opens in YouTube. */
export function HowVideos({ videos, lang }: { videos: HowVideo[]; lang: Lang }): ReactNode {
  const t = pickNs(lang, { sections: nsSections }).sections;
  return (
    <>
      <h3 className="mb-2 mt-5 text-lg font-bold">{t.howVideos}</h3>
      <ul className="grid gap-3 sm:grid-cols-3">
        {videos.map((v, i) => {
          const name = (lang === 'hi' ? v.titleHi : v.titleEn) || t.howVideo(i + 1);
          return (
            <li key={v.youtubeId} className="fb-card overflow-hidden">
              <VideoBox src={youtubePlayerUrl(v.youtubeId)} name={name} playLabel={t.playVideo(name)} imageUrl={imageUrl(v.imageUrl, PUBLIC_API_URL)} />
              <div className="px-3 pt-2">
                <p className="text-body font-semibold leading-snug">{name}</p>
                <a href={youtubeWatchUrl(v.youtubeId)} target="_blank" rel="noopener" className="inline-flex min-h-12 items-center text-base font-semibold text-em-700">
                  {t.onYoutube} ↗
                </a>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
