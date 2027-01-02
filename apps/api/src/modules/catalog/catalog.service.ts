import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  VERTICAL_SLUG,
  type CategoryNode,
  type CategoryVertical,
  type HomeResponse,
  type HomeSection,
  type ProductCard,
  type ProductDetail,
  type RootCategory,
  type VariantView,
  type Vertical,
  type DoorKey,
  type JoinRole,
  DOORS,
  doorOpen, inMenu,
  isDoor,
  joinRoleOf,
} from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { fromApp, hiddenCategories } from '../../common/client';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import { notFound } from '../../common/errors';
import { ENV, type Env } from '../../config/config.module';
import { OffersService } from './offers.service';
import { ComplianceService } from './compliance.service';
import { HowVideosService } from './how-videos.service';
import { SettingsService } from '../settings/settings.service';
import {
  CARD_COLUMNS,
  supplierNameCol,
  IMG_SUBQUERIES,
  cardBase,
  isSeedPlaceholder,
  toCard,
  unitLabel,
  discountPercent,
  type CardRow,
  trimTitle, shopStandsSql } from './product-mapper';

export interface ListFilters {
  vertical?: Vertical;
  categorySlug?: string;
  itemType?: 'PRODUCT' | 'SERVICE';
  sort?: SortKey;
  ids?: number[];
  excludeId?: number;
  includeOutOfStock?: boolean;
  /** P3b-2 — filters (MASTER §6): price up to ₹n (the product's own price) and rating ≥ n. */
  maxPrice?: number;
  minRating?: number;
  /** P3d — only what this shop sells, priced and bought from this shop (A37 "Shopping by दुकान"). */
  shop?: { id: number; isDefault: boolean };
}

export type SortKey = 'popular' | 'price_asc' | 'price_desc' | 'new' | 'az' | 'az_en';
/**
 * Sort allowlist — dynamic ORDER BY never comes from user input directly (SECURITY_AUDIT §4):
 * the controller validates the key, the SQL is a constant. `az` = अ→ज्ञ on the Hindi name (owner's
 * "A to Z" listing), `az_en` = A→Z on the English name for the English toggle.
 */
export const SORTS: Record<SortKey, string> = {
  popular: 'p.is_featured DESC, p.sold_count DESC, p.id DESC',
  price_asc: 'p.price ASC, p.id DESC',
  price_desc: 'p.price DESC, p.id DESC',
  new: 'p.id DESC',
  az: 'COALESCE(p.name_hi, p.name) ASC, p.id ASC',
  az_en: 'p.name ASC, p.id ASC',
};

interface CategoryRow {
  id: number;
  parent_id: number | null;
  name: string;
  name_hi: string | null;
  slug: string;
  image_url: string | null;
  image_url_sm: string | null;
  icon: string | null;
  vertical: CategoryVertical;
  item_type: 'PRODUCT' | 'SERVICE';
  feature_key: string | null;
  join_role: string | null;
  worker_booking: number;
  doctor_booking: number;
}
const joinOf = (c: Pick<CategoryRow, 'join_role' | 'item_type' | 'worker_booking' | 'doctor_booking'>): JoinRole | null =>
  joinRoleOf({ joinRole: c.join_role, itemType: c.item_type, workerBooking: Number(c.worker_booking) === 1, doctorBooking: Number(c.doctor_booking) === 1 });

/** P3b — one cart/order line: a product, optionally a pack (variant) and a shop (offer). */
export interface OrderLineRef {
  productId: number;
  variantId?: number | null;
  offerId?: number | null;
}

/** P3b — the map key of a line: product + pack (0 = the product's own base pack). */
export const lineKey = (productId: number, variantId?: number | null): string => `${productId}:${variantId ?? 0}`;

export interface VariantRow {
  id: number;
  product_id: number;
  label_hi: string | null;
  label_en: string | null;
  unit: string;
  unit_value: string;
  price: string;
  stock_qty: number;
  is_active: number;
}

/** Snapshot label of a pack: the admin's Hindi label, else "5 kg". */
export function variantLabel(v: Pick<VariantRow, 'label_hi' | 'label_en' | 'unit' | 'unit_value'>): string {
  return v.label_hi || v.label_en || `${Number(v.unit_value)} ${v.unit}`;
}

/** Quote/cart view of a product (A11/A12) — includes the live vertical flag. */
export interface ProductForOrder {
  id: number;
  name: string;
  name_hi: string | null;
  slug: string;
  item_type: 'PRODUCT' | 'SERVICE';
  unit: string;
  unit_value: string;
  price: string;
  mrp: string;
  tax_rate: string;
  stock_qty: number;
  is_available: number;
  is_weighted: number;
  max_qty_per_order: number;
  prescription_required: number;
  visiting_charge: string;
  vertical: string;
  vertical_enabled: boolean;
  supplier_name: string | null;
  /** "<shop> से — हम सिर्फ़ पहुँचाने का काम करते हैं" (NULL when the supplier is hidden). */
  supplier_note: string | null;
  image_url: string | null;
  icon: string | null;
  family: string | null;
  /** P3a — the seller this line buys from (C79: offer_id null = default seller / product row). */
  offer_id?: number | null;
  seller_id?: number | null;
  seller_name?: string | null;
  seller_ref?: import('@fb/shared-types').SellerRef | null;
  /** The chosen shop no longer sells it (offer removed / seller paused) — treated as unavailable. */
  offer_missing?: boolean;
  /** P3b — the pack this line buys (null = the product row's own unit). */
  variant_id?: number | null;
  /** The pack's own name (C307); the base pack can have one too. */
  variant_label?: string | null;
  pack_label_hi?: string | null;
  pack_label_en?: string | null;
  variant_missing?: boolean;
  /** MASTER §6 — buying switched off ("पूछताछ करें"). */
  buy_enabled?: number;
  buy_off?: boolean;
  /** A53 / C61 — product then category rule columns (NULL = from the level above). */
  p_cod: number | null;
  p_eta: number | null;
  p_open: string | null;
  p_close: string | null;
  p_days: number | null;
  c_cod: number | null;
  c_eta: number | null;
  c_open: string | null;
  c_close: string | null;
  c_days: number | null;
  /** P5a — slot set of the category (or its parent); NULL = the default set. */
  slot_set?: number | null;
}

@Injectable()
export class CatalogService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(CACHE) private readonly cache: ICacheProvider,
    @Inject(ENV) private readonly env: Env,
    private readonly compliance: ComplianceService,
    private readonly offers: OffersService,
    private readonly settings: SettingsService,
    private readonly howVideos: HowVideosService,
  ) {}

  /** A9 — the one listing builder. */
  async listProducts(
    f: ListFilters,
    page: number,
    perPage: number,
  ): Promise<{ items: ProductCard[]; total: number }> {
    const verticals = await this.compliance.sqlVerticals();
    const base = cardBase(this.db, verticals);
    // P3a — in stock with ANY seller (another shop may still have what the default seller ran out of).
    if (!f.includeOutOfStock) base.whereRaw(this.offers.inStockSql('p'));
    if (f.vertical) base.where('c.vertical', f.vertical);
    if (f.itemType) base.where('p.item_type', f.itemType);
    if (f.ids) base.whereIn('p.id', f.ids.length ? f.ids : [0]);
    if (f.maxPrice) base.where('p.price', '<=', f.maxPrice);
    if (f.minRating) base.where('p.rating_avg', '>=', f.minRating).where('p.rating_count', '>', 0);
    if (f.excludeId) base.whereNot('p.id', f.excludeId);
    if (f.shop) {
      const shopId = f.shop.id;
      if (f.shop.isDefault) base.where((q) => q.where('p.item_type', 'SERVICE').orWhere('p.stock_qty', '>', 0));
      else
        base.whereExists(
          this.db('seller_offers as so').whereRaw('so.product_id = p.id').where({ 'so.seller_id': shopId, 'so.status': 'APPROVED', 'so.buy_enabled': 1 }).whereNull('so.variant_id').where('so.stock_qty', '>', 0).select(this.db.raw('1')),
        );
    }
    if (f.categorySlug) {
      const cat = await this.db('categories').where({ slug: f.categorySlug, is_active: 1 }).first('id');
      if (!cat) return { items: [], total: 0 };
      // category + its direct children
      base.where((q) => q.where('c.id', cat.id).orWhere('c.parent_id', cat.id));
    }
    const [{ total }] = (await base.clone().count({ total: 'p.id' })) as { total: number }[];
    const q = base
      .clone()
      .select(CARD_COLUMNS)
      .select(supplierNameCol(this.db))
      .select(this.db.raw(IMG_SUBQUERIES.join(', ')));
    q.orderByRaw(SORTS[f.sort ?? 'popular']);
    const rows = (await q.limit(perPage).offset((page - 1) * perPage)) as CardRow[];
    const own = f.shop ? rows.map((r) => ({ price: r.price, stock_qty: r.stock_qty, unit: r.unit, unit_value: r.unit_value })) : [];
    await this.offers.decorateCards(rows);
    if (f.shop) await this.offers.pinShop(rows, f.shop, own);
    return { items: rows.map(toCard), total: Number(total) };
  }

  async home(lang: 'hi' | 'en' = 'hi'): Promise<HomeResponse> {
    return this.cache.wrap(`catalog:home:${lang}:${fromApp() ? 'app' : 'web'}`, 60_000, async () => {
      const [banners, verticals, featured, popular, categories, blocks, howVideos] = await Promise.all([
        this.db('banners')
          .where({ is_active: 1, position: 'HOME_TOP' })
          .where((q) => q.whereNull('starts_at').orWhere('starts_at', '<=', this.db.fn.now()))
          .where((q) => q.whereNull('ends_at').orWhere('ends_at', '>=', this.db.fn.now()))
          .orderBy('sort_order')
          .limit(5)
          .select('id', 'title', 'image_url', 'image_url_sm', 'link_url'),
        this.compliance.navItems(),
        this.listProducts({ sort: 'popular' }, 1, 12).then((r) => r.items.filter((_, i) => i < 8)),
        this.popularThisWeek(8),
        this.categoryTree(),
        // Each category shows ONE ROW on the home — 6 items fill one row at the widest breakpoint
        // (xl:grid-cols-6). The first five sections are server-rendered; the rest lazy-load their
        // own row as the shopper scrolls. Six items per section keeps the page well inside the
        // 50 KB 3G budget (§13) even with five sections baked in.
        this.homeSections(lang, 6, 6),
        this.howVideos.list(),
      ]);
      return {
        banners: (
          banners as { id: number; title: string; image_url: string | null; image_url_sm: string | null; link_url: string | null }[]
        )
          .filter((b) => b.image_url)
          .map((b) => ({
            id: b.id,
            title: b.title,
            imageUrl: b.image_url as string,
            imageUrlSm: b.image_url_sm ?? (b.image_url as string).replace(/-1280\.webp$/, '-640.webp'),
            linkUrl: b.link_url,
            // The 320×50 advertising strip, at the two widths the pipeline writes. Declared so the
            // slot can reserve its height before the picture arrives — a banner that pushes the
            // shop down the page as it loads is the most annoying kind of layout shift there is.
            width: 1280,
            height: 200,
          })),
        verticals,
        featured,
        popular,
        categories,
        roots: blocks.roots,
        rail: blocks.rail,
        sections: blocks.sections,
        howVideos,
      };
    });
  }

  /**
   * Owner's home: every top-level category in his order, each with its first `perSection` items A→Z,
   * separated by a breaker line on the page. ONE windowed query (ROW_NUMBER per root — MySQL 8 and
   * MariaDB 10.2+ both have it); image subqueries run only for the rows that survive the window.
   */
  private async homeSections(lang: 'hi' | 'en', perSection: number, perSectionBelow = perSection): Promise<{ roots: RootCategory[]; rail: RootCategory[]; sections: HomeSection[] }> {
    const verticals = await this.compliance.sqlVerticals();
    const cats = (await this.db('categories').where('is_active', 1).orderBy('sort_order').orderBy('id')
      .select('id', 'parent_id', 'name', 'name_hi', 'slug', 'image_url', 'image_url_sm', 'icon', 'vertical', 'item_type', 'feature_key', 'join_role', 'worker_booking', 'doctor_booking')) as CategoryRow[];
    const nameOrder = lang === 'en' ? 'p.name' : 'COALESCE(p.name_hi, p.name)';
    const inner = cardBase(this.db, verticals)
      .whereRaw(this.offers.inStockSql('p'))
      .select(CARD_COLUMNS)
      .select(supplierNameCol(this.db))
      .select(this.db.raw('COALESCE(p.icon, c.icon, pc.icon) AS cat_icon, COALESCE(pc.slug, c.slug) AS root_slug, COALESCE(pc.id, c.id) AS root_id'))
      .select(this.db.raw(`ROW_NUMBER() OVER (PARTITION BY COALESCE(pc.id, c.id) ORDER BY ${nameOrder}, p.id) AS rn`))
      .select(this.db.raw('COUNT(*) OVER (PARTITION BY COALESCE(pc.id, c.id)) AS root_total'));
    const rows = (await this.db
      .select('x.*')
      .select(this.db.raw('(SELECT url_sm FROM product_images pi WHERE pi.product_id = x.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS img_sm'))
      .select(this.db.raw('(SELECT url FROM product_images pi WHERE pi.product_id = x.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS img'))
      .from(inner.as('x'))
      .where('x.rn', '<=', perSection)
      .orderBy('x.root_id')
      .orderBy('x.rn')) as CardRow[];
    await this.offers.decorateCards(rows);
    const byRoot = new Map<number, { items: ProductCard[]; total: number }>();
    for (const r of rows) {
      const k = Number(r.root_id);
      const g = byRoot.get(k) ?? { items: [], total: Number(r.root_total) };
      g.items.push(toCard(r));
      byRoot.set(k, g);
    }
    const showUpcoming = await this.compliance.showUpcoming();
    const flags = await this.settings.publicSettings();
    const roots: RootCategory[] = [];
    const rail: RootCategory[] = [];
    const sections: HomeSection[] = [];
    for (const c of cats.filter((x) => x.parent_id === null)) {
      const join = joinOf(c);
      if (hiddenCategories().has(Number(c.id))) continue;
      if (c.feature_key) {
        // v2 P12c — a feature's own page; the switch of the feature decides, never a vertical or a stock count
        if (isDoor(c.feature_key) && !inMenu(c.feature_key) && doorOpen(c.feature_key, flags, fromApp()))
          rail.push({ id: c.id, name: c.name, nameHi: c.name_hi, slug: c.slug, image: c.image_url_sm ?? c.image_url, icon: c.icon, vertical: c.vertical, itemType: c.item_type, productCount: 0, upcoming: false, feature: c.feature_key, href: DOORS[c.feature_key], ...(join ? { joinRole: join } : {}) });
        continue;
      }
      const enabled = verticals.includes(c.vertical);
      const g = byRoot.get(c.id);
      const root: RootCategory = {
        id: c.id, name: c.name, nameHi: c.name_hi, slug: c.slug, image: c.image_url_sm ?? c.image_url, icon: c.icon, vertical: c.vertical,
        itemType: c.item_type, productCount: enabled ? (g?.total ?? 0) : 0, upcoming: !enabled,
        ...(join ? { joinRole: join } : {}),
      };
      if (enabled && g && g.total > 0) {
        roots.push(root);
        rail.push(root);
        /*
         * Six items in every row.
         *
         * The grid is three columns on a phone and six on a wide screen, so six is the one count
         * that fills both — two complete rows of three, or one complete row of six. Four left two
         * empty columns on a desktop, which the owner rightly read as a shop that had run out.
         *
         * ⚠️ This costs page weight (see TEST_REPORT §10). What paid for it was taking the
         * discount ribbon and the struck-through MRP off every card, which the owner also asked
         * for — the two changes land within a kilobyte of each other.
         */
        const limit = sections.length === 0 ? perSection : perSectionBelow;
        sections.push({ category: root, items: g.items.slice(0, limit), total: g.total });
      } else if (!enabled && showUpcoming && !(fromApp() && c.vertical === 'PHARMACY')) {
        roots.push(root);
        rail.push(root);
      }
    }
    return { roots, rail, sections };
  }

  private async popularThisWeek(n: number): Promise<ProductCard[]> {
    const ids = (await this.db('order_items as oi')
      .join('orders as o', 'o.id', 'oi.order_id')
      .where('o.placed_at', '>', this.db.raw('NOW() - INTERVAL 7 DAY'))
      .whereNotNull('oi.product_id')
      .groupBy('oi.product_id')
      .orderByRaw('SUM(oi.quantity) DESC')
      .limit(n)
      .pluck('oi.product_id')) as number[];
    if (!ids.length) return (await this.listProducts({ sort: 'new' }, 1, n)).items;
    return (await this.listProducts({ ids }, 1, n)).items;
  }

  async categoryTree(): Promise<CategoryNode[]> {
    return this.cache.wrap(`catalog:cats:${fromApp() ? 'app' : 'web'}`, 60_000, async () => {
      const verticals = await this.compliance.sqlVerticals();
      const rows = (await this.db('categories as c')
        .where('c.is_active', 1)
        .whereNull('c.feature_key') // v2 P12c — no goods in there: not a choice for a product, a slot or a filter
        .modify((x) => {
          const out = [...hiddenCategories()];
          if (out.length) x.whereNotIn('c.id', out);
        })
        .whereIn('c.vertical', verticals)
        .orderBy('c.sort_order')
        .orderBy('c.id')
        .select(
          'c.id',
          'c.parent_id',
          'c.name',
          'c.name_hi',
          'c.slug',
          'c.vertical',
          'c.item_type',
          'c.image_url',
          'c.icon',
          'c.doctor_booking',
          'c.worker_booking',
          'c.join_role',
        )
        .select(
          this.db.raw(
            `(SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_available = 1 AND ${shopStandsSql()}) AS product_count`,
          ),
        )) as Record<string, unknown>[];
      const nodes = new Map<number, CategoryNode & { parentId: number | null }>();
      for (const r of rows) {
        const join = joinOf(r as unknown as CategoryRow);
        nodes.set(Number(r.id), {
          id: Number(r.id),
          parentId: r.parent_id === null ? null : Number(r.parent_id),
          name: String(r.name),
          nameHi: (r.name_hi as string) ?? null,
          slug: String(r.slug),
          vertical: r.vertical as CategoryVertical,
          itemType: r.item_type as 'PRODUCT' | 'SERVICE',
          image: (r.image_url as string) ?? null,
          icon: (r.icon as string) ?? null,
          productCount: Number(r.product_count),
          children: [],
          // v2 P9d-1 — only on doctor categories (keeps the tree small)
          ...(Number(r.doctor_booking) === 1 ? { doctorBooking: true } : {}),
          ...(join ? { joinRole: join } : {}),
        });
      }
      const roots: CategoryNode[] = [];
      for (const n of nodes.values()) {
        const parent = n.parentId !== null ? nodes.get(n.parentId) : undefined;
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { parentId: _unused, ...node } = n;

        // const parent = n.parentId !== null ? nodes.get(n.parentId) : undefined;
        // // eslint-disable-next-line @typescript-eslint/no-unused-vars
        // const { parentId, ...node } = n;

        if (parent) parent.children.push(node);
        else roots.push(node);
      }
      return roots;
    });
  }

  async category(slug: string): Promise<{
    id: number;
    name: string;
    nameHi: string | null;
    slug: string;
    vertical: CategoryVertical;
    image: string | null;
    icon: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
    introHtml: string | null;
    parent: { name: string; nameHi: string | null; slug: string } | null;
    children: { id: number; name: string; nameHi: string | null; slug: string; icon: string | null }[];
    doctorBooking: boolean;
    joinRole: JoinRole | null;
    feature: DoorKey | null;
  }> {
    const c = await this.db('categories as c')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .where('c.slug', slug)
      .where('c.is_active', 1)
      .first(
        'c.id', 'c.name', 'c.name_hi', 'c.slug', 'c.vertical', 'c.image_url', 'c.image_url_sm', 'c.icon', 'c.seo_title', 'c.seo_description', 'c.intro_html', 'c.doctor_booking', 'c.worker_booking', 'c.item_type', 'c.feature_key', 'c.join_role',
        'pc.name as parent_name', 'pc.name_hi as parent_name_hi', 'pc.slug as parent_slug', 'pc.is_active as parent_active',
      );
    if (!c || !(await this.compliance.isEnabled(c.vertical))) throw notFound();
    // When a parent exists but is deactivated, treat the child as a root category
    // (matches categoryTree() which promotes orphaned children to root level).
    const parentActive = c.parent_slug ? !!Number(c.parent_active) : false;
    const verticals = await this.compliance.sqlVerticals();
    if (hiddenCategories().has(Number(c.id))) throw notFound();
    const children = (await this.db('categories').where({ parent_id: c.id, is_active: 1 }).whereIn('vertical', verticals)
      .orderBy('sort_order').orderBy('id').select('id', 'name', 'name_hi as nameHi', 'slug', 'icon')) as { id: number; name: string; nameHi: string | null; slug: string; icon: string | null }[];
    return {
      id: c.id,
      name: c.name,
      nameHi: c.name_hi,
      slug: c.slug,
      vertical: c.vertical,
      image: c.image_url_sm ?? c.image_url ?? null,
      icon: c.icon ?? null,
      seoTitle: c.seo_title,
      seoDescription: c.seo_description,
      introHtml: c.intro_html,
      parent: c.parent_slug && parentActive ? { name: c.parent_name, nameHi: c.parent_name_hi ?? null, slug: c.parent_slug } : null,
      children,
      // v2 P9d-1 — the doctors' door shows here (only while `doctor` is on — the page checks that)
      doctorBooking: Number(c.doctor_booking) === 1,
      joinRole: joinOf(c),
      feature: isDoor(c.feature_key) ? c.feature_key : null,
    };
  }

  /**
   * Product detail — stays 200 when out of stock (inStock:false) so Google doesn't churn the index;
   * 404 only when the product is gone or its vertical is switched off.
   */
  /**
   * P3b — the card's "{n} विकल्प" sheet: every pack of one product with its best seller. Same answer as
   * the product page's `variants`; hidden products / OFF verticals → 404.
   */
  async packs(id: number): Promise<VariantView[]> {
    const verticals = await this.compliance.sqlVerticals();
    const p = await this.db('products as p')
      .join('categories as c', 'c.id', 'p.category_id')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .where('p.id', id)
      .whereRaw(shopStandsSql())
      .where('c.is_active', 1)
      .where((q) => q.whereNull('pc.id').orWhere('pc.is_active', 1))
      .whereIn('c.vertical', verticals)
      .first('p.id', 'p.price', 'p.stock_qty', 'p.is_available', 'p.item_type', 'p.unit', 'p.unit_value', 'p.pack_label_hi', 'p.pack_label_en', 'p.cod_enabled', 'p.pinned_seller_id', 'p.listed_by_seller_id');
    if (!p) throw notFound();
    return (await this.offers.packsForProduct(p)).packs;
  }

  async detail(slug: string): Promise<ProductDetail> {
    const p = await this.db('products as p')
      .join('categories as c', 'c.id', 'p.category_id')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .leftJoin('suppliers as s', 's.id', 'p.supplier_id')
      .leftJoin('villages as sv', 'sv.id', 's.village_id')
      .where('p.slug', slug)
      .first(
        'p.*',
        'c.id as cat_id',
        'c.name as cat_name',
        'c.name_hi as cat_name_hi',
        'c.slug as cat_slug',
        'c.vertical',
        'c.is_active as cat_active',
        'c.icon as cat_icon',
        'pc.icon as parent_icon',
        'pc.name as root_name',
        'pc.name_hi as root_name_hi',
        'pc.slug as root_slug',
        'pc.is_active as root_active',
        this.db.raw('COALESCE(s.name_hi, s.name) AS supplier_name'),
        's.show_on_product',
        's.mediator_note as supplier_note',
        'sv.name_hi as supplier_village_hi',
        'sv.name as supplier_village',
      );
    if (!p || !Number(p.cat_active) || !(await this.compliance.isEnabled(p.vertical))) throw notFound();
    if (p.root_slug && !Number(p.root_active)) throw notFound();
    // C311 — a shop's own item: not before it is accepted, and not while its shop is blocked or has taken it off
    if (p.listed_by_seller_id && (!p.listed_at || !(await this.db('products as p').where('p.id', p.id).whereRaw(shopStandsSql()).first('p.id')))) throw notFound();
    const allImages = (await this.db('product_images')
      .where({ product_id: p.id })
      .orderBy('sort_order')
      .orderBy('id')
      .select('url', 'url_sm', 'width', 'height', 'alt')) as {
      url: string;
      url_sm: string | null;
      width: number | null;
      height: number | null;
      alt: string | null;
    }[];
    // Seed placeholders are not photos — the web draws a label tile instead (see product-mapper).
    const images = allImages.filter((i) => !isSeedPlaceholder(i.url));
    const related = await this.listProducts({ categorySlug: p.cat_slug, excludeId: p.id }, 1, 6);
    // P3a (A34) — every seller, best first; the page shows the best one's price and stock.
    // P3a/P3b — every pack with its best seller; the page opens on the base pack.
    const { packs, offers, video } = await this.offers.packsForProduct(p);
    const basePack = packs[0];
    const best = basePack && basePack.offerId !== null ? basePack : undefined;
    const inStock = best ? true : Number(p.is_available) === 1 && (p.item_type === 'SERVICE' || Number(p.stock_qty) > 0);
    void this.db('products')
      .where({ id: p.id })
      .increment('view_count', 1)
      .catch(() => undefined);
    const nameHi = p.name_hi as string | null;
    // The supplier is where our own stock comes from: never beside another shop's price.
    const showSupplier = Number(p.show_on_product) === 1 && !(best?.seller && !best.seller.isDefault);
    return {
      id: p.id,
      name: p.name,
      nameHi,
      slug: p.slug,
      itemType: p.item_type,
      unit: unitLabel(p.unit, p.unit_value),
      unitValue: String(p.unit_value),
      price: best ? best.price : p.price,
      mrp: p.mrp,
      discountPercent: discountPercent(p.mrp, p.price),
      inStock,
      offerId: best ? best.offerId : null,
      seller: best ? best.seller : null,
      otherSellers: Math.max(0, offers.filter((o) => o.variantId === null).length - 1),
      offers,
      variants: packs,
      variantCount: Math.max(0, packs.length - 1),
      video,
      buyEnabled: Number(p.buy_enabled ?? 1) === 1,
      prescriptionRequired: Number(p.prescription_required) === 1,
      image: images[0]
        ? {
            url: images[0].url,
            urlSm: images[0].url_sm ?? images[0].url,
            width: images[0].width ?? 600,
            height: images[0].height ?? 600,
            alt: images[0].alt ?? nameHi ?? p.name,
          }
        : null,
      supplierName: showSupplier ? p.supplier_name : null,
      // Same gate as the name: a hidden supplier must not leak through its mediator note.
      supplierNote: showSupplier ? (p.supplier_note ?? null) : null,
      rating: { avg: String(p.rating_avg), count: Number(p.rating_count) },
      description: p.description,
      descriptionHi: null,
      stockQty: best ? best.stockQty : Math.max(0, Number(p.stock_qty)),
      maxQtyPerOrder: Number(p.max_qty_per_order),
      isWeighted: Number(p.is_weighted) === 1,
      brand: p.brand,
      images: images.map((i) => ({
        url: i.url,
        urlSm: i.url_sm ?? i.url,
        width: i.width ?? 600,
        height: i.height ?? 600,
        alt: i.alt ?? nameHi ?? p.name,
      })),
      category: {
        id: p.cat_id,
        name: p.cat_name,
        nameHi: p.cat_name_hi,
        slug: p.cat_slug,
        vertical: p.vertical,
      },
      root: p.root_slug ? { name: p.root_name, nameHi: p.root_name_hi ?? null, slug: p.root_slug } : null,
      icon: p.icon ?? p.cat_icon ?? p.parent_icon ?? null,
      family: p.root_slug ?? p.cat_slug,
      supplier:
        showSupplier && p.supplier_name
          ? { name: p.supplier_name, village: p.supplier_village_hi ?? p.supplier_village ?? null }
          : null,
      visitingCharge: p.visiting_charge ?? '0.00',
      // How the service actually runs (video-call flow, vet visit, vehicle hire) — the customer
      // must read this before booking, so it is part of the detail payload.
      serviceNote: (p.service_note as string | null) ?? null,
      serviceDurationMin: p.service_duration_min,
      isQuoteBased: Number(p.is_quote_based) === 1,
      related: related.items.slice(0, inStock ? 6 : 3),
      seo: {
        title: (p.meta_title as string | null) ?? trimTitle(`${nameHi ?? p.name}${nameHi ? ` (${String(p.name).replace(/\s*\([^)]*\)/g, '').trim()})` : ''}`),
        description:
          (p.meta_description as string | null) ??
          `${nameHi ?? p.name} ₹${p.price} — ${unitLabel(p.unit, p.unit_value)}. फतनपुर बाज़ार से घर बैठे मंगाएं, रानीगंज व आसपास 6 किमी तक डिलीवरी।`.slice(
            0,
            160,
          ),
        canonical: `${this.env.APP_URL}/product/${p.slug}`,
      },
    };
  }

  /** Cart / quote loader — ONE IN query for all lines (never a query per item). */
  /**
   * P3a — `choice` (productId → offerId, null = default seller) swaps in the chosen seller's price,
   * stock and COD. Without `choice` every line is the default seller's base pack, exactly as before.
   */
  async productsForOrder(ids: number[], trx?: Knex.Transaction, choice?: Map<number, number | null>): Promise<Map<number, ProductForOrder>> {
    const lines = await this.linesForOrder(ids.map((id) => ({ productId: id, offerId: choice?.get(id) ?? null })), trx);
    return new Map([...lines.values()].map((p) => [p.id, p]));
  }

  /**
   * P3b (A36, C85) — one entry per cart/order line, keyed `lineKey(product, pack)`. A line with a
   * `variantId` takes that pack's unit, price and stock (the default seller's); `offerId` then swaps
   * in another shop's offer for that same pack (P3a). A pack that is switched off, belongs to another
   * product, or a shop that stopped selling it → the line is unavailable (cart warns, quote 422).
   */
  async linesForOrder(lines: OrderLineRef[], trx?: Knex.Transaction): Promise<Map<string, ProductForOrder>> {
    const out = new Map<string, ProductForOrder>();
    if (!lines.length) return out;
    const base = await this.productRowsForOrder([...new Set(lines.map((l) => l.productId))], trx);
    const vIds = [...new Set(lines.map((l) => l.variantId).filter((v): v is number => Boolean(v)))];
    const variants = vIds.length
      ? new Map(((await (trx ?? this.db)('product_variants').whereIn('id', vIds).select('id', 'product_id', 'label_hi', 'label_en', 'unit', 'unit_value', 'price', 'stock_qty', 'is_active')) as VariantRow[]).map((v) => [Number(v.id), v]))
      : new Map<number, VariantRow>();
    const refs: { key: string; productId: number; variantId: number | null; offerId: number | null; price: string; stock_qty: number }[] = [];
    for (const l of lines) {
      const b = base.get(l.productId);
      if (!b) continue;
      const p: ProductForOrder = { ...b, variant_id: null, variant_label: b.pack_label_hi || b.pack_label_en || null };
      const key = lineKey(l.productId, l.variantId);
      if (l.variantId) {
        const v = variants.get(l.variantId);
        if (!v || Number(v.product_id) !== l.productId || Number(v.is_active) !== 1 || p.item_type !== 'PRODUCT') {
          p.variant_missing = true;
          p.is_available = 0;
        } else {
          p.variant_id = Number(v.id);
          p.variant_label = variantLabel(v);
          p.unit = v.unit;
          p.unit_value = String(v.unit_value);
          p.price = String(v.price);
          p.stock_qty = Number(v.stock_qty);
        }
      }
      // MASTER §6 — buying switched off: the product stays visible with "पूछताछ करें"; it cannot be bought.
      if (Number(p.buy_enabled) === 0) {
        p.buy_off = true;
        p.is_available = 0;
      }
      out.set(key, p);
      refs.push({ key, productId: l.productId, variantId: p.variant_id ?? null, offerId: l.offerId ?? null, price: p.price, stock_qty: Number(p.stock_qty) });
    }
    const resolved = await this.offers.resolveLines(refs, trx);
    for (const [key, p] of out) {
      if (p.variant_missing) continue;
      const o = resolved.get(key);
      if (!o) {
        p.offer_missing = true;
        p.is_available = 0;
        continue;
      }
      p.offer_id = o.offerId;
      p.seller_id = o.sellerId;
      p.seller_name = o.sellerName;
      p.seller_ref = o.sellerRef;
      p.price = o.price;
      if (p.item_type === 'PRODUCT') p.stock_qty = o.stock;
      // The seller's own "no COD" is one more level PaymentRules must respect: fold it into the product level.
      if (!o.cod) p.p_cod = 0;
    }
    return out;
  }

  private async productRowsForOrder(ids: number[], trx?: Knex.Transaction): Promise<Map<number, ProductForOrder>> {
    if (!ids.length) return new Map();
    const verticals = await this.compliance.sqlVerticals();
    const rows = (await (trx ?? this.db)('products as p')
      .join('categories as c', 'c.id', 'p.category_id')
      .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
      .leftJoin('suppliers as s', 's.id', 'p.supplier_id')
      .whereIn('p.id', ids)
      .select(
        'p.id',
        'p.name',
        'p.name_hi',
        'p.slug',
        'p.item_type',
        'p.unit',
        'p.unit_value',
        'p.pack_label_hi',
        'p.pack_label_en',
        'p.price',
        'p.mrp',
        'p.tax_rate',
        'p.stock_qty',
        'p.buy_enabled',
        'p.is_available',
        'p.is_weighted',
        'p.max_qty_per_order',
        'p.prescription_required',
        'p.visiting_charge',
        'c.vertical',
        'c.is_active as cat_active',
        'p.cod_enabled as p_cod',
        'p.eta_minutes as p_eta',
        'p.open_time as p_open',
        'p.close_time as p_close',
        'p.days_mask as p_days',
        'c.cod_enabled as c_cod',
        'c.eta_minutes as c_eta',
        'c.open_time as c_open',
        'c.close_time as c_close',
        'c.days_mask as c_days',
        // P5a — the category's slot set, else its parent's (A54)
        this.db.raw('COALESCE(c.slot_set_id, pc.slot_set_id) AS slot_set'),
        this.db.raw('COALESCE(s.name_hi, s.name) AS supplier_name'),
      )
      .select(this.db.raw('CASE WHEN s.show_on_product = 1 THEN s.mediator_note END AS supplier_note'))
      .select(this.db.raw('COALESCE(p.icon, c.icon, pc.icon) AS icon, COALESCE(pc.slug, c.slug) AS family, (pc.id IS NULL OR pc.is_active = 1) AS parent_ok'))
      .select(
        this.db.raw(
          '(SELECT url_sm FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image_url',
        ),
      )) as (ProductForOrder & { cat_active: number })[];
    return new Map(
      rows.map((r) => [
        r.id,
        {
          ...r,
          visiting_charge: r.visiting_charge ?? '0.00',
          // seed placeholders are not photos (the web draws a label tile)
          image_url: isSeedPlaceholder(r.image_url) ? null : r.image_url,
          vertical_enabled: verticals.includes(r.vertical) && Number(r.cat_active) === 1 && Number((r as { parent_ok?: number }).parent_ok ?? 1) === 1,
        },
      ]),
    );
  }

  async services(
    categorySlug: string | undefined,
    page: number,
    perPage: number,
  ): Promise<{ items: ProductCard[]; total: number }> {
    return this.listProducts({ itemType: 'SERVICE', categorySlug }, page, perPage);
  }

  /** Sitemap feed — only enabled verticals (kill-switch applies to the sitemap too). */
  async sitemapEntries(): Promise<{
    products: { slug: string; updatedAt: string; itemType: string }[];
    categories: { slug: string; updatedAt: string }[];
    verticals: string[];
  }> {
    const verticals = await this.compliance.sqlVerticals();
    const [products, categories] = await Promise.all([
      this.db('products as p')
        .join('categories as c', 'c.id', 'p.category_id')
        .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
        .whereIn('c.vertical', verticals)
        .where('c.is_active', 1)
        .where((q) => q.whereNull('pc.id').orWhere('pc.is_active', 1))
        .where('p.is_available', 1)
        .whereRaw(shopStandsSql())
        .select('p.slug', 'p.updated_at as updatedAt', 'p.item_type as itemType')
        .limit(5000),
      this.db('categories as c')
        .leftJoin('categories as pc', 'pc.id', 'c.parent_id')
        .whereIn('c.vertical', verticals)
        .where('c.is_active', 1)
        .whereNull('c.feature_key') // the feature's own page has its own line
        .where((q) => q.whereNull('pc.id').orWhere('pc.is_active', 1))
        .select('c.slug', 'c.updated_at as updatedAt'),
    ]);
    return {
      products,
      categories,
      verticals: (await this.compliance.enabledVerticals()).map((v) => VERTICAL_SLUG[v]),
    };
  }

  invalidate(): void {
    this.cache.delPrefix('catalog:');
  }
}
