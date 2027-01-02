import { hasDevanagari, skeleton } from '../common/utils/translit';

/**
 * A45 — "2 kilo aloo, aadha kilo pyaaz aur ek packet namak" → lines with a quantity and the shop's goods that fit.
 * Pure and deterministic (no paid service, nothing learned from the text). It never decides a doubtful item by itself:
 * `SURE` = one clear match, `ASK` = the customer picks, `NONE` = said plainly, never dropped.
 */
export type Dim = 'G' | 'ML' | 'PC' | 'UNIT';
export interface Quantity {
  value: number;
  /** grams, millilitres, pieces, or the shop's own packs; null = no unit was said */
  dim: Dim | null;
}
export interface IndexGood {
  id: number;
  name: string;
  nameHi: string | null;
  searchText: string;
  sold: number;
}
export interface ParsedLine {
  /** the customer's own words for this line */
  asked: string;
  qty: Quantity | null;
  match: 'SURE' | 'ASK' | 'NONE';
  /** best first; one entry when SURE */
  ids: number[];
}
export const MAX_LINES = 40;
export const MAX_CHARS = 1000;
const MAX_OPTIONS = 4;

// ── words ──────────────────────────────────────────────────────────────────────
const NUM: Record<string, number> = {};
const num = (v: number, words: string): void => {
  for (const w of words.split(' ')) NUM[w] = v;
};
num(1, 'ek एक one');
num(2, 'do दो two');
num(3, 'teen tin तीन three');
num(4, 'char chaar चार four');
num(5, 'panch paanch पांच पाँच पान्च five');
num(6, 'chhah chhe chah cheh chhai छह छः छे छ six');
num(7, 'saat सात seven');
num(8, 'aath आठ eight');
num(9, 'nau नौ nine');
num(10, 'das दस ten');
num(11, 'gyarah ग्यारह eleven');
num(12, 'barah baarah बारह twelve');
num(15, 'pandrah पंद्रह पन्द्रह fifteen');
num(20, 'bees बीस twenty');
num(25, 'pachees pachis पच्चीस पचीस');
num(30, 'tees तीस thirty');
num(40, 'chalis chaalis चालीस forty');
num(50, 'pachas pachaas पचास fifty');
num(0.5, 'aadha adha aadhi adhi आधा आधी आधे half');
num(1.5, 'dedh deadh डेढ़ डेढ');
num(2.5, 'dhai dhaai adhai ढाई अढ़ाई');
num(0.25, 'quarter');
const HUNDRED = new Set('sau सौ hundred'.split(' '));
const THOUSAND = new Set('hazar hazaar हज़ार हजार thousand'.split(' '));
/** "sawa do" = 2¼, "saadhe teen" = 3½, "paune do" = 1¾; alone before a unit they mean 1¼ and ¾ */
const SHIFT: Record<string, { add: number; alone: number }> = {};
for (const [add, alone, words] of [
  [0.25, 1.25, 'sawa sava सवा'],
  [0.5, 0.5, 'saadhe sadhe saade साढ़े साढे'],
  [-0.25, 0.75, 'paune pauna पौने पौना'],
] as const)
  for (const w of words.split(' ')) SHIFT[w] = { add, alone };

const UNIT: Record<string, { dim: Dim; per: number }> = {};
const unit = (dim: Dim, per: number, words: string): void => {
  for (const w of words.split(' ')) UNIT[w] = { dim, per };
};
unit('G', 1000, 'kg kgs kilo kilos kilogram kilograms किलो किग्रा केजी किलोग्राम');
unit('G', 1, 'g gm gms gram grams ग्राम');
unit('G', 250, 'paav pao pav पाव');
unit('ML', 1000, 'l ltr litre liter litres liters लीटर लिटर');
unit('ML', 1, 'ml मिली एमएल');
unit('PC', 12, 'dozen dozens darjan darzan दर्जन');
unit('PC', 1, 'piece pieces pc pcs nag पीस नग');
unit('UNIT', 1, 'packet packets pack packs pkt paket पैकेट पैकिट पैक gaddi guchha गड्डी गुच्छा bundle bottle botal बोतल dibba dabba डिब्बा डब्बा box bori बोरी bag jodi जोड़ी plate प्लेट set सेट');
/** one letter is a unit only right after a number ("2 l doodh") */
const LETTER_UNITS = new Set(['g', 'l']);

const FILLER = new Set(
  ('mujhe mujhko hame humko chahiye chaahiye chahie please plz ji bhai bhaiya zara jara thoda achha accha achhe acche badhiya taaza taza wala wali wale vala vali ka ki ke ko se bhi hai hain the a an of some i want need give me also bhar ' +
    'मुझे मुझको हमें हमको चाहिए चाहिये कृपया प्लीज़ जी भाई भैया ज़रा जरा थोड़ा अच्छा अच्छे अच्छी बढ़िया ताज़ा ताजा वाला वाली वाले का की के को से भी है हैं भर').split(' '),
);
/** "bhej do", "de do": here "do" is not two */
const VERBS = /(^|\s)(bhej|bhejo|de|la|laa|kar|daal|dal|likh|भेज|दे|ला|कर|डाल|लिख)\s+(do|dena|dijiye|dijie|dijiyega|दो|देना|दीजिए|दीजिये|दीजिएगा)(?=\s|$)/g;
const SPLIT = /[\n,;।|]+|\s(?:aur|or|and|tatha|phir|और|तथा|एवं|फिर|साथ में)\s|\s[+&]\s/g;

function clean(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/½/g, ' 0.5 ')
    .replace(/¼/g, ' 0.25 ')
    .replace(/¾/g, ' 0.75 ')
    .replace(/(\d+)\s*\/\s*(\d+)/g, (_m, a: string, b: string) => (Number(b) ? String(Number(a) / Number(b)) : a))
    .replace(/(\d)\s*[-–]\s*\d+(?=\s*\D)/g, '$1') // "2-3 kilo" → the smaller one; the customer sees it before anything is added
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/(\d)([\u0900-\u097fa-z])/g, '$1 $2')
    .replace(/([\u0900-\u097fa-z])(\d)/g, '$1 $2')
    .replace(/[^\u0900-\u097fa-z0-9.\s,;|+&]/g, ' ')
    .replace(/(^|\D)\.|\.(?=\D|$)/g, '$1 ');
}

const isNum = (t: string): boolean => /^\d+(\.\d+)?$/.test(t) || t in NUM || t in SHIFT || HUNDRED.has(t) || THOUSAND.has(t);

/** Reads the number starting at i ("dhai sau", "sawa do", "do sau pachas"). */
function readNumber(w: readonly string[], i: number): { value: number; next: number } | null {
  let k = i;
  const shift = SHIFT[w[k] ?? ''];
  if (shift) k++;
  let total = 0;
  let cur: number | null = null;
  let started = false;
  for (; k < w.length; k++) {
    const t = w[k]!;
    const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : NUM[t];
    if (HUNDRED.has(t) || THOUSAND.has(t)) {
      let base = cur ?? 1;
      if (shift && !started) base = shift.alone;
      else if (shift && cur !== null && total === 0) base = cur + shift.add;
      total += base * (HUNDRED.has(t) ? 100 : 1000);
      cur = null;
      started = true;
      if (shift) {
        k++;
        break;
      }
    } else if (n !== undefined && cur === null) {
      cur = n;
      if (!started && total === 0) started = true;
    } else break;
  }
  if (!started && !shift) return null;
  if (shift && !started) return { value: shift.alone, next: k };
  const value = total + (cur ?? 0) + (shift && total === 0 ? shift.add : 0);
  return { value, next: k };
}

interface Piece {
  words: string[];
  qty: Quantity | null;
  raw: string[];
  /** the quantity was said after the name ("aloo pyaz ek kilo") */
  after?: boolean;
}

/** One stretch of speech without commas → pieces, each with its own quantity, whichever side of the name it was said on. */
function pieces(seg: string): Piece[] {
  const w = seg.replace(VERBS, ' ').split(/\s+/).filter(Boolean);
  const out: Piece[] = [];
  let cur: Piece = { words: [], qty: null, raw: [] };
  let nameFirst: boolean | null = null;
  const flush = (): void => {
    if (cur.words.length || cur.qty) out.push(cur);
    cur = { words: [], qty: null, raw: [] };
  };
  for (let i = 0; i < w.length; ) {
    const t = w[i]!;
    const u0 = UNIT[t];
    const bareUnit = u0 && !LETTER_UNITS.has(t) && !isNum(t);
    const n = isNum(t) ? readNumber(w, i) : bareUnit ? { value: 1, next: i } : null;
    if (n) {
      nameFirst ??= cur.words.length > 0;
      if (cur.qty || (cur.words.length && !nameFirst)) flush();
      let next = n.next;
      let q: Quantity = { value: n.value, dim: null };
      const u = UNIT[w[next] ?? ''];
      if (u) {
        q = { value: n.value * u.per, dim: u.dim };
        next++;
      }
      cur.qty = q;
      cur.after = cur.words.length > 0;
      cur.raw.push(...w.slice(i, next));
      i = next;
      continue;
    }
    if (cur.qty && nameFirst && cur.words.length) flush();
    if (!FILLER.has(t)) cur.words.push(t);
    cur.raw.push(t);
    i++;
  }
  flush();
  return out;
}

// ── goods ──────────────────────────────────────────────────────────────────────
interface Good {
  id: number;
  sold: number;
  /** each way the product is called: Hindi name, roman name, the name in brackets */
  names: Set<string>[];
  other: Set<string>;
}
export interface GoodsIndex {
  goods: Good[];
  synonyms: Map<string, string[]>;
}
const key = (word: string): string => {
  const s = skeleton(word);
  return s || (hasDevanagari(word) ? word : word.toLowerCase());
};
/** केला / केले, mirch / mirchi */
const stem = (k: string): string => (k.length >= 3 ? k.replace(/[eiou]$/, '') : k);
const words = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^\u0900-\u097fa-z0-9]+/)
    .filter((x) => x.length > 1 && !FILLER.has(x));
const keys = (s: string): Set<string> => new Set(words(s).map(key));

export function buildIndex(goods: readonly IndexGood[], synonyms: ReadonlyMap<string, string>): GoodsIndex {
  return {
    goods: goods.map((g) => {
      const m = g.name.match(/^([^(]*)(?:\(([^)]*)\))?(.*)$/);
      const names = [g.nameHi ?? '', m?.[1] ?? g.name, m?.[2] ?? ''].map(keys).filter((s) => s.size);
      return { id: g.id, sold: g.sold, names, other: keys(`${g.searchText} ${m?.[3] ?? ''}`) };
    }),
    synonyms: new Map([...synonyms].map(([k, v]) => [key(k), words(v).map(key)])),
  };
}

function oneOff(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
const hit = (k: string, set: ReadonlySet<string>): number => {
  if (set.has(k)) return 1;
  let best = 0;
  for (const x of set) {
    if (stem(x) === stem(k)) return 0.95;
    if (oneOff(x, k)) best = 0.7;
  }
  return best;
};

/** 0…1: how much of what he said is in the name, then how little of the name he left out. 0 when any word fits nowhere. */
function score(q: readonly string[][], g: Good): number {
  let cover = 0;
  for (const variants of q) {
    let best = 0;
    for (const v of variants) {
      for (const n of g.names) best = Math.max(best, hit(v, n));
      if (best < 0.5 && g.other.has(v)) best = 0.5;
    }
    if (!best) return 0;
    cover += best;
  }
  const all = q.flat();
  let whole = 0;
  let first = 0; // the Hindi name, what the customer reads on the card: "लौकी" is not "लौकी बीज पैकेट"
  for (const [i, n] of g.names.entries()) {
    let c = 0;
    for (const x of n) if (all.some((v) => v === x || stem(v) === stem(x) || oneOff(v, x))) c++;
    if (i === 0) first = c / n.size;
    whole = Math.max(whole, c / n.size);
  }
  if (first) whole = (whole + first) / 2;
  return (cover / q.length) * 0.75 + whole * 0.25;
}

function rank(w: readonly string[], ix: GoodsIndex): { id: number; s: number }[] {
  const q = w.map((x) => {
    const k = key(x);
    return [k, ...(ix.synonyms.get(k) ?? [])];
  });
  return ix.goods
    .map((g) => ({ id: g.id, s: score(q, g), sold: g.sold }))
    .filter((x) => x.s >= 0.35)
    .sort((a, b) => b.s - a.s || b.sold - a.sold || a.id - b.id);
}

/** Words of one piece → goods: the longest run of words that fits one product, then go on ("aloo pyaz tamatar" = three). */
function goodsIn(w: readonly string[], ix: GoodsIndex): { words: string[]; found: { id: number; s: number }[] }[] {
  const out: { words: string[]; found: { id: number; s: number }[] }[] = [];
  for (let i = 0; i < w.length; ) {
    let len = Math.min(5, w.length - i);
    let found: { id: number; s: number }[] = [];
    for (; len > 0; len--) {
      found = rank(w.slice(i, i + len), ix);
      if (found.length) break;
    }
    if (len > 0) {
      out.push({ words: w.slice(i, i + len), found });
      i += len;
    } else {
      const last = out[out.length - 1];
      if (last && !last.found.length) last.words.push(w[i]!);
      else out.push({ words: [w[i]!], found: [] });
      i++;
    }
  }
  return out;
}

export function parseList(text: string, ix: GoodsIndex): ParsedLine[] {
  const lines: ParsedLine[] = [];
  let waiting: ParsedLine | null = null; // the last thing named without a quantity
  for (const seg of ` ${clean(text.slice(0, MAX_CHARS))} `.split(SPLIT)) {
    waiting = null;
    for (const p of pieces(seg)) {
      if (!p.words.length) {
        if (waiting && p.qty) {
          waiting.qty = p.qty;
          waiting.asked = `${waiting.asked} ${p.raw.join(' ')}`;
          waiting = null;
        }
        continue;
      }
      const parts = goodsIn(p.words, ix);
      const fits = parts.filter((x) => x.found.length);
      const owner = (p.after ? fits[fits.length - 1] : fits[0]) ?? parts[0];
      for (const part of parts) {
        const [a, b] = part.found;
        const sure = a !== undefined && a.s >= 0.8 && (!b || a.s - b.s >= 0.08);
        const mine = part === owner;
        const line: ParsedLine = {
          asked: parts.length === 1 ? p.raw.join(' ') : part.words.join(' '),
          qty: mine ? p.qty : null,
          match: sure ? 'SURE' : a ? 'ASK' : 'NONE',
          ids: sure ? [a.id] : part.found.filter((x) => a!.s - x.s < 0.3).slice(0, MAX_OPTIONS).map((x) => x.id),
        };
        lines.push(line);
        if (!line.qty) waiting = line;
        if (lines.length === MAX_LINES) return lines;
      }
    }
  }
  return lines;
}

// ── packs ──────────────────────────────────────────────────────────────────────
export interface Pack {
  variantId: number | null;
  unit: string;
  unitValue: number;
}
export interface PackChoice {
  pack: Pack;
  count: number;
  /** what he gets is not what he said (no such pack) — shown on the screen */
  approx: boolean;
}
function packSize(p: Pack): { dim: Dim; size: number } {
  const u = p.unit.toLowerCase();
  const v = p.unitValue > 0 ? p.unitValue : 1;
  const known = UNIT[u];
  if (known && known.dim !== 'UNIT') return { dim: known.dim, size: known.per * v };
  return { dim: 'UNIT', size: 1 };
}

/** How many of which pack: an exact one if there is one, else the nearest — and it says so. */
export function choosePack(q: Quantity | null, packs: readonly Pack[]): PackChoice {
  const base = packs[0]!;
  if (!q || !(q.value > 0)) return { pack: base, count: 1, approx: false };
  const list = packs.map((pack) => ({ pack, ...packSize(pack) }));
  const dim: Dim = q.dim ?? (list[0]!.dim === 'PC' ? 'PC' : 'UNIT');
  if (dim === 'UNIT') return { pack: base, count: Math.max(1, Math.round(q.value)), approx: !Number.isInteger(q.value) };
  const same = list.filter((x) => x.dim === dim);
  if (!same.length) {
    // "2 piece" of something sold by the packet is a count; "2 kilo" of it cannot be worked out
    if (dim === 'PC') return { pack: base, count: Math.max(1, Math.round(q.value)), approx: true };
    return { pack: base, count: 1, approx: true };
  }
  const exact = same.map((x) => ({ x, n: q.value / x.size })).filter((c) => c.n >= 1 && Math.abs(c.n - Math.round(c.n)) < 1e-6).sort((a, b) => a.n - b.n)[0];
  if (exact) return { pack: exact.x.pack, count: Math.round(exact.n), approx: false };
  const near = same
    .map((x) => {
      const count = Math.max(1, Math.round(q.value / x.size));
      return { x, count, off: Math.abs(count * x.size - q.value) };
    })
    .sort((a, b) => a.off - b.off || a.count - b.count)[0]!;
  return { pack: near.x.pack, count: near.count, approx: true };
}

/** Far more than he asked for (a 40 kg sack for "2 kilo") — then he chooses, we do not. */
export function tooMuch(q: Quantity | null, c: PackChoice): boolean {
  if (!q || !c.approx || !q.dim || q.dim === 'UNIT') return false;
  const s = packSize(c.pack);
  return s.dim === q.dim && s.size * c.count > q.value * 2;
}
