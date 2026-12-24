import sharp, { type Sharp } from 'sharp';

/**
 * v2 P12b — the one way a stranger's picture is opened. 70 million dots is more than any phone here takes (50 MP), and
 * little enough that a 50 KB file made to open into gigabytes is refused before a single dot is read.
 */
export const openPhoto = (buf: Buffer): Sharp => sharp(buf, { failOn: 'error', limitInputPixels: 70_000_000 });
