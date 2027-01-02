import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '../errors';
import { isImage, sniffMime } from './filetype';
import { uuid } from './ids';
import { openPhoto } from './image';

const MAX_BYTES = 5 * 1024 * 1024;

/** A person's paper (prescription, test report): photo or PDF, judged by its bytes, kept outside the public folder. */
export async function savePrivate(storage: string, folder: 'rx' | 'reports', ownerId: number, buf: Buffer): Promise<{ rel: string; mime: 'image/jpeg' | 'application/pdf'; size: number }> {
  if (buf.length > MAX_BYTES) throw new AppError('PAYLOAD_TOO_LARGE');
  const mime = sniffMime(buf); // real content, not the extension
  if (!mime) throw new AppError('UNSUPPORTED_FILE');
  let out = buf;
  let ext = 'pdf';
  if (isImage(mime)) {
    // Re-encode: strips EXIF/GPS and any payload smuggled after the image data.
    out = await openPhoto(buf).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    ext = 'jpg';
  } else if (!buf.subarray(0, 1024).toString('latin1').startsWith('%PDF-')) {
    throw new AppError('UNSUPPORTED_FILE');
  }
  await mkdir(join(storage, 'private', folder, String(ownerId)), { recursive: true, mode: 0o700 });
  const rel = `private/${folder}/${ownerId}/${uuid()}.${ext}`; // server-generated name; user input never in the path
  await writeFile(join(storage, rel), out, { mode: 0o600 });
  return { rel, mime: ext === 'jpg' ? 'image/jpeg' : 'application/pdf', size: out.length };
}
