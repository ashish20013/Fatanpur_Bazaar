import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { VERTICAL_LABEL_EN, VERTICAL_LABEL_HI, VERTICAL_SLUG, type FeatureKey, type Vertical } from '@fb/shared-types';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { fromApp, hideCategories } from '../../common/client';
import { KNEX } from '../../database/knex.provider';
import { SettingsService } from '../settings/settings.service';

/**
 * The ONE place that decides which verticals exist (BUILD_PROMPT §1). A disabled vertical vanishes
 * from nav, home, categories, search, suggest, sitemap, JSON-LD and direct URLs — every query in the
 * catalog uses `sqlVerticals()` instead of re-implementing the check.
 */
@Injectable()
export class ComplianceService {
  constructor(
    private readonly settings: SettingsService,
    @Inject(KNEX) private readonly db: Knex,
    @Inject(CACHE) private readonly cache: ICacheProvider,
  ) {}

  enabledVerticals(): Promise<Vertical[]> {
    return this.settings.enabledVerticals();
  }

  /** For SQL IN (...): enabled verticals + 'OTHER' (general merchandise — needs no licence, always on). */
  async sqlVerticals(): Promise<string[]> {
    // every listing asks here first, so this is where the app's own switches are read (C241)
    if (fromApp()) hideCategories(await this.outOfApp());
    return [...(await this.enabledVerticals()), 'OTHER'];
  }

  /** C241 — kept out of the app: switched off there by hand, or together with a health category's app switch. With what is under them. */
  private async outOfApp(): Promise<ReadonlySet<number>> {
    return this.cache.wrap('catalog:out-of-app', 30_000, async () => {
      const rows = (await this.db('categories').where((w) => w.whereNotNull('app_switch').orWhereIn('parent_id', this.db('categories').whereNotNull('app_switch').select('id'))).select('id', 'parent_id', 'app_switch')) as { id: number; parent_id: number | null; app_switch: string | null }[];
      const off = new Set<number>();
      for (const r of rows) if (r.app_switch && (r.app_switch === 'OFF' || !(await this.settings.feature(r.app_switch as FeatureKey)))) off.add(Number(r.id));
      for (const r of rows) if (r.parent_id !== null && off.has(Number(r.parent_id))) off.add(Number(r.id));
      return off;
    });
  }

  async isEnabled(v: string): Promise<boolean> {
    return v === 'OTHER' || (await this.enabledVerticals()).includes(v as Vertical);
  }

  /**
   * Owner's Sept-2026 brief lists Medicals and Kheti among the top categories. Until the licence
   * arrives their vertical stays OFF — the home rail may still name them as "जल्द आ रहा है"
   * (no link, no products, nothing in search/sitemap/JSON-LD). Switchable in settings.
   */
  showUpcoming(): Promise<boolean> {
    return this.settings.bool('show_upcoming_categories', true);
  }

  async navItems(): Promise<{ vertical: Vertical; slug: string; labelHi: string; labelEn: string }[]> {
    return (await this.enabledVerticals()).map((v) => ({ vertical: v, slug: VERTICAL_SLUG[v], labelHi: VERTICAL_LABEL_HI[v], labelEn: VERTICAL_LABEL_EN[v] }));
  }
}
