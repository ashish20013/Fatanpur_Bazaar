import Link from 'next/link';
import type { ProductCard as Card } from '@fb/shared-types';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { buy as nsBuy } from '@/lib/i18n/ns/buy';
import { home as nsHome } from '@/lib/i18n/ns/home';
import { product as nsProduct } from '@/lib/i18n/ns/product';
import { BookLink, BuyButton } from './cart-buttons';
import { ProductVisual } from './ProductVisual';
import { ShopClosedNote } from './ShopClosedNote';
import { Skeleton, buttonClass } from './ui';

type CartMap = Map<number, { itemId: number; quantity: number }>;

/**
 * Product card: picture (or label tile), name, unit, price with MRP, and one big "खरीदें".
 * ⚠️ Fixed aspect-ratio box + width/height on images → zero layout shift.
 */
/** Same height as the card's buy button (TIGHT in cart-buttons). */
const TIGHT_LINK = 'fb-btn-tight';

export function ProductTile({ p, lang, priority = false, inCart }: { p: Card; lang: Lang; priority?: boolean; inCart?: { itemId: number; quantity: number } }): React.ReactNode {
  const t = pickNs(lang, { buy: nsBuy, home: nsHome, product: nsProduct });
  const isService = p.itemType === 'SERVICE';
  // no prefetch on cards: scrolling the home page fetched 130 pages (~270 KB) a 3G customer never opens (C165)
  const href = isService ? `/service/${p.slug}` : `/product/${p.slug}`;
  const title = lang === 'hi' ? (p.nameHi ?? p.name) : p.name;
  const sub = lang === 'hi' ? p.name.replace(/\s*\(.*\)\s*$/, '') : (p.nameHi ?? '');
  const quote = isService && Number(p.price) === 0;
  return (
    <article className="fb-pcard group relative">
      {/*
       * Just the picture. The discount ribbon that used to sit in this corner is gone on the
       * owner's instruction — the shop shows one honest price rather than a saving.
       */}
      <Link prefetch={false} href={href} className="fb-pcard-pic" tabIndex={-1} aria-hidden="true">
        <div>
          <ProductVisual name={p.name} nameHi={p.nameHi} image={p.image?.urlSm ?? p.image?.url ?? null} icon={p.icon} family={p.family} lang={lang} priority={priority} />
        </div>
      </Link>
      <div className="fb-pcard-body">
        {/*
         * From sm up the name and price share one row, price hard right. On a phone (C252) the name has the whole width and the
         * price sits hard right beside the unit: fewer names need a second line, so the card stays short.
         *
         * They used to be three stacked rows — name, unit, price — and the owner counted the
         * pixels correctly: the text below the picture was taking more of the card than the goods
         * were. The name wraps to two lines inside its own column while the price stays pinned to
         * the top right, so a long Hindi name never pushes the number out of line, and the number
         * is always in the same place for a customer scanning a shelf of them.
         *
         * `items-baseline` rather than `items-start`: the price and the first line of the name sit
         * on the same baseline, which is what makes the row read as one line instead of two things
         * that happen to be side by side.
         */}
        <div className="fb-pcard-info">
          <div className="fb-pcard-row">
            <Link prefetch={false} href={href} className="fb-pcard-name">
              {title}
            </Link>
            {quote ? (
              <span className="fb-pcard-quote">{t.buy.rateOnCall}</span>
            ) : (
              <span className="fb-price fb-pcard-price">{rupees(p.price)}{p.variantCount ? '+' : ''}</span>
            )}
          </div>
          {/* Unit and supplier share the next line for the same reason — two facts, one row. */}
          <p className="fb-pcard-meta">
            <span>{isService ? sub || t.home.services : p.unit}</span>
            {/* P3a — another shop is the best seller: say whose price this is (A34). */}
            {p.variantCount ? (
              <Link prefetch={false} href={href} className="fb-pcard-more">{t.product.morePacks(p.variantCount)}</Link>
            ) : p.seller ? <span className="fb-pcard-shop">{t.product.from(lang === 'hi' ? (p.seller.nameHi ?? p.seller.name) : p.seller.name)}</span> : p.supplierName ? <span className="fb-pcard-shop">{p.supplierName}</span> : null}
          </p>
        </div>
        {p.prescriptionRequired ? <span className="fb-rx mt-1 w-fit">{t.product.rxRequired}</span> : null}
        {/* A53 — shop shut now: still addable (the order goes in the next open slot), but said plainly. */}
        {p.hours ? <ShopClosedNote hours={p.hours} lang={lang} /> : null}
        {/*
         * The word "खरीदें", on every screen — the owner's instruction, and he is right about his
         * customers: a bare "+" is a convention you learn from other apps, and plenty of people
         * here are placing their first online order ever. The button is shorter on a phone so the
         * card still stays inside two rows on a 390 px screen, but it is the same button, and it
         * is rendered ONCE per card (a compact copy for phones and a hidden wide copy cost twice
         * the markup and twice the hydration data for a control nobody could see).
         */}
        <div className="fb-pcard-cta">
          {isService ? (
            <BookLink lang={lang} href={href} />
          ) : p.buyEnabled === false ? (
            // MASTER §6 — buying is off for this product: ask instead (a link, no script on the card)
            <Link href={`/puchtach?p=${encodeURIComponent(p.slug)}`} className={`${buttonClass('secondary', 'sm', true)} ${TIGHT_LINK}`}>
              {t.product.ask}
            </Link>
          ) : (
            <BuyButton
              lang={lang}
              tight
              disabled={!p.inStock}
              inCart={inCart}
              product={{ id: p.id, name: p.name, nameHi: p.nameHi, unit: p.unit, price: p.price, mrp: p.mrp, image: p.image?.urlSm ?? null, icon: p.icon, family: p.family, offerId: p.offerId, variantId: p.variantId, packsOf: p.variantCount ? p.slug : undefined }}
            />
          )}
        </div>
      </div>
    </article>
  );
}

/**
 * Listing grid (category / search pages): 3 across on the smallest phone, 4 on a small tablet,
 * 5 on a desktop, 6 on a wide monitor. The owner's rule, in his own numbers: a phone shows about
 * two-and-a-half rows in the first screen (three columns of compact cards), a desktop shows about
 * four rows of five — which is exactly what a 24-item page lays out at these column counts, so the
 * screen is always full of goods and never a narrow shop with empty space beside it. The desktop
 * five-column step is the fixed one; the phone never drops below three.
 */
export function ProductGrid({ items, lang, cartMap, children }: { items: Card[]; lang: Lang; cartMap?: CartMap; /** the rest of the list, see MoreProducts */ children?: React.ReactNode }): React.ReactNode {
  return (
    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-5 lg:gap-2.5 2xl:grid-cols-6">
      {items.map((p, i) => (
        <ProductTile key={p.id} p={p} lang={lang} priority={i < 2} inCart={cartMap?.get(p.id)} />
      ))}
      {children}
    </div>
  );
}

/**
 * Home rows.
 *
 * These used to swipe sideways on a phone, with the next card peeking in to say "there is more".
 * The peek costs a third of a column, so two and a bit products filled the screen and the owner
 * was right that too little showed at once. A three-up grid puts the same products in the same
 * space, in the direction people already scroll, and the section's own "see all" carries the
 * "there is more" that the peek used to.
 */
/**
 * A single shelf row — one category's items in one line (used for "related products" on a product
 * page, where one row is all that is wanted). The home uses ProductGridHome instead.
 */
export function ProductRow({ items, lang, cartMap, eager = false }: { items: Card[]; lang: Lang; cartMap?: CartMap; eager?: boolean }): React.ReactNode {
  const row = items.slice(0, 6);
  return (
    <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6 lg:gap-2.5">
      {row.map((p, i) => (
        <li key={p.id} className="fb-row-item">
          <ProductTile p={p} lang={lang} priority={eager && i < 3} inCart={cartMap?.get(p.id)} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Home shelf row — ONE ROW per category. Each category block shows exactly one line of products:
 * 3 on the smallest phone, 4 from sm, 5 from lg, 6 from xl. The second row on the page belongs
 * to the NEXT category, not more items from this one — so a customer landing on the home sees
 * three different categories at once on a phone and four-to-five on a desktop without scrolling.
 * "सब देखें" opens the full category page for anyone who wants more.
 */
export const HOME_MAX = 6;
/* One row per breakpoint — items beyond the column count at that width are hidden. */
const HOME_VIS: string[] = [
  '',                /* 0–2: always visible (3 cols on mobile = 1 row) */
  '',
  '',
  'hidden sm:block', /* 3: appears from sm (grid-cols-4 → 1 row of 4) */
  'hidden lg:block', /* 4: appears from lg (grid-cols-5 → 1 row of 5) */
  'hidden xl:block', /* 5: appears from xl (grid-cols-6 → 1 row of 6) */
];

export function ProductGridHome({ items, lang, cartMap, eager = false }: { items: Card[]; lang: Lang; cartMap?: CartMap; eager?: boolean }): React.ReactNode {
  const row = items.slice(0, HOME_MAX);
  return (
    <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-5 lg:gap-2.5 xl:grid-cols-6">
      {row.map((p, i) => (
        <li key={p.id} className={`fb-row-item ${HOME_VIS[i] ?? 'hidden'}`}>
          <ProductTile p={p} lang={lang} priority={eager && i < 3} inCart={cartMap?.get(p.id)} />
        </li>
      ))}
    </ul>
  );
}

export function ProductGridSkeleton({ n = 3 }: { n?: number }): React.ReactNode {
  return (
    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-5 lg:gap-2.5 xl:grid-cols-6">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="overflow-hidden rounded-[14px] border border-line bg-card">
          <Skeleton className="fb-pcard-box rounded-none" />
          <div className="space-y-1.5 p-1.5">
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-7 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
