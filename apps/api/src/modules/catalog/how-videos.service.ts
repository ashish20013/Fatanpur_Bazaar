import { Inject, Injectable } from '@nestjs/common';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { HOW_VIDEO_SLOTS, youtubeId, type HowVideo } from '@fb/shared-types';
import { ENV, type Env } from '../../config/config.module';
import { Log } from '../../common/logger';
import { SettingsService } from '../settings/settings.service';
import { ImagesService } from './images.service';

const RETRY_MS = 10 * 60_000;
const PICTURE_MAX_BYTES = 3 * 1024 * 1024;
/** The large picture is missing for some videos; the small one always exists. Both are 16:9 without black bars. */
const PICTURE_NAMES = ['maxresdefault', 'mqdefault'];

/**
 * C284 — the "how to order" videos. The picture shown before play is our own copy, so opening the
 * home page sends nothing about the visitor to YouTube and costs a 3G phone at most 20 KB.
 */
@Injectable()
export class HowVideosService {
  private readonly askedAt = new Map<string, number>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly images: ImagesService,
  ) {}

  async list(): Promise<HowVideo[]> {
    if (!(await this.settings.bool('how_videos_enabled', true))) return [];
    const videos: HowVideo[] = [];
    for (const n of HOW_VIDEO_SLOTS) {
      const id = youtubeId(await this.settings.str(`how_video_${n}_url`, ''));
      if (!id || videos.some((v) => v.youtubeId === id)) continue;
      const [hi, en] = [await this.settings.str(`how_video_${n}_title_hi`, ''), await this.settings.str(`how_video_${n}_title_en`, '')];
      videos.push({ youtubeId: id, titleHi: hi || en, titleEn: en || hi, imageUrl: await this.picture(id) });
    }
    return videos;
  }

  private async picture(id: string): Promise<string | null> {
    try {
      await access(join(this.env.STORAGE_PATH, 'uploads', 'videos', `${id}.webp`));
      return `${this.env.PUBLIC_UPLOAD_URL}/videos/${id}.webp`;
    } catch {
      const last = this.askedAt.get(id) ?? 0;
      if (Date.now() - last > RETRY_MS) {
        this.askedAt.set(id, Date.now());
        void this.fetchPicture(id).catch((e: unknown) => Log.warn('how_video.picture_failed', { id, err: String(e) }));
      }
      return null;
    }
  }

  /** The host is fixed and `id` has been matched as 11 safe characters, so no address of the admin's choosing is ever opened. */
  async fetchPicture(id: string): Promise<boolean> {
    for (const name of PICTURE_NAMES) {
      const res = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg`, { redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!res.ok || Number(res.headers.get('content-length') ?? 0) > PICTURE_MAX_BYTES) continue;
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > PICTURE_MAX_BYTES) continue;
      await this.images.storeVideoPicture(bytes, id);
      return true;
    }
    return false;
  }
}
