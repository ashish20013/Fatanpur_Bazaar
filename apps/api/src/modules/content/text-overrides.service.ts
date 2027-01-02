import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { notFound } from '../../common/errors';
import { AuditService } from '../audit/audit.service';
import { I18N_DEFAULTS } from './i18n-keys';

export type TextLang = 'hi' | 'en';

interface OverrideRow {
  i18n_key: string;
  lang: TextLang;
  text: string;
  updated_at: Date;
}

export interface PublicOverrides {
  /** Changes whenever any override changes — clients can cache by it. */
  v: string;
  items: { key: string; lang: TextLang; text: string }[];
}

export interface TextRow {
  key: string;
  hi: string;
  en: string;
  overrideHi: string | null;
  overrideEn: string | null;
}

const CACHE_KEY = 'content:i18n:overrides';

/**
 * A32 / C32 — the global admin changes the Hindi or English text of an allow-listed UI line.
 * Allowlist = I18N_DEFAULTS (generated from the website's shabdkosh). Plain text only: no markup, ever.
 */
@Injectable()
export class TextOverridesService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(CACHE) private readonly cache: ICacheProvider,
    private readonly audit: AuditService,
  ) {}

  /** Public: every override (usually a handful). Cached 60 s; a save clears it at once. */
  publicList(): Promise<PublicOverrides> {
    return this.cache.wrap(CACHE_KEY, 60_000, async () => {
      const rows = (await this.db('i18n_overrides').select('i18n_key', 'lang', 'text', 'updated_at').orderBy('i18n_key')) as OverrideRow[];
      const latest = rows.reduce((m, r) => Math.max(m, new Date(r.updated_at).getTime()), 0);
      // Only keys still in the allowlist: a line removed from the site must not come back through an old row.
      const items = rows.filter((r) => r.i18n_key in I18N_DEFAULTS).map((r) => ({ key: r.i18n_key, lang: r.lang, text: r.text }));
      return { v: `${rows.length}-${latest}`, items };
    });
  }

  /** Owner screen: search over key, default text and override; 50 a page. */
  async adminList(q: string, page: number, perPage: number): Promise<{ items: TextRow[]; total: number }> {
    const rows = (await this.db('i18n_overrides').select('i18n_key', 'lang', 'text')) as OverrideRow[];
    const ov = new Map(rows.map((r) => [`${r.i18n_key}|${r.lang}`, r.text]));
    const needle = q.trim().toLowerCase();
    const all: TextRow[] = Object.entries(I18N_DEFAULTS).map(([key, d]) => ({
      key,
      hi: d.hi,
      en: d.en,
      overrideHi: ov.get(`${key}|hi`) ?? null,
      overrideEn: ov.get(`${key}|en`) ?? null,
    }));
    const hits = needle
      ? all.filter((r) => [r.key, r.hi, r.en, r.overrideHi ?? '', r.overrideEn ?? ''].some((s) => s.toLowerCase().includes(needle)))
      : all;
    // Changed lines first, so the owner sees what is different from the default.
    hits.sort((a, b) => Number(Boolean(b.overrideHi || b.overrideEn)) - Number(Boolean(a.overrideHi || a.overrideEn)) || a.key.localeCompare(b.key));
    return { items: hits.slice((page - 1) * perPage, page * perPage), total: hits.length };
  }

  async set(key: string, lang: TextLang, text: string, actor: { id: number; role: string }, ip: string | null): Promise<void> {
    if (!(key in I18N_DEFAULTS)) throw notFound();
    // audit_logs.entity_id is 40 chars, so the full key also goes in before/after.
    const before = (await this.db('i18n_overrides').where({ i18n_key: key, lang }).first('text')) as { text: string } | undefined;
    await this.db.transaction(async (trx) => {
      await trx.raw('INSERT INTO i18n_overrides (i18n_key, lang, text, updated_by) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE text = VALUES(text), updated_by = VALUES(updated_by)', [key, lang, text, actor.id]);
      await this.audit.log(
        { actorId: actor.id, actorRole: actor.role, action: 'text_override.set', entityType: 'i18n', entityId: `${lang}:${key}`, before: { key, lang, text: before?.text ?? I18N_DEFAULTS[key][lang] }, after: { key, lang, text }, ip },
        trx,
      );
    });
    this.cache.del(CACHE_KEY);
  }

  /** "Default par lautayein" — delete the row. */
  async reset(key: string, lang: TextLang, actor: { id: number; role: string }, ip: string | null): Promise<void> {
    if (!(key in I18N_DEFAULTS)) throw notFound();
    const before = (await this.db('i18n_overrides').where({ i18n_key: key, lang }).first('text')) as { text: string } | undefined;
    if (!before) return;
    await this.db.transaction(async (trx) => {
      await trx('i18n_overrides').where({ i18n_key: key, lang }).delete();
      await this.audit.log(
        { actorId: actor.id, actorRole: actor.role, action: 'text_override.reset', entityType: 'i18n', entityId: `${lang}:${key}`, before: { key, lang, text: before.text }, after: { key, lang, text: I18N_DEFAULTS[key][lang] }, ip },
        trx,
      );
    });
    this.cache.del(CACHE_KEY);
  }
}
