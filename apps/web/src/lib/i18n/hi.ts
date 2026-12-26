/**
 * §9 + §19 — har user-facing string `ns/<namespace>.ts` me (Hindi aur English ek saath, ek file me).
 * Hardcode bilkul nahi. Hindi primary; numbers Latin digits me (₹245, 6 किमी).
 *
 * Server code `dict(lang)` se poora shabdkosh leta hai. Browser me chalne wala component sirf apne
 * namespace import kare (`pick(lang, { cart: nsCart })`, lib/i18n/pick.ts) — taaki home page ka JS poore
 * do-bhasha shabdkosh ko na dhoye.
 */
import type { Widen } from './widen';
import { lang as nsLang } from './ns/lang';
import { brand as nsBrand } from './ns/brand';
import { logs as nsLogs } from './ns/logs';
import { partner as nsPartner } from './ns/partner';
import { nav as nsNav } from './ns/nav';
import { vertical as nsVertical } from './ns/vertical';
import { area as nsArea } from './ns/area';
import { sorry as nsSorry } from './ns/sorry';
import { strip as nsStrip } from './ns/strip';
import { product as nsProduct } from './ns/product';
import { cart as nsCart } from './ns/cart';
import { checkout as nsCheckout } from './ns/checkout';
import { address as nsAddress } from './ns/address';
import { order as nsOrder } from './ns/order';
import { payment as nsPayment } from './ns/payment';
import { auth as nsAuth } from './ns/auth';
import { account as nsAccount } from './ns/account';
import { search as nsSearch } from './ns/search';
import { service as nsService } from './ns/service';
import { villagePage as nsVillagePage } from './ns/villagePage';
import { blog as nsBlog } from './ns/blog';
import { contact as nsContact } from './ns/contact';
import { notFound as nsNotFound } from './ns/notFound';
import { errorPage as nsErrorPage } from './ns/errorPage';
import { common as nsCommon } from './ns/common';
import { home as nsHome } from './ns/home';
import { footer as nsFooter } from './ns/footer';
import { header as nsHeader } from './ns/header';
import { menu as nsMenu } from './ns/menu';
import { rail as nsRail } from './ns/rail';
import { buy as nsBuy } from './ns/buy';
import { bag as nsBag } from './ns/bag';
import { hero as nsHero } from './ns/hero';
import { sections as nsSections } from './ns/sections';
import { loc as nsLoc } from './ns/loc';
import { addr2 as nsAddr2 } from './ns/addr2';
import { timer as nsTimer } from './ns/timer';
import { sellers as nsSellers } from './ns/sellers';
import { reviews as nsReviews } from './ns/reviews';
import { shops as nsShops } from './ns/shops';
import { pay as nsPay } from './ns/pay';
import { foot as nsFoot } from './ns/foot';
import { staff as nsStaff } from './ns/staff';

export const hi = {
  lang: nsLang.hi,
  brand: nsBrand.hi,
  logs: nsLogs.hi,
  partner: nsPartner.hi,
  nav: nsNav.hi,
  vertical: nsVertical.hi,
  area: nsArea.hi,
  sorry: nsSorry.hi,
  strip: nsStrip.hi,
  product: nsProduct.hi,
  cart: nsCart.hi,
  checkout: nsCheckout.hi,
  address: nsAddress.hi,
  order: nsOrder.hi,
  payment: nsPayment.hi,
  auth: nsAuth.hi,
  account: nsAccount.hi,
  search: nsSearch.hi,
  service: nsService.hi,
  villagePage: nsVillagePage.hi,
  blog: nsBlog.hi,
  contact: nsContact.hi,
  notFound: nsNotFound.hi,
  errorPage: nsErrorPage.hi,
  common: nsCommon.hi,
  home: nsHome.hi,
  footer: nsFooter.hi,
  header: nsHeader.hi,
  menu: nsMenu.hi,
  rail: nsRail.hi,
  buy: nsBuy.hi,
  bag: nsBag.hi,
  hero: nsHero.hi,
  sections: nsSections.hi,
  loc: nsLoc.hi,
  addr2: nsAddr2.hi,
  timer: nsTimer.hi,
  sellers: nsSellers.hi,
  reviews: nsReviews.hi,
  shops: nsShops.hi,
  pay: nsPay.hi,
  foot: nsFoot.hi,
  staff: nsStaff.hi,
};

export type Dict = Widen<typeof hi>;
