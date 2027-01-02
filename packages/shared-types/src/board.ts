import type { FeatureKey } from './features';

/**
 * C273 (owner 30 Dec) — the village notice board: fertiliser news, government schemes, jobs, land for sale and the list of
 * lawyers. One kind of thing for the server (a post with a photo, a place and a last day), five categories for people.
 */
export const BOARD_KINDS = ['KHAD', 'SCHEME', 'JOB', 'LAWYER', 'LAND'] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];

export const BOARD_PATH = { KHAD: 'khad', SCHEME: 'yojana', JOB: 'naukri', LAWYER: 'vakil', LAND: 'zameen' } as const satisfies Record<BoardKind, string>;
export const BOARD_FEATURE = { KHAD: 'farm_news', SCHEME: 'schemes', JOB: 'jobs', LAWYER: 'lawyers', LAND: 'land' } as const satisfies Record<BoardKind, FeatureKey>;
export const boardKindOf = (path: string | null | undefined): BoardKind | null => BOARD_KINDS.find((k) => BOARD_PATH[k] === path) ?? null;

/** The tabs of a category. A lawyer has none. */
export const BOARD_PARTS = {
  KHAD: ['UREA', 'DAP', 'NPK', 'SEED', 'CENTRE', 'OTHER'],
  SCHEME: ['CENTRAL', 'STATE'],
  JOB: ['GOVT', 'PRIVATE'],
  LAWYER: [],
  LAND: ['KHET', 'PLOT', 'GHAR'],
} as const satisfies Record<BoardKind, readonly string[]>;
export type BoardPart = (typeof BOARD_PARTS)[BoardKind][number];

/** The chips under the tabs: whom a scheme is for, what schooling a job asks. */
export const BOARD_TOPICS = {
  KHAD: [],
  SCHEME: ['KISAN', 'MAHILA', 'STUDENT', 'PENSION', 'HOME', 'HEALTH', 'WORK', 'OTHER'],
  JOB: ['P8', 'P10', 'P12', 'ITI', 'GRAD', 'ANY'],
  LAWYER: [],
  LAND: [],
} as const satisfies Record<BoardKind, readonly string[]>;
export type BoardTopic = (typeof BOARD_TOPICS)[BoardKind][number];

/** Where a job stands today, worked out from its dates. */
export const JOB_STAGES = ['OPEN', 'EXAM', 'RESULT'] as const;
export type JobStage = (typeof JOB_STAGES)[number];

export const AREA_UNITS = ['BIGHA', 'BISWA', 'ACRE', 'HECTARE', 'SQFT'] as const;
export type AreaUnit = (typeof AREA_UNITS)[number];

/** Only an admin, a registered CSC centre or another approved person posts these. */
export const needsPoster = (k: BoardKind): boolean => k === 'SCHEME' || k === 'JOB';
/** "ग़लत है": anybody may say so. A lawyer is checked by the admin before he is shown, and has rivals. */
export const canBeReported = (k: BoardKind): boolean => k !== 'LAWYER';

export type BoardStatus = 'LIVE' | 'PENDING' | 'REJECTED';
export type PosterKind = 'CSC' | 'OTHER';
export type PosterStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'STOPPED';

export interface BoardPost {
  id: number;
  kind: BoardKind;
  slug: string;
  part: BoardPart | null;
  topic: BoardTopic | null;
  title: string;
  body: string | null;
  villageId: number | null;
  villageText: string | null;
  villageHi: string | null;
  photo: { url: string; sm: string } | null;
  createdAt: string;
  updatedAt: string;
  /** The day it goes by itself; null = no such day. */
  expiresAt: string | null;
  mine: boolean;
  /** First name, or the name of the CSC centre. */
  by: string | null;
  // schemes and jobs
  org: string | null;
  eligibility: string | null;
  papers: string | null;
  linkUrl: string | null;
  lastDate: string | null;
  examDate: string | null;
  admitDate: string | null;
  admitUrl: string | null;
  resultDate: string | null;
  resultUrl: string | null;
  stage: JobStage | null;
  land: { lat: number; lng: number; accuracyM: number; area: number; unit: AreaUnit; price: number | null } | null;
  lawyer: { enrolNo: string; council: string; court: string; district: string; tehsil: string; qualification: string; practice: string } | null;
  /** Is the fertiliser still there? What the people who went say. */
  votes: { yes: number; no: number; lastAt: string | null; mine: boolean | null } | null;
  /** The writer and the admin only. */
  own?: { status: BoardStatus; reason: string | null; reports: number };
}

export interface BoardPoster {
  id: number;
  kind: PosterKind;
  name: string;
  centreNo: string | null;
  villageText: string;
  about: string | null;
  status: PosterStatus;
  reason: string | null;
  createdAt: string;
}
/** What this person may write, and how his registration stands. */
export interface BoardRights {
  open: BoardKind[];
  canPost: BoardKind[];
  poster: BoardPoster | null;
}
export interface BoardPosterRow extends BoardPoster {
  userId: number;
  phone: string;
  posts: number;
}

export const boardHref = (p: Pick<BoardPost, 'kind' | 'id' | 'slug'>): string => `/${BOARD_PATH[p.kind]}/${p.slug}-${p.id}`;
/** `sarkari-naukri-2026-41` → 41 */
export function boardIdOf(slug: string): number | null {
  const m = /(?:^|-)(\d{1,12})$/.exec(slug);
  return m ? Number(m[1]) : null;
}

/** Days are "YYYY-MM-DD" in Indian time. */
export function jobStage(d: { lastDate: string | null; resultDate: string | null }, today: string): JobStage {
  if (d.resultDate && d.resultDate <= today) return 'RESULT';
  return d.lastDate && d.lastDate < today ? 'EXAM' : 'OPEN';
}

export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The first day on which the post is no longer there; null = it stays until somebody removes it. */
export function boardGoesOn(
  p: { kind: BoardKind; part: string | null; lastDate: string | null; examDate: string | null; resultDate: string | null },
  createdOn: string,
  days: { khad: number; result: number; land: number },
): string | null {
  if (p.kind === 'KHAD') return addDays(createdOn, days.khad);
  if (p.kind === 'LAND') return days.land > 0 ? addDays(createdOn, days.land) : null;
  if (p.kind === 'SCHEME') return p.lastDate ? addDays(p.lastDate, 1) : null;
  if (p.kind !== 'JOB') return null;
  if (p.resultDate) return addDays(p.resultDate, days.result);
  const last = [p.lastDate, p.examDate].filter((x): x is string => Boolean(x)).sort().pop();
  if (!last) return null;
  // a government result can take most of a year; nobody waits longer than that for a post nobody updates
  return addDays(last, p.part === 'GOVT' ? 365 : days.result);
}

/** "₹18.5 लाख": nobody reads seven digits of a land price. */
export function landPrice(n: number, lang: 'hi' | 'en'): string {
  const short = (v: number, w: string): string => `₹${Number(v.toFixed(2))} ${w}`;
  if (n >= 10_000_000) return short(n / 10_000_000, lang === 'hi' ? 'करोड़' : 'crore');
  if (n >= 100_000) return short(n / 100_000, lang === 'hi' ? 'लाख' : 'lakh');
  return `₹${String(Math.round(n)).replace(/(\d)(?=(\d\d)+\d$)/g, '$1,')}`; // no Intl: old phones lack Indian grouping
}

/** `list` = endings the owner trusts ("gov.in,nic.in,…"); https only, no login part, no port. */
export function officialLink(raw: string, list: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  const host = u.hostname.toLowerCase();
  return list.split(',').map((x) => x.trim().toLowerCase().replace(/^\.+/, '')).filter(Boolean).some((end) => host === end || host.endsWith(`.${end}`));
}
