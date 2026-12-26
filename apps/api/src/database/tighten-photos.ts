import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Knex } from 'knex';
import { productSquare } from '../common/utils/image';

type Undo = { id: number; from: string | null; to: string }[];
const SIZE = 320;

/**
 * C187 — the small card photo of products uploaded before the white border was cut at upload. Makes a new file next to
 * the old one and points `url_sm` at it; the big photo and every old file stay. `apply: false` only counts.
 * `undo` puts every `url_sm` back from the list the last run wrote.
 */
export async function tightenPhotos(db: Knex, o: { storage: string; base: string; apply: boolean; undo?: boolean }): Promise<{ total: number; done: number; skipped: number; missing: number }> {
  const undoFile = join(o.storage, 'tighten-photos-undo.json');
  const past: Undo = existsSync(undoFile) ? (JSON.parse(await readFile(undoFile, 'utf8')) as Undo) : [];
  if (o.undo) {
    let n = 0;
    for (const u of past) n += await db('product_images').where({ id: u.id, url_sm: u.to }).update({ url_sm: u.from });
    return { total: past.length, done: n, skipped: past.length - n, missing: 0 };
  }
  const rows = (await db('product_images').orderBy('id').select('id', 'url', 'url_sm')) as { id: number; url: string; url_sm: string | null }[];
  const r = { total: rows.length, done: 0, skipped: 0, missing: 0 };
  for (const p of rows) {
    const rel = p.url.startsWith(`${o.base}/`) ? p.url.slice(o.base.length + 1) : null;
    const file = rel && !rel.includes('..') ? join(o.storage, 'uploads', rel) : null;
    if (!rel || !file || !existsSync(file)) {
      r.missing++;
      continue;
    }
    const to = p.url.replace(/-\d+\.webp$/, `-${SIZE}.webp`);
    const square = to === p.url || p.url_sm === to ? null : await productSquare(await readFile(file), SIZE).catch(() => null);
    if (!square) {
      r.skipped++;
      continue;
    }
    r.done++;
    if (!o.apply) continue;
    await writeFile(join(o.storage, 'uploads', to.slice(o.base.length + 1)), await square.webp({ quality: 74, effort: 5, smartSubsample: true }).toBuffer());
    past.push({ id: p.id, from: p.url_sm, to });
    await writeFile(undoFile, JSON.stringify(past)); // before the row changes: whatever happens next can be undone
    await db('product_images').where({ id: p.id }).update({ url_sm: to });
  }
  return r;
}
