/** C284 — up to three "how to order" videos on the home page, pasted by the admin as YouTube links. */
export const HOW_VIDEO_SLOTS = [1, 2, 3] as const;

const YOUTUBE = String.raw`https://(?:www\.|m\.)?(?:youtube\.com/(?:watch\?(?:\S*&)?v=|shorts/|live/|embed/)|youtu\.be/)([\w-]{11})(?:[?&#/]\S*)?`;

/** For a settings field: empty, or a link to one video (never a channel or a playlist). */
export const YOUTUBE_LINK_PATTERN = `^(|${YOUTUBE})$`;

const LINK = new RegExp(`^${YOUTUBE}$`);

/** The 11-character id of a YouTube link, or null. Only the id is ever sent to a page. */
export function youtubeId(link: string | null | undefined): string | null {
  return LINK.exec((link ?? '').trim())?.[1] ?? null;
}

export const youtubeWatchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;
/** The player that sets no cookie before the video is started. */
export const youtubePlayerUrl = (id: string): string => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`;

export interface HowVideo {
  youtubeId: string;
  titleHi: string;
  titleEn: string;
  /** our own small copy of the video's picture; null until the server has it */
  imageUrl: string | null;
}
