/** v2 P11e (A46) — turning what the phone read off a photo into the same text a person would have typed. */
export interface ReadLine {
  text: string;
  /** left, top and height of the line in the picture */
  x: number;
  y: number;
  h: number;
}
/**
 * A written list often has the goods on the left and the amount on the right; the reader hands those back as separate
 * pieces. Pieces at the same height make one line again, left to right. "1." / "2)" in front is the list's own numbering.
 */
export function joinRows(lines: readonly ReadLine[], maxLines = 40, maxChars = 1000): string {
  const mid = (l: ReadLine): number => l.y + l.h / 2;
  const rows: ReadLine[][] = [];
  for (const l of [...lines].filter((x) => x.text.trim() && x.h > 0).sort((a, b) => mid(a) - mid(b))) {
    const row = rows[rows.length - 1];
    const same = row && Math.abs(mid(l) - row.reduce((s, r) => s + mid(r), 0) / row.length) < 0.5 * Math.min(l.h, ...row.map((r) => r.h));
    if (same) row.push(l);
    else rows.push([l]);
  }
  const out: string[] = [];
  let size = 0;
  for (const row of rows) {
    const s = row
      .sort((a, b) => a.x - b.x)
      .map((r) => r.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[(]?[0-9०-९]{1,2}\s?[.)\]:]\s*(?=\D)/, '')
      .replace(/^[•*\-–—✓]+\s*/, '');
    if ((s.match(/[a-z\u0904-\u0939\u0958-\u0961]/gi) ?? []).length < 2) continue; // a stray stroke, a price alone
    if (out.length >= maxLines || size + s.length + 1 > maxChars) break;
    out.push(s);
    size += s.length + 1;
  }
  return out.join('\n');
}
