import type { MetadataRoute } from 'next';
import { BOARD_FEATURE, BOARD_PATH, boardHref, isFeatureOn, JOIN_ROLES, joinOpen, type BoardPost } from '@fb/shared-types';
import { safeApi } from '@/lib/api';
import { getSettings } from '@/lib/data';
import { SITE_URL } from '@/lib/env';

/**
 * §11 — sitemap.ts: products, categories, areas, shops, blog, legal, home.
 *
 * Rendered per request (the API answers are cached for an hour by safeApi), NOT prerendered at build:
 * the image is built where the API is not reachable, so a build-time sitemap had only the 3 fixed
 * URLs and kept serving them after deploy (the "staging sitemap has 3 URLs" bug).
 */
export const dynamic = 'force-dynamic';

interface CatalogSitemap {
  products: { slug: string; updatedAt: string; itemType?: string }[];
  categories: { slug: string; updatedAt: string }[];
  verticals: string[];
}
interface ContentSitemap {
  blog: { slug: string; updatedAt: string }[];
  pages: string[];
}
interface AreaEntry {
  slug: string;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const raw = (await getSettings()).raw;
  const schoolsOn = isFeatureOn(raw, 'schools');
  const doctorsOn = isFeatureOn(raw, 'doctor');
  const [catalog, content, areas, shops, rates, schools, doctors, work, depts] = await Promise.all([
    safeApi<CatalogSitemap>('/catalog/sitemap', { products: [], categories: [], verticals: [] }, 3600),
    safeApi<ContentSitemap>('/content/sitemap', { blog: [], pages: [] }, 3600),
    safeApi<{ villages: AreaEntry[] }>('/catalog/areas', { villages: [] }, 3600),
    safeApi<{ slug: string; itemCount: number }[]>('/catalog/shops', [], 3600),
    // v2 P9a — only boards whose feature is on come back
    safeApi<{ slug: string }[]>('/rates', [], 300),
    // v2 P9b-2 — approved school/coaching listings (404 → [] while the feature is off)
    schoolsOn ? safeApi<{ slug: string }[] | null>('/listings?perPage=48', null, 300) : Promise.resolve(null),
    // v2 P9d-2 — listed doctors (404 → [] while the feature is off)
    doctorsOn ? safeApi<{ id: number }[]>('/doctors', [], 300) : Promise.resolve([] as { id: number }[]),
    isFeatureOn(raw, 'work_booking') ? safeApi<{ slug: string; people: number }[]>('/work/types', [], 300) : Promise.resolve([] as { slug: string; people: number }[]),
    doctorsOn ? safeApi<{ slug: string; doctors: number }[]>('/doctors/depts', [], 300) : Promise.resolve([] as { slug: string; doctors: number }[]),
  ]);
  // C273 — posts with a page of their own; a closed vacancy is no longer offered
  const board = (await Promise.all((['SCHEME', 'JOB', 'LAND'] as const).filter((k) => isFeatureOn(raw, BOARD_FEATURE[k])).map((k) => safeApi<BoardPost[]>(`/board/${BOARD_PATH[k]}?perPage=48${k === 'JOB' ? '&stage=OPEN' : ''}`, [], 300)))).flat();
  const blogOn = isFeatureOn(raw, 'blog');
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: 'daily', priority: 1 },
    // ⚠️ /khoj yahan nahi — wo page khud noindex hai (§11), sitemap me noindex URL nahi jaate.
    { url: `${SITE_URL}/faq`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
  ];
  // A feature the owner switched off is not advertised to search engines (v2 P2.2).
  if (blogOn) entries.push({ url: `${SITE_URL}/blog`, lastModified: now, changeFrequency: 'weekly', priority: 0.5 });
  // Categories live at /{slug} (the old /category/{slug} and /{vertical} URLs 308-redirect there).
  for (const c of catalog.categories) entries.push({ url: `${SITE_URL}/${c.slug}`, lastModified: new Date(c.updatedAt), changeFrequency: 'daily', priority: 0.8 });
  // v2 P12c — registration by category; the wedding / puja order page (the list page is noindex, the others have their own lines)
  if (JOIN_ROLES.some((r) => joinOpen(r, raw))) entries.push({ url: `${SITE_URL}/judein`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 });
  for (const p of board) entries.push({ url: `${SITE_URL}${boardHref(p)}`, lastModified: new Date(p.updatedAt), changeFrequency: 'weekly', priority: 0.5 });
  for (const p of catalog.products) entries.push({ url: `${SITE_URL}/${p.itemType === 'SERVICE' ? 'service' : 'product'}/${p.slug}`, lastModified: new Date(p.updatedAt), changeFrequency: 'daily', priority: 0.6 });
  // P3d — shop pages (only shops that are open and have stock come back from the API)
  if (shops.length) entries.push({ url: `${SITE_URL}/dukan`, lastModified: now, changeFrequency: 'weekly', priority: 0.5 });
  for (const sh of shops.filter((x) => x.itemCount > 0)) entries.push({ url: `${SITE_URL}/dukan/${sh.slug}`, lastModified: now, changeFrequency: 'daily', priority: 0.6 });
  if (schools) {
    entries.push({ url: `${SITE_URL}/school`, lastModified: now, changeFrequency: 'weekly', priority: 0.5 });
    for (const l of schools) entries.push({ url: `${SITE_URL}/school/${l.slug}`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 });
  }
  if (isFeatureOn(raw, 'bulk_order')) entries.push({ url: `${SITE_URL}/bada-order`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 });
  if (doctorsOn) {
    entries.push({ url: `${SITE_URL}/doctors`, lastModified: now, changeFrequency: 'daily', priority: 0.6 });
    for (const d of depts.filter((x) => x.doctors)) entries.push({ url: `${SITE_URL}/doctors/vibhag/${d.slug}`, lastModified: now, changeFrequency: 'weekly', priority: 0.6 });
    for (const d of doctors) entries.push({ url: `${SITE_URL}/doctors/${d.id}`, lastModified: now, changeFrequency: 'weekly', priority: 0.5 });
  }
  // v2 P14e — services: the kinds that have people
  if (isFeatureOn(raw, 'medstore')) entries.push({ url: `${SITE_URL}/medical`, lastModified: now, changeFrequency: 'daily', priority: 0.7 });
  if (isFeatureOn(raw, 'hospital')) entries.push({ url: `${SITE_URL}/hospital`, lastModified: now, changeFrequency: 'daily', priority: 0.7 });
  if (isFeatureOn(raw, 'labs')) entries.push({ url: `${SITE_URL}/jaanch`, lastModified: now, changeFrequency: 'daily', priority: 0.7 });
  if (work.length) entries.push({ url: `${SITE_URL}/sevayen`, lastModified: now, changeFrequency: 'daily', priority: 0.7 });
  for (const w of work.filter((x) => x.people)) entries.push({ url: `${SITE_URL}/sevayen/${w.slug}`, lastModified: now, changeFrequency: 'daily', priority: 0.6 });
  for (const r of rates) if (r.slug !== 'mandi' || !rates.some((x) => x.slug === 'kheti')) entries.push({ url: `${SITE_URL}/bhav/${r.slug}`, lastModified: now, changeFrequency: 'daily', priority: 0.6 });
  for (const a of areas.villages ?? []) entries.push({ url: `${SITE_URL}/area/${a.slug}`, lastModified: now, changeFrequency: 'weekly', priority: 0.6 });
  for (const b of content.blog) entries.push({ url: `${SITE_URL}/blog/${b.slug}`, lastModified: new Date(b.updatedAt), changeFrequency: 'monthly', priority: 0.4 });
  for (const slug of content.pages) entries.push({ url: `${SITE_URL}/${slug}`, lastModified: now, changeFrequency: 'yearly', priority: 0.3 });
  return entries;
}
