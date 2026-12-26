import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { Testimonial } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { notFound } from '../../common/errors';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';

export interface TestimonialInput {
  name?: string;
  village?: string | null;
  textHi?: string;
  textEn?: string | null;
  rating?: number | null;
  isActive?: boolean;
  sortOrder?: number;
}

/** Plain text only: no tags, no control characters, one line of spaces (MASTER §12 free-text). */
export function plain(v: string | null | undefined, max: number): string | null {
  if (v === null || v === undefined) return null;
  const s = Array.from(v)
    .map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch))
    .join('')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
  return s || null;
}

/** v2 P3d — customers' words above the footer. Global Admin / content.manage edits, on/off, order. */
@Injectable()
export class TestimonialsService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(CACHE) private readonly cache: ICacheProvider,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async publicList(): Promise<Testimonial[]> {
    if (!(await this.settings.bool('testimonials_enabled', true))) return [];
    return this.cache.wrap('content:testimonials', 5 * 60_000, async () =>
      ((await this.db('testimonials').where({ is_active: 1 }).orderBy('sort_order').orderBy('id', 'desc').limit(6)
        .select('id', 'name', 'village', 'text_hi', 'text_en', 'rating')) as Record<string, unknown>[]).map(toView),
    );
  }

  async adminList(): Promise<unknown[]> {
    return ((await this.db('testimonials').orderBy('is_active', 'desc').orderBy('sort_order').orderBy('id', 'desc').limit(200)
      .select('id', 'name', 'village', 'text_hi', 'text_en', 'rating', 'is_active', 'sort_order', 'updated_at')) as Record<string, unknown>[]).map((r) => ({
      ...toView(r),
      isActive: Number(r.is_active) === 1,
      sortOrder: Number(r.sort_order),
      updatedAt: r.updated_at,
    }));
  }

  async save(id: number | null, b: TestimonialInput, actor: { id: number; role: string }, ip?: string): Promise<{ id: number }> {
    const row: Record<string, unknown> = {};
    if (b.name !== undefined) row.name = plain(b.name, 80);
    if (b.village !== undefined) row.village = plain(b.village, 80);
    if (b.textHi !== undefined) row.text_hi = plain(b.textHi, 400);
    if (b.textEn !== undefined) row.text_en = plain(b.textEn, 400);
    if (b.rating !== undefined) row.rating = b.rating;
    if (b.isActive !== undefined) row.is_active = b.isActive ? 1 : 0;
    if (b.sortOrder !== undefined) row.sort_order = b.sortOrder;
    let rid = id;
    let before: Record<string, unknown> | undefined;
    if (id) {
      before = await this.db('testimonials').where({ id }).first();
      if (!before) throw notFound();
      if (Object.keys(row).length) await this.db('testimonials').where({ id }).update(row);
    } else {
      [rid] = await this.db('testimonials').insert({ ...row, created_by: actor.id });
    }
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: id ? 'testimonial.update' : 'testimonial.create', entityType: 'testimonial', entityId: rid as number, before: before ? pick(before, Object.keys(row)) : null, after: row, ip });
    this.cache.delPrefix('content:');
    return { id: rid as number };
  }
}

function toView(r: Record<string, unknown>): Testimonial {
  return {
    id: Number(r.id),
    name: String(r.name),
    village: (r.village as string | null) ?? null,
    textHi: String(r.text_hi),
    textEn: (r.text_en as string | null) ?? null,
    rating: r.rating === null || r.rating === undefined ? null : Number(r.rating),
  };
}

function pick(o: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, o[k]]));
}
