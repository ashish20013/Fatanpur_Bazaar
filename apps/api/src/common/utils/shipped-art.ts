import { constants, copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Log } from '../logger';

/**
 * C177 — pictures of the feature categories travel with the code, but the server's storage is a volume outside the
 * image: at start each one that is missing there is put beside the other category pictures. A file that is there stays.
 */
export function putShippedArt(uploads: string, from = join(__dirname, '../../data/category-art')): number {
  const to = join(uploads, 'categories', 'seed');
  let put = 0;
  try {
    mkdirSync(to, { recursive: true });
    for (const f of readdirSync(from)) {
      try {
        copyFileSync(join(from, f), join(to, f), constants.COPYFILE_EXCL);
        put += 1;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
    }
  } catch (e) {
    // a category without its picture shows its icon: never a reason not to start
    Log.error('category-art.failed', { err: e instanceof Error ? e.message : String(e) });
  }
  return put;
}
