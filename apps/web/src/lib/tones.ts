/**
 * Calm colour family per top-level category — used by the product label tile and the category
 * medallions. Muted, desaturated tones (never neon) so a long page of them stays restful.
 * Keys are root-category slugs; anything new the admin adds gets a stable tone from its slug.
 */
export interface Tone {
  bg: string;
  fg: string;
}

const TONES: Record<string, Tone> = {
  kirana: { bg: '#f3ead6', fg: '#6b5220' },
  'fal-sabzi': { bg: '#e6eee0', fg: '#2e5b3a' },
  'fast-food': { bg: '#f4e5dc', fg: '#8a3d26' },
  mithai: { bg: '#f4e4e6', fg: '#86324a' },
  electronics: { bg: '#e3e9f0', fg: '#2d4a66' },
  beauty: { bg: '#ece5f1', fg: '#5a3d73' },
  kapde: { bg: '#e5e7f2', fg: '#37428a' },
  'joote-chappal': { bg: '#ece5dd', fg: '#5e4a3a' },
  kheti: { bg: '#e9ecd8', fg: '#4f5a1e' },
  'building-material': { bg: '#e9e6df', fg: '#4b4943' },
  'body-checkup': { bg: '#dfeeeb', fg: '#1f5e58' },
  doctor: { bg: '#e1ecf1', fg: '#22566e' },
  dawai: { bg: '#e2f0e8', fg: '#1f6446' },
  'bhada-gadi': { bg: '#f1e9d6', fg: '#6a5321' },
  'ghar-sewa': { bg: '#e5e9ec', fg: '#3b4a55' },
};
const FALLBACK: Tone[] = [
  { bg: '#e6eee0', fg: '#2e5b3a' },
  { bg: '#f3ead6', fg: '#6b5220' },
  { bg: '#e3e9f0', fg: '#2d4a66' },
  { bg: '#ece5f1', fg: '#5a3d73' },
];

export function toneFor(slug: string | null | undefined): Tone {
  if (!slug) return FALLBACK[0] as Tone;
  const t = TONES[slug];
  if (t) return t;
  return FALLBACK[hash(slug) % FALLBACK.length] as Tone;
}

function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * The same tone, nudged a little, chosen from the product's own name.
 *
 * Sixteen vegetables sharing one family colour and one line icon read as a single stamp repeated sixteen
 * times, so each tile's shade is shifted by a few percent of lightness. The shift is derived from the
 * name: a product's tile looks the same on every screen and after every deploy.
 */
export function tileLook(family: string | null | undefined, seed: string): Tone {
  const tone = toneFor(family);
  const h = hash(seed);
  // −4 … +4 percentage points of lightness
  return { bg: shiftLightness(tone.bg, ((h >> 3) % 9) - 4), fg: tone.fg };
}

/** #rrggbb → the same hue, `delta` percentage points lighter or darker. Clamped, never clipped. */
function shiftLightness(hex: string, delta: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const f = 1 + delta / 100;
  const ch = (shift: number): string => {
    const v = Math.round(Math.min(255, Math.max(0, ((n >> shift) & 0xff) * f)));
    return v.toString(16).padStart(2, '0');
  };
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}
