import { Inject, Injectable } from '@nestjs/common';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ENV, type Env } from '../../config/config.module';
import { AppError } from '../../common/errors';
import { openPhoto, productSquare } from '../../common/utils/image';
import { Log } from '../../common/logger';
import { checkImage, type ImageKind } from '@fb/shared-types';
import { isImage, sniffMime } from '../../common/utils/filetype';
import { shortRandom } from '../../common/utils/ids';

const VIDEO_PICTURE_BYTES = 20 * 1024;

export interface StoredImage {
  url: string; // 600w
  urlSm: string; // 200w
  urlLg: string; // 1200w
  width: number;
  height: number;
  files: string[];
}

/**
 * A27 — resize ONCE at upload (never at request time): EXIF stripped, WebP q82, 200/600/1200 w.
 * Date folders keep any one directory small (inode-friendly listing on shared hosting).
 *
 * Upload is ATOMIC: if any variant fails to write, every file already written for that upload
 * is removed so the DB never points at a partial set. Without this a sharp crash mid-loop
 * leaves (say) the 200 w on disk but not the 600 w, and the product card shows a picture
 * while the detail page shows a broken image — the exact symptom the audit found.
 */
@Injectable()
export class ImagesService {
  constructor(@Inject(ENV) private readonly env: Env) {}

  async storeProductImage(buf: Buffer, slug: string, kind: ImageKind = 'products', light = false): Promise<StoredImage> {
    // The hard ceiling first, before sharp is asked to decode anything: a 40 MB file must be
    // refused on its length alone, not after the server has tried to build a bitmap out of it.
    if (buf.length > this.env.UPLOAD_MAX_MB * 1024 * 1024) throw new AppError('PAYLOAD_TOO_LARGE');
    if (!isImage(sniffMime(buf))) throw new AppError('UNSUPPORTED_FILE');
    const meta = await openPhoto(buf).metadata();
    if (!meta.width || !meta.height) throw new AppError('UNSUPPORTED_FILE');
    /*
     * The size and shape rules are checked HERE as well as in the browser, and this is the
     * check that counts. The browser's copy exists so a 5 MB phone photo never leaves the phone —
     * a real saving on 3G — but anyone can post straight to this endpoint, so a rule only the
     * client enforces is a suggestion.
     */
    const bad = checkImage(kind, { bytes: buf.length, width: meta.width, height: meta.height });
    if (bad) throw new AppError('BUSINESS_RULE', { reason: bad.hi, reasonEn: bad.en });
    const now = new Date();
    const rel = `${kind}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
    const dir = join(this.env.STORAGE_PATH, 'uploads', rel);
    await mkdir(dir, { recursive: true });
    const base = `${slug.slice(0, 60)}-${shortRandom()}`;
    /*
     * A category picture is now a shop-front card on the rail, not a 70 px medallion, so 200 px is
     * too soft on a 2x/3x phone and 600 px is twenty times more than the card can show. 320 px sits
     * exactly where the card needs it — crisp at 3x, about 15 KB.
     */
    // P3c (owner 10 Dec): a product is ONE 600×600 master (15–20 KB) + a 300×300 grid thumb (~5–8 KB).
    const widths = kind === 'banners' ? [640, 1280] : kind === 'categories' ? [320, 600, 1200] : [300, 600];
    const files: string[] = [];
    let w600 = { width: 600, height: 600 };

    // --- ATOMIC WRITE: all variants succeed or none remain on disk ---
    try {
      for (const w of widths) {
        const file = `${base}-${w}.webp`;
        // Product shots are squared (1:1 grid, zero CLS); banners keep the 6.4:1 advertising strip.
        const square = kind === 'products' || light ? await productSquare(buf, w) : null;
        const pipeline = square ?? openPhoto(buf).rotate().resize(kind === 'banners' ? { width: w, height: Math.round(w / 6.4), fit: 'cover' } : { width: w, height: w, fit: 'cover', position: 'attention' });
        /*
         * The rail loads six to eleven category pictures before anything is tapped, so their weight is
         * paid by every visitor on every first visit — on a 3G phone that is the difference between a
         * shop front appearing and a grey box. At 82 they came to roughly 28 KB each; at 72 they are
         * near 14 KB, and the loss is invisible at a card 96 px wide. A product photo is inspected
         * before it is bought and keeps the higher setting.
         */
        const quality = kind === 'categories' && w <= 320 ? 72 : 82;
        const target = kind === 'products' || kind === 'board' || light ? PRODUCT_TARGET_BYTES[w] : undefined;
        const out = target ? await fitToBytes(pipeline, target, kind === 'board') : await pipeline.webp({ quality }).toBuffer({ resolveWithObject: true });
        await writeFile(join(dir, file), out.data);
        if (w === 600) w600 = { width: out.info.width, height: out.info.height };
        files.push(join(dir, file));
      }
    } catch (err) {
      // One variant failed — remove every file that DID write so the DB never points at a
      // partial set. A missing file is fine (ENOENT ignored); a permission error is logged
      // but must not mask the original failure.
      Log.error('image.variant_failed', { slug, kind, writtenSoFar: files.length, total: widths.length, err: err instanceof Error ? err.message : String(err) });
      await Promise.allSettled(files.map((f) => unlink(f).catch((e) => {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') Log.warn('image.rollback_unlink', { file: f, err: String(e) });
      })));
      throw new AppError('INTERNAL', {}, { hi: 'फ़ोटो सेव नहीं हो पाई — दोबारा कोशिश करें' });
    }

    const url = (w: number): string => `${this.env.PUBLIC_UPLOAD_URL}/${rel}/${base}-${w}.webp`;
    const small = kind === 'banners' ? 640 : kind === 'categories' ? 320 : 300;
    return { url: url(600), urlSm: url(small), urlLg: url(kind === 'products' ? 600 : 1280), width: w600.width, height: w600.height, files };
  }

  /** C284 — the still of a YouTube video: 480×270, never over 20 KB. Written whole, then renamed, so a page never gets half a file. */
  async storeVideoPicture(buf: Buffer, id: string): Promise<void> {
    if (!/^[\w-]{11}$/.test(id) || !isImage(sniffMime(buf))) throw new AppError('UNSUPPORTED_FILE');
    const dir = join(this.env.STORAGE_PATH, 'uploads', 'videos');
    await mkdir(dir, { recursive: true });
    const out = await fitToBytes(openPhoto(buf).resize({ width: 480, height: 270, fit: 'cover' }), VIDEO_PICTURE_BYTES, true);
    const part = join(dir, `${id}.${shortRandom()}.part`);
    await writeFile(part, out.data);
    await rename(part, join(dir, `${id}.webp`));
  }

  /** Delete the stored variants when a product image row is deleted (no orphan files). */
  async removeByUrl(url: string): Promise<void> {
    const prefix = `${this.env.PUBLIC_UPLOAD_URL}/`;
    if (!url.startsWith(prefix)) return;
    const rel = url.slice(prefix.length).replace(/-(200|300|320|600|640|1200|1280)\.webp$/, '');
    if (rel.includes('..')) return;
    // Every width any `kind` can produce — a missing file is ignored below, so listing all is safe.
    for (const w of [200, 300, 320, 600, 640, 1200, 1280]) {
      try {
        await unlink(join(this.env.STORAGE_PATH, 'uploads', `${rel}-${w}.webp`));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') Log.warn('image.unlink_failed', { err: String(e) });
      }
    }
  }
}

/** P3c — product master ≤ 20 KB, grid thumb ≤ 8 KB (owner 10 Dec: 600×600 at 15–20 KB, 300×300 at ~5–8 KB). */
const PRODUCT_TARGET_BYTES: Record<number, number> = { 600: 20 * 1024, 300: 8 * 1024 };
/** Highest first: the first quality that fits is the best picture that fits. */
const QUALITY_STEPS = [82, 76, 70, 64, 58, 52, 46, 40, 34];

/**
 * Encode WebP at the highest quality that fits the byte budget. A plain photo usually fits at 70–80;
 * a busy one goes lower. If even the lowest step is over, the lowest step is kept — a slightly larger
 * file is better than a smeared picture (MASTER §18.2: "machine sabse achhi quality nikalegi").
 */
async function fitToBytes(pipeline: sharp.Sharp, maxBytes: number, never = false): Promise<{ data: Buffer; info: sharp.OutputInfo }> {
  const steps: { q: number; blur?: number }[] = QUALITY_STEPS.map((q) => ({ q }));
  // C273 — on the notice board 20 KB is a limit, not an aim: a very busy photo (a field, a tree) goes softer still
  if (never) steps.push({ q: 26 }, { q: 18 }, { q: 18, blur: 1.2 }, { q: 10, blur: 2 }, { q: 4, blur: 4 }, { q: 1, blur: 10 });
  const plain = await pipeline.clone().png({ compressionLevel: 1 }).toBuffer();
  const encode = ({ q, blur }: { q: number; blur?: number }): Promise<{ data: Buffer; info: sharp.OutputInfo }> =>
    (blur ? sharp(plain).blur(blur) : sharp(plain)).webp({ quality: q, effort: 5, smartSubsample: true }).toBuffer({ resolveWithObject: true });
  // Each step is smaller than the one before, so the best one that fits is found by halving: 4 pictures made, not 15.
  let best: { data: Buffer; info: sharp.OutputInfo } | null = null;
  let [from, to] = [0, steps.length - 1];
  while (from <= to) {
    const mid = (from + to) >> 1;
    const out = await encode(steps[mid]!);
    if (out.data.length <= maxBytes) {
      best = out;
      to = mid - 1;
    } else from = mid + 1;
  }
  return best ?? encode(steps[steps.length - 1]!);
}
