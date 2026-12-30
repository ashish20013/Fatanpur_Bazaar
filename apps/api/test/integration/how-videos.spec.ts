import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { HomeResponse } from '@fb/shared-types';
import { createTestApp, get, put, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createStaff, issueToken } from '../helpers/fixtures';
import { HowVideosService } from '../../src/modules/catalog/how-videos.service';

/** C284 — the owner's YouTube videos under "How to order". */
describe('how-to-order videos', () => {
  let t: TestApp;
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  let youtube: (url: string) => Promise<Response>;

  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await t.db('settings').where('key', 'like', 'how_video_%').update({ value: '' });
    await t.db('settings').where({ key: 'how_videos_enabled' }).update({ value: '1' });
    t.cache.del('settings:all');
    asked.length = 0;
    youtube = async () => new Response(null, { status: 404 });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith('https://i.ytimg.com/')) return realFetch(input, init);
      asked.push(url);
      return youtube(url);
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const owner = async (): Promise<string> => (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
  const save = async (changes: Record<string, string>): Promise<number> => (await put(t, '/admin/settings', { token: await owner(), body: { changes } })).status;
  const home = async (): Promise<HomeResponse> => {
    t.cache.del('catalog:home:hi:web');
    return (await get<HomeResponse>(t, '/catalog/home')).body.data as HomeResponse;
  };

  test('a pasted link shows on the home page, in order, once each; the switch hides them all', async () => {
    assert.deepEqual((await home()).howVideos, []);
    assert.equal(await save({
      how_video_1_url: 'https://youtu.be/vidOne00001?si=abc',
      how_video_1_title_hi: 'पहला ऑर्डर',
      how_video_2_url: 'https://www.youtube.com/watch?v=vidOne00001',
      how_video_3_url: 'https://www.youtube.com/shorts/vidTwo00002',
    }), 200);
    assert.deepEqual((await home()).howVideos, [
      { youtubeId: 'vidOne00001', titleHi: 'पहला ऑर्डर', titleEn: 'पहला ऑर्डर', imageUrl: null },
      { youtubeId: 'vidTwo00002', titleHi: '', titleEn: '', imageUrl: null },
    ]);
    assert.equal(await save({ how_videos_enabled: '0' }), 200);
    assert.deepEqual((await home()).howVideos, []);
  });

  test('a link to anything but one YouTube video is refused', async () => {
    for (const link of ['https://www.youtube.com/@shop', 'https://example.in/watch?v=vidOne00001', 'javascript:alert(1)']) {
      assert.notEqual(await save({ how_video_1_url: link }), 200, link);
    }
    assert.deepEqual((await home()).howVideos, []);
  });

  test('the picture is fetched once from YouTube, kept small on our side, and given from there', async () => {
    const id = `pic${Date.now().toString(36).slice(-8).padStart(8, '0')}`;
    const photo = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#2a7', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).jpeg().toBuffer();
    youtube = async (url) => (url.includes('maxres') ? new Response(null, { status: 404 }) : new Response(new Uint8Array(photo), { status: 200 }));
    const videos = t.app.get(HowVideosService);
    assert.equal(await videos.fetchPicture(id), true);
    assert.deepEqual(asked, [`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${id}/mqdefault.jpg`]);
    const file = join(process.env.STORAGE_PATH as string, 'uploads', 'videos', `${id}.webp`);
    assert.ok((await stat(file)).size <= 20 * 1024);
    const meta = await sharp(file).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ['webp', 480, 270]);

    asked.length = 0;
    await save({ how_video_1_url: `https://youtu.be/${id}` });
    assert.match((await home()).howVideos?.[0]?.imageUrl ?? '', new RegExp(`/videos/${id}\\.webp$`));
    assert.deepEqual(asked, [], 'no second visit to YouTube');
  });

  test('YouTube down, or answering with something that is not a picture: the home page still opens', async () => {
    youtube = async () => new Response('<html>', { status: 200 });
    await save({ how_video_1_url: 'https://youtu.be/vidBad00003' });
    const h = await home();
    assert.equal(h.howVideos?.[0]?.imageUrl, null);
    youtube = async () => { throw new Error('offline'); };
    await save({ how_video_1_url: 'https://youtu.be/vidOff00004' });
    assert.equal((await home()).howVideos?.[0]?.youtubeId, 'vidOff00004');
  });
});
