import { z } from 'zod';
import { AREA_UNITS, BOARD_PARTS, BOARD_TOPICS, type BoardKind } from '@fb/shared-types';

const txt = (min: number, max: number) => z.string().trim().min(min).max(max);
const opt = (max: number) => z.string().trim().max(max).nullable().optional();
const day = z.string().regex(/^20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/).refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d);
const maybeDay = day.nullable().optional();
const link = z.string().trim().max(400);
const village = { villageId: z.number().int().positive().nullable().optional(), villageText: opt(120) };

const Khad = z.object({ part: z.enum(BOARD_PARTS.KHAD), title: txt(2, 150), body: opt(1000), ...village }).strict();
const Scheme = z
  .object({ part: z.enum(BOARD_PARTS.SCHEME), topic: z.enum(BOARD_TOPICS.SCHEME), title: txt(3, 150), org: opt(150), body: txt(10, 2000), eligibility: opt(600), papers: opt(600), lastDate: maybeDay, linkUrl: link.min(1) })
  .strict();
const Job = z
  .object({
    part: z.enum(BOARD_PARTS.JOB), topic: z.enum(BOARD_TOPICS.JOB), title: txt(3, 150), org: txt(2, 150), body: txt(10, 2000), eligibility: opt(600), papers: opt(600), villageText: opt(120),
    lastDate: day, examDate: maybeDay, admitDate: maybeDay, admitUrl: link.nullable().optional(), resultDate: maybeDay, resultUrl: link.nullable().optional(), linkUrl: link.nullable().optional(),
  })
  .strict();
const Lawyer = z
  .object({ title: txt(3, 100), enrolNo: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9/.\- ]{3,39}$/), council: txt(3, 100), court: txt(3, 150), district: txt(2, 80), tehsil: txt(2, 80), qualification: txt(2, 150), practice: txt(2, 300) })
  .strict();
const Land = z
  .object({ part: z.enum(BOARD_PARTS.LAND), title: txt(3, 150), body: opt(1000), ...village, area: z.number().positive().max(9_999_999), unit: z.enum(AREA_UNITS), price: z.number().positive().max(9_999_999_999).nullable().optional() })
  .strict();

/** What each category asks for. `create` for land also needs the reading the phone has just taken. */
export const CREATE = { KHAD: Khad, SCHEME: Scheme, JOB: Job, LAWYER: Lawyer, LAND: Land.extend({ deviceFixId: z.number().int().positive() }) } as const satisfies Record<BoardKind, z.ZodType<BoardInput>>;
export const EDIT = { KHAD: Khad, SCHEME: Scheme, JOB: Job, LAWYER: Lawyer, LAND: Land } as const satisfies Record<BoardKind, z.ZodType<BoardInput>>;
/** All fields of all categories; which of them came is decided by the schema of the category. */
export interface BoardInput {
  title: string;
  part?: string;
  topic?: string;
  body?: string | null;
  villageId?: number | null;
  villageText?: string | null;
  org?: string | null;
  eligibility?: string | null;
  papers?: string | null;
  linkUrl?: string | null;
  lastDate?: string | null;
  examDate?: string | null;
  admitDate?: string | null;
  admitUrl?: string | null;
  resultDate?: string | null;
  resultUrl?: string | null;
  area?: number;
  unit?: string;
  price?: number | null;
  deviceFixId?: number;
  enrolNo?: string;
  council?: string;
  court?: string;
  district?: string;
  tehsil?: string;
  qualification?: string;
  practice?: string;
}

export const PosterInput = z
  .object({ kind: z.enum(['CSC', 'OTHER']), name: txt(3, 120), centreNo: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,20}$/).nullable().optional(), villageText: txt(2, 120), about: opt(500) })
  .strict()
  .refine((d) => d.kind !== 'CSC' || Boolean(d.centreNo), { path: ['centreNo'] });
