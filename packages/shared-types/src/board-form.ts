import { AREA_UNITS, BOARD_PARTS, BOARD_TOPICS, type BoardKind, type BoardPost } from './board';
import type { BoardWords } from './board-words';

/** One question of the form. The website and the app draw the same list, the server checks it again. */
export interface BoardField {
  key: string;
  label: string;
  kind: 'text' | 'long' | 'day' | 'link' | 'number' | 'choice' | 'village';
  max?: number;
  needed?: boolean;
  hint?: string;
  options?: { value: string; label: string }[];
}
/** Everything as typed; '' = left empty. */
export type BoardDraft = Record<string, string>;

/** `changing`: a vacancy gets its admit card and its result later, in the same post; a new one is not asked for them. */
export function boardFields(kind: BoardKind, w: BoardWords, d: BoardDraft, changing = false): BoardField[] {
  const part: BoardField = { key: 'part', label: w.what, kind: 'choice', needed: true, options: BOARD_PARTS[kind].map((value) => ({ value, label: w.part[value] })) };
  const text = (key: string, label: string, max: number, needed = true): BoardField => ({ key, label, kind: 'text', max, needed });
  const body = (needed: boolean, max: number): BoardField => ({ key: 'body', label: w.details, kind: 'long', max, needed, hint: w.detailsHint[kind] });
  const day = (key: string, label: string, needed = false): BoardField => ({ key, label, kind: 'day', needed });
  const link = (key: string, label: string, needed = false): BoardField => ({ key, label, kind: 'link', max: 400, needed, hint: key === 'linkUrl' ? w.linkHint : undefined });
  const village: BoardField = { key: 'villageId', label: w.village, kind: 'village', needed: true };
  if (kind === 'KHAD') return [part, text('title', w.godam, 150), village, body(false, 1000)];
  if (kind === 'LAND')
    return [
      part, text('title', w.titleOf.LAND, 150), village, { key: 'area', label: w.area, kind: 'number', needed: true },
      { key: 'unit', label: AREA_UNITS.slice(0, 3).map((u) => w.unit[u]).join(' / '), kind: 'choice', needed: true, options: AREA_UNITS.map((value) => ({ value, label: w.unit[value] })) },
      { key: 'price', label: w.price, kind: 'number', hint: w.priceHint }, body(false, 1000),
    ];
  if (kind === 'LAWYER')
    return [text('title', w.fullName, 100), text('enrolNo', w.enrolNo, 40), text('council', w.council, 100), text('court', w.court, 150), text('district', w.district, 80), text('tehsil', w.tehsil, 80), text('qualification', w.qualification, 150), text('practice', w.practice, 300)];
  const topic: BoardField = { key: 'topic', label: w.topicOf[kind], kind: 'choice', needed: true, options: BOARD_TOPICS[kind].map((value) => ({ value, label: w.topic[value] })) };
  const more: BoardField[] = [
    { key: 'eligibility', label: w.eligibility[kind], kind: 'long', max: 600 },
    { key: 'papers', label: w.papersNeeded, kind: 'long', max: 600 },
  ];
  if (kind === 'SCHEME') return [part, topic, text('title', w.titleOf.SCHEME, 150), text('org', w.org, 150, false), body(true, 2000), ...more, day('lastDate', w.lastDate), link('linkUrl', w.link, true)];
  return [
    part, topic, text('title', w.titleOf.JOB, 150), text('org', w.org, 150), text('villageText', w.place, 120, false), body(true, 2000), ...more,
    day('lastDate', w.lastDate, true), link('linkUrl', w.link, d.part !== 'PRIVATE'),
    day('examDate', w.examDate),
    ...(changing ? [day('admitDate', w.admitDate), link('admitUrl', w.admitLink), day('resultDate', w.resultDate), link('resultUrl', w.resultLink)] : []),
  ];
}

const FLAT = ['part', 'topic', 'title', 'body', 'villageText', 'org', 'eligibility', 'papers', 'linkUrl', 'lastDate', 'examDate', 'admitDate', 'admitUrl', 'resultDate', 'resultUrl'] as const;

export function boardDraft(kind: BoardKind, p?: BoardPost): BoardDraft {
  const d: BoardDraft = { part: BOARD_PARTS[kind][0] ?? '', topic: '', unit: 'BIGHA', villageId: '' };
  if (!p) return d;
  for (const k of FLAT) d[k] = p[k] ?? '';
  d.villageId = p.villageId ? String(p.villageId) : '';
  if (p.villageId) d.villageText = '';
  if (p.land) Object.assign(d, { area: String(p.land.area), unit: p.land.unit, price: p.land.price === null ? '' : String(p.land.price) });
  if (p.lawyer) Object.assign(d, p.lawyer);
  return d;
}

/** The first question without an answer, or null. */
export function boardMissing(fields: BoardField[], d: BoardDraft): BoardField | null {
  return fields.find((f) => f.needed && (f.kind === 'village' ? !d.villageId && !(d.villageText ?? '').trim() : f.kind === 'number' ? !(Number(d[f.key]) > 0) : !(d[f.key] ?? '').trim())) ?? null;
}

/** What is sent: only the questions of this category, empty answers as null. */
export function boardBody(fields: BoardField[], d: BoardDraft): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  for (const f of fields) {
    const v = (d[f.key] ?? '').trim();
    if (f.kind === 'village') {
      out.villageId = d.villageId ? Number(d.villageId) : null;
      out.villageText = d.villageId ? null : (d.villageText ?? '').trim() || null;
    } else out[f.key] = v === '' ? null : f.kind === 'number' ? Number(v) : v;
  }
  return out;
}
