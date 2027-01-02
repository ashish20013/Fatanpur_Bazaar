import type { RoadRoute } from './map-mode';
import type { DoorKey, JoinRole } from './doors';
import type {
  AssignmentStatus,
  CategoryVertical,
  CheckMethod,
  LocationMethod,
  ItemType,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  PrescriptionStatus,
  Role,
  Vertical,
} from './enums';
import type { ErrorCode } from './errors';
import type { Permission } from './permissions';

/** Money travels as a 2-decimal string ("25.00") — never a JS float (BUILD_PROMPT §6). */
export type MoneyString = string;

// ───────────────────────── Envelope ─────────────────────────
export interface PageMeta {
  page: number;
  perPage: number;
  total: number;
  hasMore: boolean;
}
export interface ApiSuccess<T> {
  ok: true;
  data: T;
  meta?: PageMeta;
}
export interface ApiErrorBody {
  code: ErrorCode;
  /** Hindi — safe to show customers directly. */
  message: string;
  /** English twin — staff panels (English-only) show this one. */
  messageEn?: string;
  field?: string;
  ref?: string;
  data?: Record<string, unknown>;
}
export interface ApiFailure {
  ok: false;
  error: ApiErrorBody;
}
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

// ───────────────────────── Auth ─────────────────────────
export interface OtpSendRequest {
  phone: string;
  purpose?: 'LOGIN' | 'STAFF_LOGIN';
}
export interface OtpSendResponse {
  sent: true;
  expiresIn: number;
  resendAfter: number;
}
/** ⚠️ No `role` field — public registration is CUSTOMER only (matrix §0). */
export interface OtpVerifyRequest {
  phone: string;
  otp: string;
  name?: string;
  referralCode?: string;
  deviceId?: string;
  platform?: 'WEB' | 'ANDROID' | 'IOS';
}
export interface AuthUser {
  id: number;
  name: string | null;
  /** '' when the account was opened with an email address and has no number yet */
  phone: string;
  /** the one this answer was given for */
  role: Role;
  /** C292 — every kind of work this person has, highest first */
  roles: Role[];
}
export interface AuthResponse {
  user: AuthUser;
  accessToken: string;
  expiresIn: number;
  /** Mobile only — web receives it as an httpOnly cookie instead. */
  refreshToken?: string;
  redirect: string;
  isNewUser: boolean;
}
/** The two things that can open an account (C305). */
export type ContactKind = 'PHONE' | 'EMAIL';
/** The number was proved. `switched`: it already had an account, which now has this email too, and the login moved there. */
export type LinkPhoneResult = { switched: false; phone: string } | ({ switched: true } & AuthResponse);
/** Staff with the second lock (C268): the OTP was right, but no session is given until the app's code is. */
export interface MfaChallenge {
  mfa: 'CODE' | 'SETUP';
  ticket: string;
  expiresIn: number;
}
/**
 * C315 — the mailbox is his, and his own account is known, but the number has to say so too: the email was only typed there and
 * never proved (LINK), or the account opens a panel and has no second lock (STAFF). A code has gone to that number.
 */
export interface MailConfirm {
  confirm: 'LINK' | 'STAFF';
  ticket: string;
  expiresIn: number;
  /** "••••••1234" */
  phone: string;
}
export interface MfaSetup {
  secret: string;
  uri: string;
  qrSvg: string;
}
export interface MfaStatus {
  available: boolean;
  enabled: boolean;
  backupLeft: number;
  compulsory: boolean;
}
export interface MeResponse extends AuthUser {
  permissions: Permission[];
  referralCode: string | null;
  phoneVerified: boolean;
  /** the address that opens this account */
  email: string | null;
  /**
   * The owner's own account. True for exactly one person.
   *
   * The panel uses it to decide what to show — a second admin should not be offered an "Appoint an
   * admin" button whose save the API is going to refuse. ⚠️ Showing a button is not access: every
   * one of those actions is checked again on the server, where the decision actually lives.
   */
  isGlobalAdmin: boolean;
}

// ───────────────────────── Catalog ─────────────────────────
export interface ProductCard {
  id: number;
  name: string;
  nameHi: string | null;
  slug: string;
  itemType: ItemType;
  unit: string;
  unitValue: string;
  price: MoneyString;
  mrp: MoneyString;
  discountPercent: number;
  inStock: boolean;
  prescriptionRequired: boolean;
  image: ProductImage | null;
  supplierName: string | null;
  /**
   * Hindi one-liner from the supplier ("शर्मा मेडिकल स्टोर से — हम सिर्फ़ पहुँचाने का काम करते हैं").
   * For a licensed good the shop is only the delivery partner, and the customer must see that.
   * Hidden together with `supplierName` when the supplier is not shown on the product.
   */
  supplierNote: string | null;
  rating: { avg: string; count: number };
  /** Icon key of the product's category (falls back to the root category's). */
  icon: string | null;
  /** Slug of the ROOT category — decides the tile colour family on the web. */
  family: string | null;
  /**
   * A53 — shop hours (IST) for this item, product's own pair else its category's; null = always open.
   * Sent as hours, not as "open now": cards are cached, so the client works out open/closed itself.
   */
  hours?: { start: string; end: string; daysMask: number | null } | null;
  /**
   * P3a (A34) — who the one-tap add buys from. null offerId = the default seller (product row).
   * `seller` is set only when the best offer is NOT the default seller (the card then says "{dukaan} से").
   */
  offerId?: number | null;
  seller?: import('./offers').SellerRef | null;
  /** How many OTHER sellers also sell this (approved, in stock or not). 0 = only one seller. */
  otherSellers?: number;
  /** P3b — how many OTHER pack sizes (A36). */
  variantCount?: number;
  /** C184 — the pack this card shows and sells: the cheapest in stock; null = the product's base pack. */
  variantId?: number | null;
  /** MASTER §6 — false: buying is switched off; the card shows "पूछताछ करें" instead of add. */
  buyEnabled?: boolean;
}
export interface ProductImage {
  url: string;
  urlSm: string;
  width: number;
  height: number;
  alt: string;
}
export interface ProductDetail extends ProductCard {
  description: string | null;
  descriptionHi: string | null;
  stockQty: number;
  maxQtyPerOrder: number;
  isWeighted: boolean;
  brand: string | null;
  images: ProductImage[];
  category: { id: number; name: string; nameHi: string | null; slug: string; vertical: CategoryVertical };
  /** Root (top-level) category, when the product sits in a sub-category. */
  root: { name: string; nameHi: string | null; slug: string } | null;
  supplier: { name: string; village: string | null } | null;
  visitingCharge: MoneyString;
  /** How a SERVICE is carried out — shown above the booking button. Null for goods. */
  serviceNote: string | null;
  serviceDurationMin: number | null;
  isQuoteBased: boolean;
  related: ProductCard[];
  seo: { title: string; description: string; canonical: string };
  /** P3a — every approved seller of this product, best first (A34). One entry = only the default seller. */
  offers?: import('./offers').OfferView[];
  /** P3b — every pack, base first (one entry = no other packs). */
  variants?: import('./offers').VariantView[];
  /** P3c — a shop's YouTube video (A35): the id only; the page loads youtube-nocookie on tap. */
  video?: { youtubeId: string; sellerName: string } | null;
}
export interface CategoryNode {
  id: number;
  name: string;
  nameHi: string | null;
  slug: string;
  vertical: CategoryVertical;
  itemType: ItemType;
  image: string | null;
  icon: string | null;
  productCount: number;
  children: CategoryNode[];
  /** v2 P9d-1 — a doctor category ("डॉक्टर के रूप में जुड़ें"); absent otherwise */
  doctorBooking?: boolean;
  /** v2 P12c — who can register from this category's page; absent = nobody */
  joinRole?: JoinRole;
}
/**
 * A top-level category as the home rail shows it. `upcoming` = its vertical is switched off
 * (licence pending): the rail may show it as "जल्द आ रहा है" but it has no link, no products,
 * and it stays out of search, sitemap and JSON-LD (Compliance kill-switch still rules).
 */
export interface RootCategory {
  id: number;
  name: string;
  nameHi: string | null;
  slug: string;
  /**
   * The shopkeeper's own photograph for this category, as the 200 px thumbnail — the only size
   * anything actually draws it at. Null until he uploads one, and then the drawing is used.
   */
  image: string | null;
  icon: string | null;
  vertical: CategoryVertical;
  itemType: ItemType;
  productCount: number;
  upcoming: boolean;
  /** v2 P12c — opens a feature's own page (doors.ts), holds no goods */
  feature?: DoorKey;
  /** the website page of a `feature`; absent = `/<slug>` */
  href?: string;
  joinRole?: JoinRole;
}
/** One block of the home page: a root category and its first items, A→Z. */
export interface HomeSection {
  category: RootCategory;
  items: ProductCard[];
  total: number;
}
/** One slide of the advertising strip above the goods (a 320×50 unit, 6.4:1). */
export interface HomeBanner {
  id: number;
  title: string;
  imageUrl: string;
  imageUrlSm: string | null;
  linkUrl: string | null;
  /** Declared so the slot can reserve its height before the picture lands — no layout shift. */
  width: number;
  height: number;
}
export interface HomeResponse {
  banners: HomeBanner[];
  verticals: { vertical: Vertical; slug: string; labelHi: string; labelEn: string }[];
  featured: ProductCard[];
  popular: ProductCard[];
  categories: CategoryNode[];
  /** Top-level categories in the owner's order (rail + section order). */
  roots: RootCategory[];
  /** v2 P12c — the same plus the feature categories that are switched on, in the owner's order (older apps read only `roots`) */
  rail: RootCategory[];
  sections: HomeSection[];
  /** C284 — "how to order" videos, at most three */
  howVideos?: import('./how-videos').HowVideo[];
}
export interface SearchResponse {
  query: string;
  items: ProductCard[];
  suggestions: ProductCard[];
  total: number;
}

// ───────────────────────── Service area ─────────────────────────
export interface VillageOption {
  id: number;
  name: string;
  nameHi: string | null;
  slug: string;
  distanceKm: number | null;
  etaMinutes: number;
  deliveryFee: MoneyString;
  /** A30 — "₹150 से ऊपर" next to the village when > 0 (v2 P2.5a) */
  minOrder?: MoneyString;
  isPopular: boolean;
  aliases: string[];
  lat: number | null;
  lng: number | null;
}
export interface ServiceabilityRequest {
  villageId?: number;
  lat?: number;
  lng?: number;
  accuracyM?: number;
}
export interface ServiceabilityResult {
  serviceable: boolean;
  method: CheckMethod;
  zoneId: number | null;
  /** Machine reason, e.g. VILLAGE_ACTIVE, VILLAGE_INACTIVE, GPS_INSIDE, GPS_OUTSIDE, GPS_UNRELIABLE */
  reason: string;
  /** true → UI must show the village picker (bad/no GPS). Never a block. */
  needsVillagePick: boolean;
  /** true → served via GPS for a village not on our list: admin should review ("new area"). */
  flagNewArea: boolean;
  distanceKm: number | null;
  etaMinutes: number;
  deliveryFee: MoneyString;
  minOrder: MoneyString;
  /** A30 — COD allowed in this ilaka/gaon/zone (A31 decides the order as a whole in the quote). */
  codEnabled?: boolean;
  servedAreas: string[];
  nearestServedKm: number | null;
}

// ───────────────────────── Address ─────────────────────────
/** Rural address details the rider actually needs (migration 003 · address_extras). */
export interface AddressExtras {
  /** Father / husband / guardian — in a village "Ramlal ke bete" finds the house. */
  guardianName: string | null;
  altPhone: string | null;
  district: string | null;
  pincode: string | null;
  /** How to reach: road, direction, whose house is next door. */
  directions: string | null;
  /** Anything else for the delivery partner ("call before coming", "dog at gate"). */
  deliveryNote: string | null;
  locationMethod: LocationMethod | null;
  /** Where the phone actually was when the address was saved (migration 005). */
  originLat: number | null;
  originLng: number | null;
  originAccuracyM: number | null;
  /** true = the customer was standing at the delivery point; false = ordering from elsewhere. */
  orderedFromHere: boolean | null;
}
export interface AddressView extends AddressExtras {
  id: number;
  label: string;
  receiverName: string;
  phone: string;
  line1: string;
  landmark: string | null;
  villageId: number | null;
  villageName: string | null;
  villageNameHi: string | null;
  areaText: string | null;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  isServiceable: boolean;
  isDefault: boolean;
  /** Google Maps link of the saved pin (null when the route is only described). */
  mapsUrl: string | null;
  /**
   * A52 — how the pin was set: GPS_CONFIRMED (GPS suggestion confirmed unmoved) · MAP_PIN (placed by hand) ·
   * MANUAL (admin correction) · LEGACY (older app, never confirmed) · null = no pin / older data.
   */
  pinSource?: 'GPS_CONFIRMED' | 'MAP_PIN' | 'MANUAL' | 'LEGACY' | null;
  pinConfirmedAt?: string | null;
}

// ───────────────────────── Cart / quote / order ─────────────────────────
export type CartWarningCode = 'PRICE_CHANGED' | 'STOCK_LOW' | 'UNAVAILABLE' | 'VERTICAL_OFF';
export interface CartItemView {
  id: number;
  productId: number;
  name: string;
  nameHi: string | null;
  slug: string;
  unit: string;
  image: string | null;
  price: MoneyString;
  quantity: number;
  lineTotal: MoneyString;
  itemType: ItemType;
  slotDate: string | null;
  slotStart: string | null;
  issues: CartWarningCode[];
  icon?: string | null;
  family?: string | null;
  maxQty?: number;
  /** P3a — null = default seller. `seller` set only for another shop (shown as "{dukaan} से"). */
  offerId?: number | null;
  seller?: import('./offers').SellerRef | null;
  /** P3b — the pack (null = base); `unit` above already is that pack's. */
  variantId?: number | null;
  variantLabel?: string | null;
}
export interface CartView {
  items: CartItemView[];
  itemsTotal: MoneyString;
  itemCount: number;
  needsPrescription: boolean;
  warnings: { code: CartWarningCode; productId: number; message: string }[];
}
export interface QuoteRequest {
  addressId: number;
  items: { productId: number; quantity: number }[];
  couponCode?: string;
  useWallet?: boolean;
  paymentMethod: PaymentMethod;
  orderType?: OrderType;
  /** P5a — chosen delivery slot (omit = default). */
  slotId?: number;
}
export interface QuoteLine {
  label: string;
  amount: MoneyString;
}
export interface QuoteResponse {
  itemsTotal: MoneyString;
  deliveryFee: MoneyString;
  visitingCharge: MoneyString;
  discount: MoneyString;
  walletUsed: MoneyString;
  grandTotal: MoneyString;
  needsPrescription: boolean;
  etaMinutes: number;
  breakdown: QuoteLine[];
  warnings: string[];
  /** A31 — can this order be paid on delivery? One reason when not (v2 P2.5a). */
  cod?: { allowed: boolean; reasonHi?: string; reasonEn?: string; until?: string };
  /** P4 — online ways to pay open right now (UPI direct = the old HDFC UTR flow; gateway = Cashfree). */
  online?: { upi: boolean; gateway: boolean; gatewayOptions: string[] };
  /** A53 — items whose shop/category is closed now: they come after it opens. */
  closedItems?: { productId: number; opensAt: string }[];
  /** C238 — minutes until the shop opens; 0 = open, the order starts at once */
  startsInMin?: number;
  /** P5a — delivery slots this cart can use (null = none set up / service order). fee null = normal delivery fee. */
  slots?: { selectedId: number; options: { id: number; labelHi: string; labelEn: string; maxMinutes: number; fee: string | null; isDefault: boolean }[] } | null;
}
export interface PlaceOrderRequest extends QuoteRequest {
  prescriptionId?: number;
  note?: string;
  slot?: { date: string; start: string };
  /** v2 P11c — the cash and wallet amounts he was told aloud; the order is refused if either has changed */
  expected?: { total: MoneyString; wallet: MoneyString; voice?: boolean };
}
export interface UpiDetails {
  vpa: string;
  payeeName: string;
  amount: MoneyString;
  intentUrl: string;
  qrUrl: string;
  instructions: string;
}
export interface PlaceOrderResponse {
  orderNumber: string;
  status: OrderStatus;
  grandTotal: MoneyString;
  paymentMethod: PaymentMethod;
  upi: UpiDetails | null;
  etaMinutes: number;
  redirect: string;
}
export interface OrderItemView {
  id: number;
  productId: number | null;
  name: string;
  nameHi: string | null;
  supplierName: string | null;
  /** P3a — the shop that packs this item (C80: one rider picks up from every shop in the order). */
  sellerName?: string | null;
  /** P3b — the pack bought, as it was named then. */
  variantLabel?: string | null;
  image: string | null;
  unit: string;
  unitPrice: MoneyString;
  quantity: string;
  finalQuantity: string | null;
  lineTotal: MoneyString;
  finalLineTotal: MoneyString | null;
  isRemoved: boolean;
  itemType: ItemType;
}
export interface OrderSummary {
  orderNumber: string;
  status: OrderStatus;
  statusLabelHi: string;
  orderType: OrderType;
  grandTotal: MoneyString;
  /** What is actually payable now: final_grand_total ?? grand_total (A16). */
  payable: MoneyString;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  itemCount: number;
  placedAt: string;
  village: string | null;
}
export interface OrderDetail extends OrderSummary {
  /** C301 — shops with a login that pack a part of it (customer only): the rules say whether he may write to them */
  shops: { id: number; name: string }[];
  items: OrderItemView[];
  itemsTotal: MoneyString;
  deliveryFee: MoneyString;
  visitingCharge: MoneyString;
  discount: MoneyString;
  walletUsed: MoneyString;
  finalItemsTotal: MoneyString | null;
  finalGrandTotal: MoneyString | null;
  adjustmentNote: string | null;
  prescriptionStatus: PrescriptionStatus;
  etaMinutes: number | null;
  /** P5a — the delivery slot chosen at checkout and the latest time it was promised for (IST "YYYY-MM-DD HH:mm"). */
  slotLabel?: string | null;
  promisedBy?: string | null;
  ship: { name: string; phone: string; line1: string; landmark: string | null; village: string | null; lat: number | null; lng: number | null; mapsUrl: string | null } & AddressExtras;
  timeline: { status: OrderStatus; labelHi: string; at: string }[];
  rider: { name: string | null; /** null when the owner has switched rider↔customer numbers off (C75) */ phone: string | null } | null;
  /** Shown to the customer only, never to ops rooms. */
  deliveryOtp: string | null;
  canCancel: boolean;
  canReview: boolean;
  /** each thing in a delivered order the customer may rate, and what he already said (30 days) */
  toReview?: OrderReviewTarget[];
  upi: UpiDetails | null;
  service: { date: string; slotStart: string; slotEnd: string; completionOtp: string | null } | null;
  /** When the delivery clock starts (confirmed_at, else placed_at) — drives the 30+30 min timer. */
  clockStartAt: string;
  deliveredAt: string | null;
  /** Server time at response — phones in villages often have a wrong clock; the timer uses the offset. */
  serverNow: string;
}

// ───────────────────────── Tracking ─────────────────────────
export interface TrackingSnapshot {
  orderNumber: string;
  status: OrderStatus;
  labelHi: string;
  isLive: boolean;
  isStale: boolean;
  lat: number | null;
  lng: number | null;
  lastPingAt: string | null;
  rider: { name: string | null; /** null when the owner has switched rider↔customer numbers off (C75) */ phone: string | null } | null;
  etaMinutes: number | null;
  destination: { lat: number | null; lng: number | null };
}
export interface LocationPing {
  assignmentId: number;
  lat: number;
  lng: number;
  accuracy?: number;
  speed?: number;
  ts: number;
}
export interface ServerToClientEvents {
  'tracking.snapshot': (s: TrackingSnapshot) => void;
  'order.status.updated': (e: { orderNumber: string; status: OrderStatus; labelHi: string; at: string }) => void;
  'delivery.assigned': (e: { orderNumber: string; rider: { name: string | null; phone: string }; otp?: string }) => void;
  'delivery.started': (e: { orderNumber: string; at: string }) => void;
  'delivery.location.updated': (e: { orderNumber: string; lat: number; lng: number; at: string; isStale: boolean; weakSignal?: boolean }) => void;
  'delivery.completed': (e: { orderNumber: string; at: string; reason?: string }) => void;
  'order.cancelled': (e: { orderNumber: string; reason: string }) => void;
  'ops.order.new': (e: { orderNumber: string; total: MoneyString; village: string | null }) => void;
  /** Broadcast model: a new order dropped into the rider pool — every on-duty rider's dashboard lights up. */
  'pool.order.new': (e: { orderNumber: string; village: string | null; collectAmount: MoneyString; itemCount: number; etaMinutes: number; distanceKm: number | null }) => void;
  /** A pool order was taken (claimed, assigned, or no longer claimable) — remove it from every rider's list. */
  'pool.order.gone': (e: { orderNumber: string; by: string | null }) => void;
  'notification.new': (e: { id: number; title: string; body: string; linkUrl: string | null }) => void;
  /** v2 P10b — a ride waiting for riders (to riders who can take it) / a ride's status changed (both sides) */
  'ride.offer': (e: { rideNumber: string }) => void;
  'ride.update': (e: { rideNumber: string; status: string }) => void;
  'deal.update': (p: { dealNumber: string }) => void;
  /** v2 P14g — a medicine order changed; the link opens it */
  'med.update': (p: { link: string }) => void;
  /** v2 P14h — a test booking changed */
  'care.update': (p: { link: string }) => void;
  'ride.location': (e: { rideNumber: string; lat: number; lng: number; weak: boolean }) => void;
}
export interface ClientToServerEvents {
  'delivery.location': (p: LocationPing) => void;
  'client.ping': () => void;
}

// ───────────────────────── Delivery (rider) ─────────────────────────
export interface AssignmentView {
  id: number;
  orderNumber: string;
  status: AssignmentStatus;
  jobType: 'DELIVERY' | 'SERVICE_VISIT';
  orderStatus: OrderStatus;
  earning: MoneyString;
  /** COD amount to collect = final_grand_total ?? grand_total, 0 for prepaid. */
  collectAmount: MoneyString;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  customer: { name: string; phone: string; line1: string; landmark: string | null; village: string | null; lat: number | null; lng: number | null; mapsUrl: string | null } & AddressExtras;
  /** itemId (v2 P8a): to hand an item back at the door */
  items: { itemId?: number; name: string; quantity: string; unit: string }[];
  /** the shop(s) to collect from */
  pickups?: { name: string; address: string | null }[];
  offeredAt: string;
}

/**
 * One order waiting in the rider pool (broadcast model). Shown on every on-duty rider's dashboard
 * and claimed with POST /delivery/claim/:orderNumber — whoever taps first wins the race (the API
 * enforces one active assignment per order). Deliberately light: no customer phone or exact pin
 * until a rider has actually claimed it (then it arrives in AssignmentView).
 */
export interface AvailableOrder {
  orderNumber: string;
  village: string | null;
  distanceKm: number | null;
  /** Amount the rider collects on COD (final_grand_total ?? grand_total); 0 when already prepaid. */
  collectAmount: MoneyString;
  paymentMethod: PaymentMethod;
  itemCount: number;
  etaMinutes: number;
  earning: MoneyString;
  /** Seconds since the order was placed — the UI shows "2 मिनट पहले" and reddens an old one. */
  waitingSec: number;
  placedAt: string;
}

// ───────────────────────── Admin sales report ─────────────────────────
/**
 * `/admin/reports/sales`. Shared so a rename on the API side breaks the build instead of the
 * page: the key `zeroSearch` was once `zeroResultSearches` on the server only, and the report
 * screen died at request time with "Cannot read properties of undefined".
 */
export interface SalesReport {
  byDay: { stat_date: string; orders: number; gmv: MoneyString }[];
  topProducts: { productId: number; name: string; nameHi: string | null; qty: number; revenue: MoneyString }[];
  byPayment: { method: PaymentMethod; orders: number; amount: MoneyString }[];
  /** Searches that found nothing — the owner's next stock list (A10 §6). */
  zeroSearch: { query: string; times: number }[];
}

/** v2 P3d — a shop in the dukan patti / shop list (A37). Never a phone number or street address. */
export interface ShopCard {
  slug: string;
  name: string;
  nameHi: string | null;
  village: string | null;
  villageHi: string | null;
  isDefault: boolean;
  ratingAvg: string;
  ratingCount: number;
  itemCount: number;
}

/** C313 — one name in the "our shops" line: a shop, a medical store, a test centre or hospital, a worker or a doctor. */
export interface PartnerCard {
  kind: 'SHOP' | 'MEDICAL' | 'CARE' | 'WORKER' | 'DOCTOR';
  name: string;
  nameHi: string | null;
  /** the website path of its page; the app opens the same path as a screen */
  href: string;
}

/** C311 — what a shop may list goods in, and the sizes it can pick from. */
export interface ListingCategory {
  id: number;
  name: string;
  nameHi: string | null;
  parentId: number | null;
}
export const ITEM_UNITS = ['kg', 'g', 'litre', 'ml', 'piece', 'packet', 'dozen', 'bundle', 'box', 'bottle', 'bag', 'pair', 'set', 'metre'] as const;
export type ItemUnit = (typeof ITEM_UNITS)[number];

/** v2 P3d — a customer's words in the band above the footer (Global Admin → Testimonials). */
export interface Testimonial {
  id: number;
  name: string;
  village: string | null;
  textHi: string;
  textEn: string | null;
  rating: number | null;
}


/** v2 P5b — GET /delivery/assignments/:id/maps. Coordinates are the exact DB strings (MASTER §11.7). */
export interface RiderMapPoint {
  lat: string;
  lng: string;
}
export interface RiderMaps {
  orderNumber: string;
  /** the assignment's step: the road ahead goes to the shop, then to the customer */
  status: string;
  pickups: (RiderMapPoint & { name: string; address: string | null })[];
  drop: (RiderMapPoint & { source: string | null; address: string | null; landmark: string | null; village: string | null; note: string | null; name: string | null }) | null;
  approach: (RiderMapPoint & { status: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED' | string; note: string | null }) | null;
  route: RoadRoute | null;
}

/** v2 P5d — weekly / monthly plans. */
export type PlanPeriod = 'WEEKLY' | 'MONTHLY';
export type PlanSlot = 'MORNING' | 'EVENING';
export interface PlanItemView {
  productId: number;
  name: string;
  nameHi: string | null;
  unit: string | null;
  unitValue: string | null;
  imageUrl: string | null;
  quantity: number;
  unitPrice: string;
  available: boolean;
}
export interface PlanView {
  id: number;
  nameHi: string;
  nameEn: string | null;
  descriptionHi: string | null;
  descriptionEn: string | null;
  period: PlanPeriod;
  /** How long the plan runs (7 / 30). */
  days: number;
  isActive: boolean;
  sortOrder: number;
  items: PlanItemView[];
  /** Price of one delivery (all items), locked when bought. */
  perDelivery: string;
  /** What the customer can pick: delivery every N days → how many deliveries, what it costs (all paid first). */
  options: { everyDays: number; deliveries: number; total: string }[];
}
export interface SubscriptionView {
  subNumber: string;
  planId: number;
  planNameHi: string;
  planNameEn: string | null;
  period: PlanPeriod;
  slot: PlanSlot;
  slotLabel: string;
  status: 'PENDING_PAYMENT' | 'ACTIVE' | 'CANCELLED' | 'COMPLETED' | 'EXPIRED';
  deliveriesTotal: number;
  deliveriesDone: number;
  everyDays: number;
  startDate: string;
  nextDate: string | null;
  perDelivery: string;
  amountTotal: string;
  amountPaid: string;
  amountUsed: string;
  refundDue: string;
  refundStatus: 'NONE' | 'PENDING' | 'DONE';
  refundMethod: 'WALLET' | 'MANUAL' | null;
  refundReference: string | null;
  createdAt: string;
  cancelledAt: string | null;
  /** `productId` + the locked price; the customer may change the list while the plan runs (C180) */
  items: { productId: number; name: string; nameHi: string | null; unit: string | null; unitValue: string | null; unitPrice: string; quantity: number }[];
  /** money still in the plan (paid − used) */
  balance: string;
  /** a change that waits for its online payment */
  pendingChange: { number: string; extra: string } | null;
  deliveries?: { orderNumber: string; status: string; placedAt: string; total: string }[];
  customer?: { id: number; name: string | null; village: string | null };
}

/** v2 P13 (C180) — what the plan would cost with this list; asked before anything is saved. */
export interface PlanChangeQuote {
  perDelivery: string;
  /** deliveries still to come */
  remaining: number;
  balance: string;
  /** more money needed to keep every delivery (0.00 = nothing to pay) */
  extra: string;
  /** instead of paying: this many deliveries with the money that is there (0 = not even one) */
  fewer: number;
  /** what comes back to the wallet at the end if nothing else changes */
  leftAtEnd: string;
  nextDate: string | null;
  /** `today` = at today's price (new, or more of it than before) */
  lines: { productId: number; quantity: number; unitPrice: string; today: boolean }[];
}
export type PlanSettle = 'NONE' | 'WALLET' | 'ONLINE' | 'FEWER';

/** v2 P13 (C182) — "test Cashfree" in Settings. */
export interface GatewayTest {
  result: 'OK' | 'REFUSED' | 'NO_KEYS' | 'UNREACHABLE' | 'ERROR';
  mode: 'TEST' | 'PROD';
  enabled: boolean;
  /** to be pasted at Cashfree → Developers → Webhooks */
  webhookUrl: string;
  lastWebhookAt: string | null;
}

/** v2 P13 (C181) — wallet money to the customer's bank. */
export interface WithdrawalView {
  number: string;
  amount: string;
  method: 'BANK' | 'UPI';
  hint: string;
  status: 'REQUESTED' | 'PAID' | 'REJECTED' | 'CANCELLED';
  reference: string | null;
  note: string | null;
  createdAt: string;
  handledAt: string | null;
  /** staff only */
  customer?: { id: number; name: string | null };
  waitingHours?: number;
}
export interface WithdrawalHome {
  enabled: boolean;
  min: string;
  /** what may go to the bank: rewards and cashback stay for shopping */
  available: string;
  items: WithdrawalView[];
}

/** v2 P6a/P6a-2 — chat (owner 19 Dec, C127–C133): customer care, seller ↔ customer and rider ↔ customer while the order
 *  is on, read ticks, online-only. */
export type ChatKind = 'SUPPORT' | 'ORDER_SELLER' | 'ORDER_RIDER' | 'RIDE' | 'CONSULT' | 'DEAL' | 'MED' | 'CARE' | 'MED_RIDER' | 'LAND';

/** v2 P7a — a shop's part of one order (A41/A55). The shop sees items + order number + time — no customer number or address. */
export type SellerTaskStatus = 'NEW' | 'ACCEPTED' | 'READY' | 'CANCELLED';
export interface SellerTask {
  orderNumber: string;
  status: SellerTaskStatus;
  /** the order's own status (a cancelled order shows up as CANCELLED here too) */
  orderStatus: string;
  village: string | null;
  createdAt: string;
  acceptedAt: string | null;
  readyAt: string | null;
  /** minutes left before customer care is alerted (NEW only); negative = already late */
  acceptMinutesLeft: number | null;
  gross: string;
  items: { name: string; quantity: string; unit: string }[];
}
export interface SellerHome {
  shop: { id: number; name: string; status: string };
  /** goods this shop has put up; 0 = it has just joined and is told to add some */
  listed: number;
  counts: { new: number; packing: number; readyToday: number };
  grossToday: string;
  acceptMinutes: number;
  /** v2 P7b — earned (after commission) and not yet paid to the shop's bank. */
  due: string;
  /** v2 P7c — the shop's confirmed pickup pin (exact DB value, §11.7); null = not set yet. */
  pin: { lat: string; lng: string; source: string | null; confirmedAt: string | null } | null;
  /** v2 P14g — this shop is also a medical store (and medical stores are switched on). */
  medical: boolean;
  /** v2 P14h, P14i — this shop is a test centre or a hospital (and they are switched on). */
  care: 'LAB' | 'HOSPITAL' | null;
}
/** v2 P7c — bank details for the person who pays (payouts.manage); every view is audited. */
export interface PayoutBank {
  holder: string;
  account: string;
  ifsc: string;
}
// ───────────── v2 P7b — partner money (A41, C146) ─────────────
export type PayoutParty = 'SELLER' | 'RIDER' | 'WORKER';
export type PayoutMethod = 'BANK' | 'UPI' | 'CASH';
/** One partner with money waiting. `level`: REMIND after payout_remind_hours, ALERT after payout_alert_hours. */
export interface PayoutDue {
  party: PayoutParty;
  partyId: number;
  name: string;
  due: string;
  entries: number;
  oldestAt: string | null;
  hours: number;
  level: 'OK' | 'REMIND' | 'ALERT';
  /** v2 P7c — shops: IFSC + last 4 of the account on file (full number via GET /admin/payouts/bank/:sellerId, audited). */
  bank: { ifsc: string; last4: string } | null;
}
export interface PayoutRecord {
  id: number;
  party: PayoutParty;
  partyId: number;
  name: string;
  amount: string;
  method: PayoutMethod;
  reference: string | null;
  paidOn: string;
  note: string | null;
  paidBy: string;
  createdAt: string;
}
export interface PayoutInput {
  party: PayoutParty;
  partyId: number;
  /** Must equal the due shown (a shop is paid all its dues at once; a rider up to the due). */
  amount: string;
  method: PayoutMethod;
  reference?: string;
  paidOn: string;
  note?: string;
}
/** A shop's statement: every sale after commission and every payment received, newest first. */
export interface SellerStatementRow {
  kind: 'SALE' | 'ADJUST' | 'PAYOUT';
  orderNumber: string | null;
  gross: string;
  commissionPct: string;
  commission: string;
  net: string;
  at: string;
  paid: boolean;
  reference: string | null;
}
export interface SellerMoney {
  due: string;
  paidTotal: string;
  commissionPct: string;
  rows: SellerStatementRow[];
}
export interface SupportMessage {
  id: number;
  side: 'USER' | 'PARTNER' | 'STAFF' | 'SYSTEM';
  body: string;
  createdAt: string;
  /** true = I wrote it (ticks show only on mine). */
  mine?: boolean;
  /** ✓✓ grey */
  delivered?: boolean;
  /** ✓✓ blue */
  read?: boolean;
  /** Staff view only: the staff member's name (customers see "कस्टमर केयर"). */
  senderName?: string | null;
}
export type ChatMessage = SupportMessage;
export interface ChatView {
  id: number;
  kind: ChatKind;
  orderNumber: string | null;
  /** The other side as I should see it: "कस्टमर केयर", the shop name, the rider's / customer's name. */
  peerName: string;
  peerOnline: boolean;
  /** Writing is allowed now (order still on, other side online unless the owner allows offline sending). */
  canSend: boolean;
  /** A voice call can be started now (direction rules + online). */
  canCall: boolean;
  /** C240 — my own talk with customer care: 'ASK' = I may ask to be called, 'ASKED' = I have, they will call; null = not here. */
  callMe: 'ASK' | 'ASKED' | null;
  /** Why not: the other is away · it is over · the post is gone · switched off by the admin · the other side begins */
  blocked: 'OFFLINE' | 'ORDER_OVER' | 'POST_GONE' | 'OFF' | 'THEY_START' | null;
  /** C301 — customer care reads along from the start; both are told so */
  watched: boolean;
  messages: SupportMessage[];
  hasMore: boolean;
}
/** v2 P6b — one ICE server as the browser / react-native-webrtc wants it. */
export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}
/** v2 P6b — what the caller gets on start and the callee on answer. */
export interface CallSession {
  callId: string;
  conversationId: number;
  peerName: string;
  ice: IceServer[];
  maxSec: number;
  ringSec: number;
  /** ISO — set once the call is answered; the server ends it then (no matter what the phone does). */
  endsAt: string | null;
  /** the same as a length of time: count from this, a phone's clock may be wrong (P12b) */
  leftMs?: number | null;
  /** v2 P9d-3 — a doctor consultation: camera on both sides */
  video?: boolean;
}
/** Socket `call.ring` (to the callee — or to all customer care when a customer calls them). */
export interface CallRing {
  callId: string;
  conversationId: number;
  fromName: string;
  ringSec: number;
  maxSec: number;
  /** v2 P9d-3 — a doctor's video consultation */
  video?: boolean;
}
/** v2 P12b — GET /calls/current: my call as the server sees it (null = none). `signals` = those after `?after=`. */
export interface CallNow {
  callId: string;
  status: 'RINGING' | 'ACTIVE';
  side: 'CALLER' | 'CALLEE';
  device: string | null;
  leftMs: number | null;
  ring: CallRing | null;
  signals: { seq: number; type: 'offer' | 'answer' | 'ice' | 'restart'; data: Record<string, unknown> }[];
}
export type CallEndReason = 'HANGUP' | 'REJECTED' | 'NO_ANSWER' | 'MAX' | 'TAKEN' | 'FAILED' | 'CANCELLED';
export interface CallLogRow {
  id: number;
  at: string;
  callerName: string;
  calleeName: string | null;
  kind: ChatKind;
  status: 'RINGING' | 'ACTIVE' | 'ENDED' | 'MISSED' | 'REJECTED' | 'FAILED';
  durationSec: number | null;
  endReason: string | null;
  /** the voice really came through, and how */
  connected: boolean;
  via: 'DIRECT' | 'RELAY' | null;
}
export interface ChatListItem {
  id: number;
  kind: ChatKind;
  orderNumber: string | null;
  peerName: string;
  peerOnline: boolean;
  lastPreview: string | null;
  lastMessageAt: string | null;
  unread: number;
  active: boolean;
}
/** Kept for the P6a shape: the person's own customer-care chat. */
export type SupportThreadView = ChatView;
export interface SupportThreadRow {
  id: number;
  /** null = a visitor without an account (C232) */
  userId: number | null;
  userName: string | null;
  userRole: string;
  village: string | null;
  status: 'OPEN' | 'CLOSED';
  assignedTo: number | null;
  assignedName: string | null;
  lastMessageAt: string | null;
  lastPreview: string | null;
  lastSide: 'USER' | 'PARTNER' | 'STAFF' | 'SYSTEM' | null;
  unreadStaff: number;
  /** C240 — he asked to be called, and nobody has yet */
  callAskedAt: string | null;
  online?: boolean;
  /** a call can reach him now: he is here, or his phone can be rung by a push */
  canCall?: boolean;
  kind: ChatKind;
  /** C230 — a conversation between a customer and someone else that nobody answered in time: who was silent, about what */
  escalated: { who: string; role: string; about: string; at: string; open: boolean; waitingSince: string | null } | null;
}

// ───────────── v2 P7c-2 — KYC documents (C148) ─────────────
/** No Aadhaar card image, ever (MASTER §12 — Aadhaar is last 4 digits only). */
export type KycDocKind = 'SHOP_PHOTO' | 'GST' | 'FSSAI' | 'BANK_PROOF' | 'PAN' | 'LICENCE' | 'OTHER' | 'AADHAAR' | 'REGISTRATION' | 'DEGREE' | 'DRUG_LICENCE' | 'PHARMACIST' | 'CLINIC_REG' | 'PCPNDT' | 'AERB' | 'FIRE_NOC' | 'BMW' | 'AMBULANCE' | 'CSC_ID' | 'BAR_ID';
/** v2 P14f — a department of doctors; `parentId` null = a broad one */
export interface DoctorDept {
  id: number;
  parentId: number | null;
  slug: string;
  nameHi: string;
  nameEn: string;
  hintHi: string | null;
  hintEn: string | null;
  /** listed doctors in it (a broad one counts its small ones too, each doctor once) */
  doctors: number;
}
export interface KycDocument {
  id: number;
  applicationId: number | null;
  kind: KycDocKind;
  /** C190: the paper's own number (Aadhaar: last 4) */
  docNo: string | null;
  mime: string;
  size: number;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  reviewNote: string | null;
  createdAt: string;
  /** a 10-minute link for the viewer it was made for */
  fileUrl: string;
}

// ───────────── v2 P8a — returns / damage (A42, C149) ─────────────
export type ReturnReason = 'DAMAGED' | 'WRONG_ITEM' | 'NOT_WANTED' | 'QUALITY';
export type ComplaintReason = 'DAMAGED' | 'WRONG_ITEM' | 'MISSING' | 'QUALITY' | 'OTHER';
export interface ComplaintView {
  id: number;
  orderNumber: string;
  reason: ComplaintReason;
  note: string | null;
  status: 'OPEN' | 'REFUNDED' | 'REJECTED';
  claimedAmount: string;
  refundAmount: string | null;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  items: { orderItemId: number; name: string; quantity: number; amount: string }[];
  /** 10-minute link for the viewer it was made for */
  photoUrl: string;
  /** staff only */
  customerName?: string | null;
  flagged?: boolean;
  monthCount?: number;
}
/** What the order page needs to offer "शिकायत करें". */
export interface ComplaintWindow {
  open: boolean;
  closesAt: string | null;
  complaint: ComplaintView | null;
}

// ───────────── v2 P8b — Refer & earn funnel (A43, C150) ─────────────
export type ReferralStage = 'SIGNED_UP' | 'ORDERED' | 'DELIVERED' | 'REWARDED' | 'FLAGGED' | 'REJECTED';
/** The customer's own invite page. Friends are shown by first name only. */
export interface MyReferrals {
  code: string | null;
  link: string | null;
  reward: string;
  minOrder: string;
  counts: { opens: number; signups: number; ordered: number; rewarded: number };
  earned: string;
  friends: { name: string; joinedAt: string; stage: ReferralStage }[];
}
export interface ReferralFunnel {
  days: number;
  steps: { event: 'LINK_OPEN' | 'SIGNUP' | 'FIRST_ORDER' | 'DELIVERED' | 'REWARDED' | 'FLAGGED'; count: number }[];
  paid: string;
  top: { userId: number; name: string | null; signups: number; rewarded: number }[];
}
export interface ReferralRow {
  id: number;
  referrer: { id: number; name: string | null; phone: string | null; code: string | null };
  referred: { id: number; name: string | null; phone: string | null };
  source: string | null;
  createdAt: string;
  firstOrder: string | null;
  deliveredAt: string | null;
  reward: string | null;
  rewardedAt: string | null;
  stage: ReferralStage;
  flagReason: string | null;
  linkOpens: number;
}

/** v2 P9a (C152) — rate boards: farm inputs, mandi crop rates, gold/silver. Rates are decimal strings ("2450.00"). */
export interface RateTrendPoint {
  date: string;
  rate: string;
}
export interface RateItemView {
  id: number;
  nameHi: string;
  nameEn: string;
  unitHi: string;
  unitEn: string;
  rate: string | null;
  rateDate: string | null;
  noteHi: string | null;
  /** last 7 days that had a rate, oldest first */
  trend: RateTrendPoint[];
  isActive: boolean;
  sortOrder: number;
}
export interface RateBoardView {
  id: number;
  slug: string;
  featureKey: string;
  nameHi: string;
  nameEn: string;
  introHi: string | null;
  introEn: string | null;
  /** newest rate date on the board */
  updatedOn: string | null;
  items: RateItemView[];
  /** admin view only: is the board's feature switched on */
  enabled?: boolean;
}
export interface RateBoardSummary {
  slug: string;
  nameHi: string;
  nameEn: string;
  updatedOn: string | null;
}

/** v2 P9b-2 (C154) — a school / coaching listing (approved ones are public). No phone number, ever. */
export const LISTING_KINDS = ['SCHOOL', 'COACHING', 'LIBRARY'] as const;
export type ListingKind = (typeof LISTING_KINDS)[number];
export interface ListingView extends Partial<CardExtras> {
  id: number;
  kind: ListingKind;
  slug: string;
  name: string;
  villageId: number | null;
  villageText: string;
  villageHi: string | null;
  address: string;
  classes: string;
  medium: string | null;
  feesText: string | null;
  timings: string | null;
  about: string | null;
  /** owner / admin views only */
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ARCHIVED';
  reason?: string | null;
  createdAt?: string;
}

// ── v2 P10a (C161, C162): ride vehicles + papers ──
/** the order the customer sees; TAXI is shown as "कार" (C189) */
export const RIDE_VEHICLE_KINDS = ['BIKE', 'SCOOTY', 'ERICKSHAW', 'AUTO', 'TAXI', 'BOLERO'] as const;
export type RideVehicleKind = (typeof RIDE_VEHICLE_KINDS)[number];
/** seats for passengers */
export const RIDE_MAX_SEATS: Record<RideVehicleKind, number> = { BIKE: 1, SCOOTY: 1, ERICKSHAW: 4, AUTO: 6, TAXI: 8, BOLERO: 9 };
export const RIDE_DOC_KINDS = ['RC', 'INSURANCE', 'LICENCE', 'PAN', 'AADHAAR', 'PERMIT', 'FITNESS', 'PUC', 'OTHER'] as const;
/** the person's own papers: once accepted on one of his vehicles they count for all of them */
export const RIDE_PERSON_DOCS: readonly string[] = ['LICENCE', 'PAN', 'AADHAAR'];
export type RideDocKind = (typeof RIDE_DOC_KINDS)[number];
/** Papers that must carry an expiry date (RC and OTHER may not). */
export const RIDE_DOCS_WITH_EXPIRY: readonly RideDocKind[] = ['INSURANCE', 'LICENCE', 'PERMIT', 'FITNESS', 'PUC'];

export interface RideVehicleDoc {
  id: number;
  kind: RideDocKind;
  docNo: string | null;
  /** YYYY-MM-DD (IST calendar day), null when the paper has no expiry */
  expiresOn: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  reviewNote: string | null;
  createdAt: string;
  /** 10-minute signed link for this viewer */
  fileUrl: string;
}

export interface RideVehicle {
  id: number;
  kind: RideVehicleKind;
  regNo: string;
  model: string;
  colour: string | null;
  seats: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ARCHIVED';
  reviewNote: string | null;
  docs: RideVehicleDoc[];
  /** Server's verdict: approved + every required paper accepted and in date */
  ready: boolean;
  /** Required papers not accepted or out of date */
  missing: RideDocKind[];
  /** Accepted papers that run out within the warning days */
  expiringSoon: { kind: RideDocKind; expiresOn: string }[];
  /** Admin list only */
  riderName?: string;
  riderId?: number;
  /** C191 — does only rides, no deliveries */
  rideOnly?: boolean;
}

export interface RideLegalCheck {
  id: number;
  checkedOn: string;
  validUntil: string;
  summary: string;
  byName: string | null;
  createdAt: string;
}

// ── v2 P10b (C163): ride booking ──
export type RideStatus = 'PENDING_PAYMENT' | 'SEARCHING' | 'ACCEPTED' | 'ARRIVED' | 'STARTED' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
export interface RideQuote {
  kind: RideVehicleKind;
  /** metres used for the fare (road, or straight × detour factor) — the exact value, never rounded */
  distanceM: number;
  straightM: number;
  distanceKind: 'ROAD' | 'STRAIGHT';
  ratePerKm: string;
  minFare: string;
  fare: string;
  /** the way it was measured, signed, good for 10 minutes: booking (or another vehicle) then keeps the same km */
  routeToken: string;
  /** on-duty riders with a ready vehicle of this kind right now */
  ridersOnline: number;
}
export interface RideOptionsView {
  /** 0 = only now */
  daysAhead: number;
  on: boolean;
  kinds: { kind: RideVehicleKind; ratePerKm: string }[];
  minFare: string;
  maxKm: number;
  cancelFee: string;
}
export interface RideView {
  rideNumber: string;
  status: RideStatus;
  kind: RideVehicleKind;
  pickup: { lat: string; lng: string; label: string };
  drop: { lat: string; lng: string; label: string };
  distanceM: number;
  distanceKind: 'ROAD' | 'STRAIGHT';
  fare: string;
  payMethod: 'WALLET' | 'ONLINE';
  amountPaid: string;
  refunded: string;
  /** customer only, while the rider has not started */
  otp?: string;
  rider?: { name: string; vehicleNo: string; vehicleModel: string; colour: string | null } | null;
  /** v2 P10c — the rider's last position while the ride is on (exact DB value); stale = older than the tracking limit */
  riderAt?: { lat: string; lng: string; at: string; accuracyM: number | null; stale: boolean } | null;
  /** the day and hour he booked it for; null = now */
  startsAt: string | null;
  createdAt: string;
  acceptedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  canCancel: boolean;
  /** fee if the customer cancels now */
  cancelFeeNow: string;
}
export interface RiderRideView {
  rideNumber: string;
  status: RideStatus;
  kind: RideVehicleKind;
  pickup: { lat: string; lng: string; label: string };
  drop: { lat: string; lng: string; label: string };
  distanceM: number;
  distanceKind: 'ROAD' | 'STRAIGHT';
  earning: string;
  /** after accepting only */
  customerName?: string | null;
  note?: string | null;
  startsAt: string | null;
  createdAt: string;
}

// ── v2 P14d (C192): a vehicle for a later time, price agreed between the two ──
export const DEAL_STATUSES = ['TALK', 'AGREED', 'PAID', 'STARTED', 'DONE', 'CANCELLED'] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];
export interface RideVehicleCard extends CardExtras {
  /** whose reviews these are */
  riderId: number;
  vehicleId: number;
  kind: RideVehicleKind;
  model: string;
  colour: string | null;
  seats: number;
  /** first name only */
  riderName: string;
  trips: number;
  onDuty: boolean;
  updatedAt: string;
}
export interface DealListItem {
  dealNumber: string;
  status: DealStatus;
  /** which side the person looking is */
  side: 'CUSTOMER' | 'PROVIDER';
  otherName: string;
  /** regNo: the customer sees it once he has paid */
  vehicle: { kind: RideVehicleKind; model: string; colour: string | null; seats: number; regNo: string | null } | null;
  /** v2 P14e — a job instead of a vehicle: exactly one of the two is set; `pickup` is then the place of work, `drop` null */
  work: { title: string; typeHi: string; typeEn: string; unit: WorkUnit; qty: number } | null;
  price: string | null;
  startsAt: string | null;
  pickup: { lat: string; lng: string; label: string } | null;
  drop: { lat: string; lng: string; label: string } | null;
}
/** v2 P14e — more work on the spot, paid before it is done */
export interface DealExtra {
  id: number;
  amount: string;
  reason: string;
  status: 'ASKED' | 'PAID' | 'REFUSED' | 'CLOSED';
}
export const WORK_UNITS = ['JOB', 'DAY', 'HOUR', 'BIGHA', 'TRIP'] as const;
export type WorkUnit = (typeof WORK_UNITS)[number];
export const WORK_GROUPS = ['HOME', 'BUILD', 'FARM', 'OTHER'] as const;
export type WorkGroup = (typeof WORK_GROUPS)[number];
export interface WorkType {
  id: number;
  slug: string;
  group: WorkGroup;
  nameHi: string;
  nameEn: string;
  hintHi: string | null;
  hintEn: string | null;
  /** people a customer can book now */
  people: number;
}
// ── C234, C235: the photo and the reviews of a service ──
/** OFFER = what a shop sells (its offer's id), MED_ITEM = a medicine of a medical store */
export const PHOTO_SUBJECTS = ['WORK_AD', 'CARE_SERVICE', 'SELLER', 'DOCTOR', 'LISTING', 'VEHICLE', 'OFFER', 'MED_ITEM'] as const;
export type PhotoSubject = (typeof PHOTO_SUBJECTS)[number];
export const REVIEW_SUBJECTS = ['WORKER', 'RIDER', 'DOCTOR', 'SELLER', 'LISTING'] as const;
export type ReviewSubject = (typeof REVIEW_SUBJECTS)[number];
/** on every service card */
export interface CardExtras {
  /** C301 — which buttons this person's card has */
  talk?: { chat: boolean; call: boolean };
  /** 600×600 and 300×300; null = no accepted photo */
  photo: { url: string; sm: string } | null;
  /** C312 — YouTube id of an accepted video */
  video?: string | null;
  /** null = nobody has said anything yet */
  rating: { avg: string; count: number } | null;
}
export interface ServicePhoto {
  subject: PhotoSubject;
  subjectId: number;
  url: string;
  sm: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reason: string | null;
}
export interface ServiceVideo {
  subject: PhotoSubject;
  subjectId: number;
  youtubeId: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reason: string | null;
}
export interface OrderReviewTarget {
  type: 'PRODUCT' | 'RIDER';
  id: number;
  name: string;
  nameHi: string | null;
  mine: { rating: number; comment: string | null; waiting: boolean } | null;
}
export interface ServiceReview {
  id: number;
  rating: number;
  comment: string | null;
  what: string | null;
  /** first name only */
  name: string | null;
  createdAt: string;
}
export interface ReviewSummaryView {
  avg: string;
  count: number;
  stars: Record<'1' | '2' | '3' | '4' | '5', number>;
}

export interface WorkAdCard extends CardExtras {
  /** whose reviews these are */
  workerId: number;
  id: number;
  title: string;
  about: string | null;
  priceMode: 'FIXED' | 'TALK';
  price: string | null;
  unit: WorkUnit;
  /** first name only, never a number */
  workerName: string;
  village: string | null;
  jobsDone: number;
  updatedAt: string;
}
/** the worker's own list */
export interface WorkAdMine extends Omit<WorkAdCard, 'workerId' | 'workerName' | 'village' | 'jobsDone' | keyof CardExtras> {
  typeId: number;
  on: boolean;
  hiddenReason: string | null;
}
export interface WorkMine {
  /** kinds he can list under */
  types: WorkType[];
  ads: WorkAdMine[];
  available: boolean;
  /** papers still needed before customers see him */
  missing: KycDocKind[];
  required: KycDocKind[];
}
export interface DealView extends DealListItem {
  note: string | null;
  offerVersion: number;
  offerMine: boolean | null;
  canOffer: boolean;
  canAccept: boolean;
  canPay: boolean;
  canCancel: boolean;
  /** customer, once paid: a ride starts with it, a job ends with it */
  otp?: string;
  extras: DealExtra[];
  /** provider of a paid job: may ask for more money */
  canAskExtra: boolean;
  /** provider: what he gets */
  earning?: string;
  amountPaid: string;
  refunded: string;
  cancelReason: string | null;
  createdAt: string;
}

/** v2 P11a (A44) — why an item is on the customer's own "आपके लिए" row. */
export type ShelfReason = 'DUE' | 'OFTEN' | 'WITH' | 'SEASON';
export interface ShelfView {
  items: ProductCard[];
}
/** Admin: a festival / season whose goods are brought forward between two dates (IST, both included). */
export interface ShelfSeason {
  id: number;
  labelHi: string;
  labelEn: string | null;
  startsOn: string;
  endsOn: string;
  isActive: boolean;
  /** today is inside the dates and it is on */
  live: boolean;
  products: { id: number; name: string; nameHi: string | null }[];
}
export interface ShelfAdminView {
  on: boolean;
  customers: number;
  computedAt: string | null;
  seasons: ShelfSeason[];
}

/** v2 P11b (C167, A45) — a spoken / typed list, read by the server. Nothing goes to the cart before the customer says so. */
export interface ListOption {
  productId: number;
  variantId: number | null;
  offerId: number | null;
  name: string;
  nameHi: string | null;
  /** ready to show, same wording as the card ("5 किलो") */
  pack: string;
  /** price of ONE pack */
  price: MoneyString;
  quantity: number;
  /** no such pack: the nearest one is offered and the screen says so */
  approx: boolean;
  max: number;
  inStock: boolean;
  image: string | null;
  icon: string | null;
  family: string | null;
}
export interface ListLine {
  asked: string;
  /** SURE = already picked · ASK = the customer picks one · NONE = we do not have / did not understand it */
  match: 'SURE' | 'ASK' | 'NONE';
  options: ListOption[];
}
export interface ListParse {
  lines: ListLine[];
}
export interface BulkAddResult {
  cart: CartView;
  failed: { productId: number; reason: string; reasonEn: string }[];
}

/** v2 P11d (A47) — big orders (wedding / puja). */
export type BulkStatus = 'NEW' | 'CONTACTED' | 'QUOTED' | 'PAID' | 'DONE' | 'CANCELLED';
export type BulkOccasion = 'WEDDING' | 'PUJA' | 'PARTY' | 'OTHER';
export interface BulkItemView {
  name: string;
  pack: string | null;
  quantity: number;
  /** one pack; null = not in our shop, staff will price it */
  price: MoneyString | null;
  lineTotal: MoneyString | null;
}
export interface BulkListRow {
  number: string;
  status: BulkStatus;
  occasion: BulkOccasion;
  needDate: string;
  people: number | null;
  village: string | null;
  /** from our own prices, without what we do not carry */
  estTotal: MoneyString;
  finalTotal: MoneyString | null;
  /** paid first; the rest at delivery (P11f) */
  advance: MoneyString | null;
  /** still to come after the advance; '0.00' otherwise */
  due: MoneyString;
  deliveryDate: string | null;
  deliveryTime: string | null;
  createdAt: string;
  late: boolean;
  /** staff lists only */
  customerName?: string | null;
  staffName?: string | null;
}
/** C174 — money goes back the way it came: online → same account, cash/bank → sent by staff, wallet → wallet. */
export interface BulkRefund {
  id: number;
  amount: MoneyString;
  method: 'ONLINE' | 'MANUAL' | 'WALLET';
  status: 'PENDING' | 'SENT' | 'FAILED';
  /** the bank reference staff wrote down */
  reference: string | null;
  at: string;
}
export interface BulkView extends BulkListRow {
  note: string | null;
  /** the newest price list; before the first one, his own list */
  items: BulkItemView[];
  quoteVersion: number;
  deliveryFee: MoneyString;
  discount: MoneyString;
  quoteNote: string | null;
  validUntil: string | null;
  expired: boolean;
  contactHours: number;
  ship: { name: string; village: string | null; line1: string; landmark: string | null };
  payMethod: 'WALLET' | 'ONLINE' | 'MANUAL' | null;
  balanceMethod: 'WALLET' | 'ONLINE' | 'MANUAL' | null;
  amountPaid: MoneyString;
  refunded: MoneyString;
  refunds: BulkRefund[];
  cancelReason: string | null;
  /** what he can pay now, and how much */
  payPart: 'ADVANCE' | 'BALANCE' | null;
  payAmount: MoneyString | null;
  canPay: boolean;
  onlineOpen: boolean;
  canCancel: boolean;
}
export interface BulkAdminView extends BulkView {
  asked: BulkItemView[];
  customerId: number;
  payReference: string | null;
  balanceReference: string | null;
  lat: string | null;
  lng: string | null;
}

/** v2 P11e (A46) — a photo of a written list, answered by customer care. */
export interface ListPhotoView {
  id: number;
  status: 'NEW' | 'READY' | 'CLOSED';
  bulk: boolean;
  /** what customer care read off it */
  text: string | null;
  /** why it could not be read */
  reason: string | null;
  createdAt: string;
  /** ten-minute link for this viewer; null once the picture is deleted */
  photoUrl: string | null;
  /** staff only */
  userId?: number;
  userName?: string | null;
}
