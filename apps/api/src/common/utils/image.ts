import sharp, { type Sharp } from 'sharp';

/**
 * v2 P12b — the one way a stranger's picture is opened. 70 million dots is more than any phone here takes (50 MP), and
 * little enough that a 50 KB file made to open into gigabytes is refused before a single dot is read.
 */
export const openPhoto = (buf: Buffer): Sharp => sharp(buf, { failOn: 'error', limitInputPixels: 70_000_000 });

/**
 * C187 (owner 26 Dec) — a shop photo mostly comes with a wide white border, so the thing itself was half as big as its
 * card. When all four corners are white the border is cut off and the product fills 94% of a white square. Any other
 * photo (a shelf, a plate on a table) is left to the caller: null.
 */
export async function productSquare(buf: Buffer, size: number): Promise<Sharp | null> {
  const flat = await openPhoto(buf).rotate().flatten({ background: '#ffffff' }).toBuffer();
  const { data, info } = await sharp(flat).resize(48, 48, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const white = (x: number, y: number): boolean => [0, 1, 2].every((c) => (data[(y * info.width + x) * info.channels + c] ?? 0) >= 238);
  if (![[0, 0], [47, 0], [0, 47], [47, 47]].every(([x, y]) => white(x as number, y as number))) return null;
  const cut = await sharp(flat).trim({ background: '#ffffff', threshold: 20 }).toBuffer({ resolveWithObject: true }).catch(() => null);
  if (!cut || cut.info.width < 24 || cut.info.height < 24) return null; // nothing but white
  const inner = Math.round(size * 0.94);
  const body = await sharp(cut.data).resize({ width: inner, height: inner, fit: 'inside' }).toBuffer({ resolveWithObject: true });
  return sharp({ create: { width: size, height: size, channels: 3, background: '#ffffff' } }).composite([{ input: body.data, gravity: 'centre' }]);
}
