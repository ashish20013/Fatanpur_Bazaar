# API_DOCUMENTATION.md
**Fatanpur Bazaar API** (NestJS) · v3.0 · Base: `https://api.fatanpurbazaar.com/v1`

Ye document backend ka **contract** hai — website, mobile app aur tests teeno isi se bandhe hain.
Types `packages/shared-types` se aate hain, taaki teeno jagah ek hi definition rahe.

---

## 1. Conventions

### Response envelope
```jsonc
// Success
{ "ok": true, "data": { ... }, "meta": { "page": 1, "perPage": 24, "total": 143 } }
// Error
{ "ok": false, "error": { "code": "ORDER_STOCK_OUT",
                          "message": "आलू का स्टॉक खत्म हो गया",
                          "field": "items[0].quantity",
                          "ref": "a3f9c1" } }
```
`message` **Hindi me** hai (seedha UI me dikhane layak). `code` machine ke liye. `ref` log se milane ke liye.

### Auth
```
Authorization: Bearer <access_token>          # 15 min
Cookie: fb_rt=<refresh_token>                 # httpOnly, 30 din (web)
X-Device-Id: <uuid>                           # mobile
X-Idempotency-Key: <uuid>                     # order create pe zaroori
```

### Status codes
`200` ok · `201` bana · `400` galat input · `401` login chahiye · `403` haq nahi ·
`404` nahi mila / **aapka nahi hai** · `409` conflict (invalid state transition) ·
`422` business rule fail · `429` rate limit · `500` server

⚠️ Dusre user ka resource maangne pe **404** (403 nahi) — warna ID exist karna leak hota hai.

### Pagination
`?page=1&perPage=24` (max 100). Response me `meta.total`, `meta.hasMore`.

---

## 2. Auth — `/auth`

| Method | Path | Auth | Kya |
|---|---|---|---|
| POST | `/auth/otp/send` | public | OTP bhejo |
| POST | `/auth/otp/verify` | public | OTP verify + login/register |
| POST | `/auth/mail/send` | public | `{email}` → code by email (C305); 404 while `mail_login` is off |
| POST | `/auth/mail/verify` | public | `{email, otp, referralCode?}` → same answer as `/otp/verify` |
| POST | `/auth/link/mail/send` · `/verify` | user | add or replace the email that opens my account; DELETE `/auth/link/mail` removes it (409 without a number) |
| POST | `/auth/link/phone/send` · `/verify` | user | add a number. `{switched: false, phone}` or `{switched: true, accessToken, …}`: the number had an account and this login is now in it |
| POST | `/auth/refresh` | refresh cookie | Naya access token (rotating) |
| POST | `/auth/logout` | user | Ye session revoke |
| POST | `/auth/logout-all` | user | Saare devices |
| GET | `/auth/me` | user | `{id, name, phone, role, permissions[]}` |
| GET | `/auth/sessions` | user | Apne active devices |
| DELETE | `/auth/sessions/:id` | user | Ek device logout |

```jsonc
// POST /auth/otp/send   { "phone": "9876543210", "purpose": "LOGIN" }
{ "ok": true, "data": { "sent": true, "expiresIn": 300, "resendAfter": 60,
                        "isRegistered": true } }
// ⚠️ isRegistered hamesha true bhejo agar enumeration ka darr ho —
//    ya dono case me identical response. Yahan hum identical response dete hain.

// POST /auth/otp/verify { "phone": "9876543210", "otp": "483920",
//                         "name": "Ram", "referralCode": "ABC12345" }
{ "ok": true, "data": {
    "user": { "id": 42, "name": "Ram", "role": "CUSTOMER" },
    "accessToken": "eyJ...", "expiresIn": 900,
    "redirect": "/mera", "isNewUser": true } }
```
🔒 **`role` request me bheja jaye to chup-chaap gir jaata hai. Public registration hamesha CUSTOMER.**

Errors: `OTP_INVALID` (kitne attempts bache) · `OTP_EXPIRED` · `OTP_TOO_MANY` ·
`ACCOUNT_DISABLED` · `RATE_LIMITED` (`Retry-After` header ke saath)

---

## 3. Catalog — `/catalog` (public, cached)

| Method | Path | Kya |
|---|---|---|
| GET | `/catalog/home` | Homepage sections ek call me (banners, verticals, featured, popular) |
| GET | `/catalog/categories` | Category tree (enabled verticals only) |
| GET | `/catalog/products` | `?category&vertical&type&q&sort&page` |
| GET | `/catalog/products/:slug` | Product detail + supplier naam + related |
| GET | `/catalog/services` | `?category` — item_type=SERVICE |
| GET | `/catalog/services/:slug/slots?date=` | Available booking slots |
| GET | `/catalog/search?q=` | Synonym expansion + fulltext + LIKE fallback |
| GET | `/catalog/search/suggest?q=` | Max 8, 60 s cache |
| GET | `/catalog/areas` | Service villages + ETA |

```jsonc
// GET /catalog/products/aloo-1kg
{ "ok": true, "data": {
  "id": 12, "name": "Aloo", "nameHi": "आलू", "slug": "aloo-1kg",
  "itemType": "PRODUCT", "unit": "kg", "unitValue": 1,
  "price": "25.00", "mrp": "30.00", "discountPercent": 17,
  "inStock": true, "stockQty": 48, "maxQtyPerOrder": 20, "isWeighted": true,
  "prescriptionRequired": false,
  "supplier": { "name": "Sharma Kirana", "village": "Fatanpur Bazaar" },  // ← neeche dikhta hai
  "images": [{ "url": "...", "urlSm": "...", "width": 600, "height": 600, "alt": "आलू" }],
  "rating": { "avg": "4.30", "count": 12 },
  "seo": { "title": "...", "description": "...", "canonical": "..." }
} }
```
⚠️ Out-of-stock product ka page **200 hi rahega** (`inStock:false`), 404 nahi —
warna stock 0 hote hi Google index churn hota hai.

---

## 4. Cart — `/cart` (server-side)

| Method | Path | Auth |
|---|---|---|
| GET | `/cart` | user ya `X-Guest-Key` |
| POST | `/cart/items` | `{productId, quantity, slotDate?, slotStart?}` |
| POST | `/cart/items/bulk` | `{items:[{productId, quantity, variantId?, offerId?}]}` max 40 → `{cart, failed[{productId, reason, reasonEn}]}` (P11b) |
| POST | `/shopping/parse` | `{text}` ≤1000 → `{lines[{asked, match: SURE/ASK/NONE, options[]}]}`; public, 40/10 min; flag `list_shopping` band → 404 (P11b) |
| POST | `/bulk-requests` | `{occasion, needDate, people?, addressId, note?, items[{productId, variantId?, quantity}], others[{name, quantity}]}` → `BulkView`; flag `bulk_order` (P11d) |
| GET | `/bulk-requests/mine`, `/bulk-requests/:no` | apne hi; dusre ka 404 |
| POST | `/bulk-requests/:no/pay` · `/check` · `/cancel` | pay `{method: WALLET/ONLINE, version}`; purana version → 409 |
| GET | `/admin/bulk-requests?status`, `/:no` | `bulk.manage` |
| POST/PUT | `/admin/bulk-requests/:no/contacted` · `quote` (PUT) · `delivery` (PUT) · `done` · `cancel` | `bulk.manage`; paid ko cancel → `payments.refund` bhi |
| POST | `/admin/bulk-requests/:no/paid-by-hand` · `/refund` | + `payments.verify` · + `payments.refund` |
| — | badlav P11f | `/bulk-requests/:no/pay` aur `/admin/bulk-requests/:no/paid-by-hand` me `part: ADVANCE\|BALANCE` zaroori · quote me `advance?` (khaali = panel ka %) · view me `advance, due, payPart, payAmount, balanceMethod` · `done` par baaki ho to 422 · `POST /orders` ka `expected {total, wallet, voice?}` ab dono client har order me bhejte hain; rakam badli → 422 |
| POST | `/list-photos` | multipart `photo` (≤8 MB), `bulk=1?` → `ListPhotoView`; flag `list_photo`; login; 10/din, max 3 NEW (P11e) |
| GET | `/list-photos/mine` · `/list-photos/:id` | apni hi (dusre ki 404); `text` = customer care ne jo padha |
| GET | `/files/lists/:token` | 10 min, usi login ka link; staff ka dekhna audit |
| GET | `/admin/list-photos?status=NEW\|READY\|CLOSED` | `support.manage` |
| POST | `/admin/list-photos/:id/reply` `{text}` · `/close` `{reason}` | ek hi baar (dusri baar 409); grahak ko notification |
| POST | `/orders` | + `expected? {total, wallet}` — bolkar "हाँ" wale COD order ki rakam; badli ho to 422, order nahi (P11c) |
| PATCH | `/cart/items/:id` | `{quantity}` |
| DELETE | `/cart/items/:id` | |
| DELETE | `/cart` | khaali karo |
| POST | `/cart/merge` | login ke baad guest cart merge |

```jsonc
// GET /cart
{ "ok": true, "data": {
  "items": [{ "id": 8, "productId": 12, "name": "आलू", "unit": "1 kg",
              "price": "25.00", "quantity": 2, "lineTotal": "50.00",
              "issues": [] }],
  "itemsTotal": "50.00", "itemCount": 2,
  "needsPrescription": false,
  "warnings": [{ "code": "PRICE_CHANGED", "productId": 12,
                 "message": "आलू का दाम ₹23 से ₹25 हो गया" }]
} }
```
Har GET pe server dobara validate karta hai: price, stock, availability, vertical enabled.

---

## 5. Orders — `/orders`

| Method | Path | Auth |
|---|---|---|
| POST | `/orders/quote` | user — server hi paisa ginta hai |
| POST | `/orders` | user + `X-Idempotency-Key` |
| GET | `/orders` | user (apne) |
| GET | `/orders/:orderNumber` | user (ownership) |
| GET | `/orders/:orderNumber/track` | user (ownership) — REST fallback |
| POST | `/orders/:orderNumber/cancel` | user (sirf PENDING_PAYMENT/CONFIRMED) |
| GET | `/orders/:orderNumber/bill` | user — print-friendly |
| POST | `/orders/:orderNumber/review` | user (DELIVERED ke baad) |
| POST | `/orders/:orderNumber/reorder` | user — cart me bhar do |

```jsonc
// POST /orders/quote
// { "addressId": 3, "items": [{"productId":12,"quantity":2}],
//   "couponCode": "NAYA50", "useWallet": true, "paymentMethod": "COD" }
{ "ok": true, "data": {
  "itemsTotal": "50.00", "deliveryFee": "20.00", "discount": "0.00",
  "walletUsed": "10.00", "grandTotal": "60.00",
  "etaMinutes": 45, "needsPrescription": false,
  "breakdown": [...], "warnings": [] } }

// POST /orders   (X-Idempotency-Key: 550e8400-...)
{ "ok": true, "data": {
  "orderNumber": "FB-20260908-0007", "status": "CONFIRMED",
  "grandTotal": "60.00", "paymentMethod": "COD",
  "upi": null,        // UPI ho to: { intentUrl, qrUrl, vpa, amount }
  "etaMinutes": 45, "redirect": "/mera/order/FB-20260908-0007" } }
```

Errors: `OUT_OF_SERVICE_AREA` · `MIN_ORDER_NOT_MET` · `STOCK_INSUFFICIENT` ·
`PRESCRIPTION_REQUIRED` · `COD_LIMIT_EXCEEDED` · `DUPLICATE_REQUEST` (idempotency)

---

## 6. Payments — `/payments`

| Method | Path | Auth |
|---|---|---|
| GET | `/payments/upi-details/:orderNumber` | user — intent URL + QR |
| POST | `/payments/upi/claim` | user — `{orderNumber, utr, screenshot?}` |
| POST | `/payments/:id/verify` | **`payments.verify` (ADMIN)** |
| POST | `/payments/:id/reject` | `payments.verify` |
| POST | `/payments/:id/refund` | `payments.refund` |
| POST | `/webhooks/payment/:driver` | public + HMAC (gateway ke liye, abhi OFF) |

```jsonc
// GET /payments/upi-details/FB-20260908-0007
{ "ok": true, "data": {
  "vpa": "fatanpurbazaar@hdfcbank", "payeeName": "Fatanpur Bazaar",
  "amount": "60.00",
  "intentUrl": "upi://pay?pa=...&pn=...&am=60.00&cu=INR&tn=FB-20260908-0007",
  "qrUrl": "/v1/payments/upi-qr/FB-20260908-0007.png",
  "instructions": "भुगतान के बाद UTR नंबर डालें" } }
```
🔒 Client kabhi `paid: true` nahi bhej sakta. Status server hi set karta hai.

---

## 7. Delivery — `/delivery` (DELIVERY_BOY)

| Method | Path | Kya |
|---|---|---|
| GET | `/delivery/assignments` | Apne active + offered |
| GET | `/delivery/assignments/:id/maps` | P5b: `{pickups[], drop, approach, route{kind ROAD/STRAIGHT, straightM, roadM, durationS, line[[lng,lat]]}}` — sirf apna active assignment (warna 403/409); coordinates DB strings |
| POST | `/delivery/assignments/:id/accept` | |
| POST | `/delivery/assignments/:id/reject` | `{reason}` — order wapas pool me |
| POST | `/delivery/assignments/:id/pickup` | |
| POST | `/delivery/assignments/:id/complete` | `{otp}` — **OTP verify hone pe hi DELIVERED** |
| POST | `/delivery/assignments/:id/fail` | `{reason}` |
| POST | `/delivery/duty` | `{available: true/false}` |
| GET | `/delivery/history` | |
| GET | `/delivery/earnings` | Wallet + cod_in_hand |

```jsonc
// POST /delivery/assignments/91/complete  { "otp": "4321" }
// galat OTP:
{ "ok": false, "error": { "code": "DELIVERY_OTP_INVALID",
    "message": "OTP गलत है। ग्राहक से ऑर्डर पेज का 4 अंक का कोड पूछें। 2 कोशिश बची हैं।" } }
// 3 galat attempt: 429 + admin alert
```

---

## 8. Admin — `/admin` (ADMIN + per-route permission)

| Method | Path | Permission |
|---|---|---|
| GET | `/admin/dashboard` | `reports.view` |
| GET | `/admin/orders` | `orders.view_all` |
| PATCH | `/admin/orders/:no/status` | `orders.update_status` |
| POST | `/admin/orders/:no/adjust` | `orders.adjust` |
| POST | `/admin/orders/:no/assign` | `delivery.assign` |
| GET/POST/PATCH/DELETE | `/admin/products` | `products.manage` |
| PATCH | `/admin/products/:id/price` | `products.price_change` |
| PATCH | `/admin/products/:id/stock` | `inventory.manage` |
| GET/POST | `/admin/suppliers` | `suppliers.manage` |
| GET | `/admin/customers` | `customers.view` |
| **POST** | **`/admin/staff`** | **`staff.create`** ⚠️ |
| PATCH | `/admin/staff/:id/disable` | `staff.manage` |
| PATCH | `/admin/staff/:id/role` | ADMIN only |
| PUT | `/admin/staff/:id/permissions` | `permissions.manage` |
| GET | `/admin/payments/pending` | `payments.view` |
| POST | `/admin/cod/settle` | `delivery.settle_cod` |
| GET | `/admin/prescriptions` | `prescriptions.review` |
| GET/PUT | `/admin/settings` | `settings.manage` |
| GET | `/admin/audit-logs` | `audit.view` — filters: `from`,`to` (IST date, inclusive), `phone` (last 4+ digits), `role`, `action` (prefix), `entity`, `entityId` |
| GET | `/admin/activity-logs` | **GLOBAL admin only** (not a grantable permission) — every write request by anyone. Filters: `from`,`to`, `phone`, `role` (incl. `GLOBAL_ADMIN`), `method`, `route` (substring), `status` = `2xx`\|`4xx`\|`5xx` |
| GET | `/admin/reports/*` | `reports.view` |

```jsonc
// POST /admin/staff
// { "phone": "9876543211", "name": "Rahul", "role": "DELIVERY_BOY",
//   "employeeCode": "EMP-003", "vehicleType": "BIKE",
//   "permissions": ["orders.view"] }
{ "ok": true, "data": { "id": 55, "role": "DELIVERY_BOY", "employeeCode": "EMP-003" } }
```
🔒 Ye **ekmatra** rasta hai staff banane ka. `role: "ADMIN"` ke liye
`settings.allow_admin_creation` bhi ON hona chahiye (default OFF).


### Text overrides (v2 P2.4 — A32 / C32)

| Method | Path | Kaun | Kya |
|---|---|---|---|
| GET | `/content/i18n` | public | `{ v, items: [{ key, lang, text }] }` — owner ke badle shabd; web + app apne shabdkosh par lagate hain. Cache 60 s; save par turant saaf |
| GET | `/admin/texts?q=&page=` | **sirf GLOBAL_ADMIN** (baaki 403) | har allow-listed line: `{ key, hi, en, overrideHi, overrideEn }`, badle hue pehle, 50/page |
| PUT | `/admin/texts/:key/:lang` | sirf GLOBAL_ADMIN | body `{ text }` — 1–500 chars, plain text (`<` `>` aur control char = 400). Anjaan key = 404. Audit `text_override.set` |
| DELETE | `/admin/texts/:key/:lang` | sirf GLOBAL_ADMIN | default par wapas (row delete). Audit `text_override.reset` |

Allowlist = `apps/api/src/modules/content/i18n-keys.ts` (generated: `npm run build:i18n-keys -w apps/web`).
Sirf saade (string) shabd; jis line me value aati hai (`{m} मीटर`) wo abhi nahi badalti.

---

## 9. Baaki

| Group | Endpoints |
|---|---|
| Users | `GET/PATCH /users/me` · `GET/POST/PATCH/DELETE /users/me/addresses` · `GET /users/me/wallet` · `GET /users/me/notifications` |
| Prescriptions | `POST /prescriptions` (upload) · `GET /files/rx/:token` (signed) · `POST /prescriptions/:id/review` |
| Services | `GET /services/bookings` · `POST /services/bookings/:id/reschedule` · `POST /services/bookings/:id/complete` |
| Notifications | `POST /notifications/device-token` (FCM) · `POST /notifications/web-push` · `PATCH /notifications/:id/read` |
| Content | `GET /content/pages/:slug` · `GET /content/faqs` · `GET /content/blog` · `POST /content/contact` |
| System | `GET /health` · `GET /version` |

```jsonc
// GET /health   (UptimeRobot isi ko hit karega)
{ "ok": true, "data": {
  "status": "up", "db": "up", "uptimeSec": 84213,
  "rssMb": 103, "activeSockets": 4, "socketTransport": "websocket",
  "version": "1.0.0", "commit": "a3f9c1d" } }
```

---

### Delivery slots (P5a)

- Quote/order body: `slotId?` (omit = default). Quote returns `slots: { selectedId, options: [{ id, labelHi, labelEn, maxMinutes, fee|null, isDefault }] } | null`;
  a slot not allowed for this cart/village → 422 `SLOT_UNAVAILABLE`. A slot `fee` replaces the area delivery fee (null = normal fee).
- Order detail: `slotLabel`, `promisedBy` ("YYYY-MM-DD HH:mm" IST).
- Admin (service_area.manage): `GET /admin/slots` → `{ sets: [{ id, code, nameHi, nameEn, isDefault, slots[] }], categories[] }` ·
  `POST /admin/slots { slotSetId, labelHi, labelEn, minMinutes, maxMinutes, fee|null, isDefault, isActive, requiresAdmin, sortOrder }` ·
  `PATCH /admin/slots/:id` (any of these) · `PATCH /admin/categories/:id/slot-set { slotSetId|null }`.

### Reports: sales analytics + finance (P4b)

- `GET /admin/reports/breakdown?by=product|seller|village|rider|customer|hour|day&from=YYYY-MM-DD&to=YYYY-MM-DD` (reports.view; `customer` also customers.view)
  → `{ rows: [{ key, label, orders, qty, amount, extra? }], totals: { orders, amount } }`. Delivered/completed orders only. Default last 30 days; max 366; bad → 400.
- `GET /admin/reports/finance?from&to` (payments.view) → `{ collected[], refunds[], pending{upiToVerify, refundQueue, codNotMarked, onlineUnpaid}, sales{…}, wallet[], byDay[] }`.
- `GET /admin/reports/export?kind=sales-<by>|finance-daily&from&to` → `text/csv` download (UTF-8 BOM), audited, 60/hour.

### Online payment — Cashfree (P4a)

- `GET /payments/methods` (public) → `{ upi, gateway, gatewayOptions: ["upi","cc","dc","nb","app"] }`. Quote also returns `online`.
- `POST /orders { paymentMethod: "GATEWAY" }` → order `PENDING_PAYMENT`; 422 `PAYMENT_METHOD_UNAVAILABLE` when the gateway is off / no keys / no option on.
  `paymentMethod: "UPI"` (old UTR flow) → 422 once Cashfree is live in PROD (unless `upi_direct_keep_after_live`).
- `POST /payments/gateway/session/:orderNumber?client=web|app` → `{ paymentSessionId, mode, amount }` (amount from the order). Web/app then open `/pay/s?sid=…&m=t|p&o=…`.
- `POST /payments/gateway/check/:orderNumber` (own order, 30/hour) → `{ paymentStatus, gateway: SUCCESS|PENDING|FAILED|NONE|SKIPPED }` — asks Cashfree.
- `POST /webhooks/payment/cashfree` — headers `x-webhook-timestamp` (ms), `x-webhook-signature` = Base64(HMAC-SHA256(timestamp + raw body, client secret)); bad/old → 400; repeats ignored.
- Admin: `POST /admin/payments/gateway-check/:orderNumber` (payments.verify) · `POST /payments/:id/refund { method: "GATEWAY", amount? }` (≤ held).
- Settings: `pay_opt_upi|card|netbanking|wallet`, `cashfree_api_version`, `upi_direct_keep_after_live` (+ existing `gateway_enabled`, `cashfree_*`).

### Shops and testimonials (P3d)

- `GET /catalog/shops` → `ShopCard[]` `{ slug, name, nameHi, village, villageHi, isDefault, ratingAvg, ratingCount, itemCount }` (no address/phone/id).
- `GET /catalog/shops/:slug` → one `ShopCard`; paused/archived/empty shop → 404.
- `GET /catalog/products?shop=<slug>` — that shop's goods; each card carries that shop's `price`, `offerId` (null for the default shop) and `seller`. Unknown shop → 404.
- `GET /content/testimonials` → `[{ id, name, village, textHi, textEn, rating }]` (max 6; `[]` when `testimonials_enabled` is off).
- Admin (content.manage): `GET /admin/content/testimonials` · `POST { name, village?, textHi, textEn?, rating?, isActive?, sortOrder? }` · `PATCH /:id` (any of these; `isActive:false` = remove).
- Settings: `shop_strip_enabled`, `testimonials_enabled` (public bool); social links `social_facebook_url/instagram/youtube` (https).

### Product photos and shop video (P3c)

- `POST /admin/products/:id/images` (multipart `file`, `alt?`) → `{ url (…-600.webp), urlSm (…-300.webp), width: 600, height: 600 }`.
  Server makes 600×600 WebP ≤ ~20 KB + 300×300 ≤ 8 KB, EXIF removed. More photos than `product_images_max` (default 1, max 6) → 422.
- Product page `video: { youtubeId, sellerName } | null` — only the 11-character id; the client builds the YouTube / youtube-nocookie URL.
- Settings: `product_images_max` (int 1–6, Global Admin only), `seller_video_enabled` (bool).

### Reviews and listing filters (P3b-2)

- `GET /catalog/products/:id/reviews?page=&perPage=` → `[{ rating, comment, createdAt, name }]` + `meta` (name = first name only).
- `GET /catalog/products/:id/reviews/summary` → `{ avg: "4.4", count, stars: { "1".."5": n } }`.
- `GET /catalog/products?…&maxPrice=50&minRating=4` — both optional; bad values → 400.


### Packs / sizes and enquiries (P3b — A36, MASTER §6)

- Card: `variantCount`, `buyEnabled`. Product page: `variants: VariantView[]` (base first: `variantId` null, `displayUnit`, best seller's `price/offerId/seller`), `offers[].variantId`.
- `GET /catalog/products/:id/variants` — the packs with their best seller.
- `POST /cart/items { productId, quantity, offerId?, variantId? }` · quote/order `items[].variantId?` — one line per product + pack. Off pack → 422 / cart warning "दूसरा पैक चुनें".
- Buying off (`buyEnabled:false`) → cart/order 422; cart warning "पूछताछ करें".
- Order items: `variantLabel`.
- `PATCH /admin/products/:id/base-pack { labelHi?, labelEn?, unit?, unitValue?, price?, stockQty? }` — the base pack (C307); `products.manage`, a changed price also `products.price_change`, a changed stock also `inventory.manage`. Two active packs of one size need different names: 422 `BUSINESS_RULE`, field `labelHi`.
- Admin: `GET/POST /admin/products/:id/variants` · `PATCH /admin/variants/:id { price?, stockQty?, isActive?, … }` (price → `products.price_change`) ·
  `PATCH /admin/products/:id/rules { codEnabled?, buyEnabled?, etaMinutes?, openTime?, closeTime? }` · offers take `variantId`.
- Enquiries: `POST /enquiries { productId?, name?, village?, message }` (login, 5/hour) · `GET /admin/enquiries?status=` · `PATCH /admin/enquiries/:id { status?, staffNote? }` (`customers.view`).


### Sellers and offers (P3a — A33–A35)

Customer (no change for a product with only the default seller):
- `GET /catalog/products…`, home, search — card adds `offerId` (null = default seller), `seller` (set only when another shop is best), `otherSellers` (count).
- `GET /catalog/products/:slug` — also `offers: OfferView[]` (best first: seller, price, inStock, stockQty, codEnabled, rating, isBest).
- `POST /cart/items { productId, quantity, offerId? }` — cart line remembers the shop; `GET /cart` items carry `offerId`, `seller`.
- `POST /orders/quote`, `POST /orders` — `items[].offerId?` (null/absent = default seller). Removed offer / paused shop → 422 `PRODUCT_UNAVAILABLE`; shop without COD → COD 422.
- Order detail items: `sellerName`. Rider list items: `shop`.

Admin (`products.view` read, `products.manage` write, `products.price_change` for a seller price):
- `GET /admin/sellers?q=&status=` · `GET /admin/sellers/:id` · `POST /admin/sellers` · `PATCH /admin/sellers/:id` (`status` PAUSED/ARCHIVED needs `reason`; default seller → 422)
- `GET /admin/offers` (PENDING queue) · `GET /admin/products/:id/offers` · `POST /admin/products/:id/offers { sellerId, price, stockQty, codEnabled?, buyEnabled?, videoUrl? }` → PENDING
- `PATCH /admin/offers/:id` (price change → back to PENDING) · `POST /admin/offers/:id/approve|reject|remove { reason? }` (reason required for reject/remove)
- `PUT /admin/products/:id/pin { sellerId | null }` — all audited (`seller.*`, `offer.*`, `product.pin_seller`).


### Settings control plane (P2.6 — MASTER §5)

| Method | Path | Auth | Kya |
|---|---|---|---|
| GET | `/admin/settings` | ADMIN + settings.manage | rows (secret = dots + `isSet`, `locked` = .env/system) — naam/help registry (`@fb/shared-types` `SETTINGS_REGISTRY`) se |
| PUT | `/admin/settings` | wahi | `{changes:{key:value}, confirm?:boolean}` — owner-only key par non-owner 403; risky key bina `confirm:true` = 409 `CONFIRM_REQUIRED` (`data.keys`); galat maan 422 |
| GET | `/admin/settings/integrations` | wahi | `[{key: otp/cashfree/fcm/webpush/maps/smtp/turn/settings_key, status: ON/OFF/SET/NOT_SET, source: panel/env/none, detail}]` — kabhi key nahi |
| GET | `/notifications/vapid-public-key` | public | panel ki key pehle, phir .env |

Public `/content/settings`: `support_phone` sirf jab `show_support_phone=1`. Order detail / tracking / rider assignments me
`rider.phone` / `customer.phone` = `null` jab `share_phone_rider_customer=0`.

### Location (P2.5b — A52, MASTER §11)

| Method | Path | Auth | Kya |
|---|---|---|---|
| POST | `/location/fixes` | login (60/h) | DEVICE_FIX `{lat, lng, accuracyM, capturedAt(ms), platform, purpose?}` → `{usable:true, fixId}` ya `{usable:false, reason: TOO_INACCURATE/STALE/INVALID/OUTSIDE_INDIA}` (kharab reading save nahi) |
| POST | `/location/google-link` | login (30/h) | `{url}` → `{lat, lng}`. Sirf Google Maps ka https link (chhota `maps.app.goo.gl` bhi); doosra link / bina jagah wala link 422, India ke bahar 400 (C188) |
| POST/PUT | `/users/me/addresses[/:id]` | login | naya `pin: {lat, lng, deviceFixId?}` — source server tay kare; India ke bahar 400 `field:pin`. Purana `lat/lng/accuracyM` abhi bhi chalta hai (LEGACY) |
| POST | `/orders` (+ quote) | login | naya `locationConfirmed` — pin wale pate par `false` = 422; na bheje = purana app (chalne do) |
| GET/PUT | `/admin/store-location` | ADMIN/SUPERVISOR + service_area.manage | dukaan pin `{lat, lng}` — kisi chalu zone ke andar hi; audit |
| GET/POST | `/admin/approach-points` | wahi | list (`?status=`) / naya `{ownerType, ownerId, lat, lng, note?}` (UNVERIFIED) |
| PATCH | `/admin/approach-points/:id` | wahi | `{status: VERIFIED/REJECTED, note?}` (audit) |
| GET | `/admin/locations/review` | wahi | bina pushti (LEGACY/purane) ya zone ke bahar wale pin (paged) |

Address view me naya `pinSource`, `pinConfirmedAt`. Zone save/preview: `polygon` = Polygon **ya** MultiPolygon (holes ke saath);
galat par 422 `data.code` (OPEN_RING, SWAPPED, SELF_INTERSECT, FEW_POINTS, HOLE_OUTSIDE, OUTSIDE_INDIA, …) + `data.where {polygon, ring, position}`.

### Area / payment rules (P2.5a — A30/A31/A53)

| Method | Path | Auth | Kya |
|---|---|---|---|
| PATCH | `/admin/villages/:id` | ADMIN + villages.manage | ab `ruleEtaMinutes`, `ruleMinOrder`, `ruleDeliveryFee`, `ruleCodEnabled` bhi (null = upar se) |
| GET/POST | `/admin/villages/:id/localities` | ADMIN + villages.manage | ilake list / naya (naam hi/en + wahi rule fields) |
| PATCH | `/admin/villages/:id/localities/:lid` | ADMIN + villages.manage | ilaka badlo / band |
| GET/POST | `/admin/cod-windows` | ADMIN + settings.manage | COD-band khand `{start:"HH:MM", end, daysMask?, isActive?, labelHi?, labelEn?}` |
| PATCH/DELETE | `/admin/cod-windows/:id` | ADMIN + settings.manage | badlo / hatao (audit) |
| PATCH | `/admin/categories/:id/rules` | categories.manage | `{codEnabled, etaMinutes, openTime, closeTime}` (time joda me) |
| PATCH | `/admin/products/:id/rules` | products.manage | wahi, product par |

Quote response me naya: `cod: {allowed, code, reasonHi, reasonEn, until}` aur `closedItems: [{productId, opensAt}]`.
COD mana ho aur `paymentMethod:"COD"` → `422 BUSINESS_RULE` (wajah ke saath). Product card me `hours` (ya null).
Village picker option me `minOrder`, serviceability me `codEnabled`.

### Service area (6 km boundary — algorithm A8)

| Method | Path | Auth | Kya |
|---|---|---|---|
| GET | `/service-area` | public | Served villages + zone summary (homepage strip) |
| POST | `/service-area/check` | public | `{villageId?, lat?, lng?, accuracyM?}` → `{serviceable, method, zone, etaMinutes, deliveryFee, distanceKm, servedAreas[]}` |
| POST | `/service-area/request` | public + rate limit 5/day per IP | Bahar wale ka lead capture |
| GET | `/admin/service-area/zones` | `service_area.manage` | Zones list |
| PUT | `/admin/service-area/zones/:id` | `service_area.manage` | Zone save (validate + audit) |
| GET | `/admin/service-area/requests` | `service_area.view` | Expansion list (GROUP BY village) |

```jsonc
// POST /service-area/check  { "lat": 25.812, "lng": 82.041, "accuracyM": 30 }
{ "ok": false, "error": {
    "code": "OUT_OF_SERVICE_AREA",
    "message": "माफ़ करें — अभी हम इस क्षेत्र तक डिलीवरी नहीं करते",
    "data": { "distanceKm": 8.4, "nearestServedKm": 2.1, "canRequest": true,
              "servedAreas": ["फतनपुर बाज़ार", "रानीगंज", "..."] } } }
```
⚠️ Village list hamesha GPS se upar hai — detail `COWORK-BUILD-PROMPT.md` A8.3 me.

---

## 10. Socket.IO

```
URL   wss://api.fatanpurbazaar.com   path: /socket
Auth  io(url, { path:'/socket', auth: { token: accessToken },
                transports: ['websocket','polling'] })
```

**Server → client**
| Event | Payload | Kisko |
|---|---|---|
| `tracking.snapshot` | poora current state | reconnect pe |
| `order.status.updated` | `{orderNumber, status, labelHi, at}` | order room |
| `delivery.assigned` | `{orderNumber, rider:{name,phone}, otp}` | customer room only |
| `delivery.started` | `{orderNumber, at}` | order room |
| `delivery.location.updated` | `{orderNumber, lat, lng, at, isStale}` | order room + ops |
| `delivery.completed` | `{orderNumber, at}` | order room |
| `order.cancelled` | `{orderNumber, reason}` | order room |
| `ops.order.new` | `{orderNumber, total, village}` | `ops:orders` (staff) |

**Client → server** — sirf ek:
| Event | Kaun | Payload |
|---|---|---|
| `delivery.location` | DELIVERY_BOY | `{assignmentId, lat, lng, accuracy, speed, ts}` |

⚠️ Client `join` nahi maang sakta — rooms server assign karta hai.
Detail: `LIVE_TRACKING.md` §4.

---

## 11. Error code catalogue

| Code | HTTP | Hindi message |
|---|---|---|
| `UNAUTHENTICATED` | 401 | लॉगिन करें |
| `FORBIDDEN` | 403 | आपके पास इसकी अनुमति नहीं है |
| `NOT_FOUND` | 404 | नहीं मिला |
| `VALIDATION_FAILED` | 400 | (field-wise) |
| `RATE_LIMITED` | 429 | बहुत ज़्यादा कोशिश — {n} मिनट बाद |
| `OTP_INVALID` | 400 | OTP गलत है। {n} कोशिश बची हैं। |
| `OTP_EXPIRED` | 400 | OTP की समय सीमा खत्म |
| `ACCOUNT_DISABLED` | 403 | खाता बंद है — सहायता से संपर्क करें |
| `OUT_OF_SERVICE_AREA` | 422 | माफ़ करें — अभी हम {area} तक डिलीवरी नहीं करते |
| `MIN_ORDER_NOT_MET` | 422 | कम से कम ₹{n} का ऑर्डर करें |
| `STOCK_INSUFFICIENT` | 422 | {item} का सिर्फ {n} स्टॉक है |
| `PRESCRIPTION_REQUIRED` | 422 | पर्ची अपलोड करें |
| `PRESCRIPTION_PENDING` | 409 | पर्ची की जाँच बाकी है |
| `COD_LIMIT_EXCEEDED` | 422 | पहले ऑर्डर पर ₹{n} तक ही कैश ऑन डिलीवरी |
| `PAYMENT_NOT_VERIFIED` | 409 | भुगतान की पुष्टि बाकी है |
| `INVALID_STATE_TRANSITION` | 409 | {from} से {to} नहीं हो सकता |
| `DELIVERY_OTP_INVALID` | 400 | OTP गलत है। {n} कोशिश बची हैं। |
| `DUPLICATE_REQUEST` | 409 | यह ऑर्डर पहले ही बन चुका है |
| `SLOT_UNAVAILABLE` | 422 | यह समय उपलब्ध नहीं — दूसरा चुनें |
| `INTERNAL` | 500 | कुछ गड़बड़ हो गई। दोबारा कोशिश करें। |


## v2 P5d — Plans (weekly / monthly)
| Method | Path | Notes |
|---|---|---|
| GET | `/plans` | Public, feature `plans` (else 404). `PlanView[]` with `options[{everyDays, deliveries, total}]` |
| POST | `/plans/:id/subscribe` | `{addressId, slot: MORNING/EVENING, everyDays, startDate?}` → `SubscriptionView` (PENDING_PAYMENT) |
| GET | `/users/me/plans` · `/users/me/plans/:subNo` | Own plans only (else 404) |
| POST | `/users/me/plans/:subNo/pay?client=web/app` | Cashfree session for the plan total (422 when online payment is off) |
| POST | `/users/me/plans/:subNo/check` | Asks the gateway; never trusts the client |
| POST | `/users/me/plans/:subNo/cancel` | `{reason}` — no new order after this; rest → refund queue |
| GET/POST/PATCH | `/admin/plans` (`products.manage`) | Plan + items (`{nameHi, period, days, isActive, items[{productId, quantity}]}`) |
| GET | `/admin/subscriptions?status=&refund=1` (`orders.view_all`) | Paged; customer name + village (no phone) |
| POST | `/admin/subscriptions/:subNo/cancel` (`orders.cancel`) · `/refund` (`payments.refund`) | Refund `{method: WALLET \| MANUAL, reference}` — once |


## v2 P6a — Customer care chat (feature `support_chat`)
| Method | Path | Notes |
|---|---|---|
| GET | `/support/thread?before=` | Own thread (any logged-in role), 40 per page, marks read |
| GET | `/support/unread` | `{unread}` |
| POST | `/support/messages` | `{body}` ≤ 1000, plain text; 30 / 10 min |
| GET | `/admin/support/threads?status=OPEN\|CLOSED&mine=1&q=` | `support.manage`; unread first, newest first; name, role, village (no phone) |
| GET | `/admin/support/threads/:id?before=` | Messages; marks read |
| POST | `/admin/support/threads/:id/messages` · `/admin/support/users/:userId/messages` | Reply · start a chat with anyone |
| PATCH | `/admin/support/threads/:id` | `{status?, assignedTo?}` (staff only), audited |
Socket event `support.message` `{threadId, userId, message}` → `user:<id>` and `ops:support`.


## v2 P6a-2 — Chat for everybody (replaces `/support/*` of P6a; hub paths unchanged)
| Method | Path | Notes |
|---|---|---|
| POST | `/presence/ping` | "I am here" (web every 45 s, app too); `{online:true}` |
| GET | `/chats` · `/chats/unread` | My conversations (as customer, seller or rider) with peer online + unread |
| GET | `/chats/support?before=` | My customer-care conversation (made on first use) |
| GET | `/chats/guest` | Public, header `x-guest-key` (C232): `{chat: ChatView \| null}`; asking also says "I am here" |
| POST | `/chats/guest` | Public, `{name, body}`; 30 per 10 min per address. Without a key the reply carries a new `key` (the app keeps it). `GET /chats/support` with the same header moves the conversation into the account |
| POST | `/chats/consult/:number` | Patient ↔ doctor while the consultation is CONFIRMED (C229) |
| POST | `/chats/order/:orderNumber/rider` | Whoever took the order (rider or worker, ACCEPTED/PICKED_UP) or its customer opens the chat; customer before anyone took it → 409 `NOBODY_YET`, others 404. No seller ↔ customer chat (C135) |
| GET | `/chats/order/:orderNumber` | Customer: the rider chat of this order, if any |
| GET | `/chats/:id?before=` | `ChatView` {peerName, peerOnline, canSend, canCall, blocked: OFFLINE \| ORDER_OVER, messages[mine, delivered, read]} — marks read |
| POST | `/chats/:id/messages` | 409 other side offline (unless setting), 422 order over |
| POST | `/chats/:id/ack` | `{upTo, read}` → ✓✓ / blue ✓✓ for the writer |
Socket: `chat.message` {conversationId, kind, userId, message}, `chat.receipt` {conversationId, upTo, state}.


## v2 P6b — In-app voice call (feature `voice_call`, audio only)
| Method | Path | Notes |
|---|---|---|
| POST | `/chats/:id/call` | Start a call in a conversation I may call in (C136): `CallSession` {callId, peerName, ice[], maxSec, ringSec}. 409 OFFLINE/BUSY, 422 ORDER_OVER |
| POST | `/admin/support/users/:userId/call` (support.manage) | Customer care calls anyone |
| POST | `/calls/:callId/answer` | Callee picks up (customer-care ring: the first one) → `CallSession` with `endsAt` |
| POST | `/calls/:callId/signal` | `{type: offer|answer|ice, data}` (≤16 KB) → passed to the other person only; only while ACTIVE |
| POST | `/calls/:callId/end` | `{reason: HANGUP|REJECTED|FAILED}` |
| GET | `/admin/support/calls` (support.manage) | Call log: who, whom, when, how long (no audio, no numbers) |
Socket: `call.ring` {callId, conversationId, fromName, ringSec, maxSec} · `call.answer` {callId, endsAt} · `call.signal` {callId, type, data} ·
`call.end` {callId, reason: HANGUP|REJECTED|NO_ANSWER|MAX|TAKEN|FAILED|CANCELLED}. TURN credential: username `expiry:userId`, password
`base64(HMAC-SHA1(turn_secret, username))` (coturn use-auth-secret).


### Shop panel (v2 P7a, role SELLER)
| Method | Path | Notes |
|---|---|---|
| GET | `/seller/home` | `SellerHome`: shop, counts {new, packing, readyToday}, grossToday, acceptMinutes. No linked shop → 404 |
| GET | `/seller/orders?scope=open|done` | `SellerTask[]` — this shop's lines only (name, qty, unit), order number, village; never the customer's name, number or address |
| POST | `/seller/orders/:orderNumber/start` | NEW → ACCEPTED. Other shop's order → 404; cancelled → 409 |
| POST | `/seller/orders/:orderNumber/ready` | → READY; `{poolReady}` true when every shop of the order is ready (the order then goes to the rider pool) |
Socket `seller.order` {orderNumber} to the shop. Push data `kind: seller_order`. Pool claim while a shop packs → 409 `PACKING`.

### Partner payouts (v2 P7b, permission `payouts.manage`)
| Method | Path | Notes |
|---|---|---|
| GET | `/admin/payouts/due` | `PayoutDue[]` oldest first: shops (unpaid ledger, after commission) and riders (wallet balance); `level` OK / REMIND (24 h) / ALERT (48 h) |
| GET | `/admin/payouts?party=&partyId=` | `PayoutRecord[]` (latest 100) |
| POST | `/admin/payouts` | `{party, partyId, amount, method: BANK|UPI|CASH, reference (UTR; required unless CASH), paidOn: YYYY-MM-DD (not future), note?}` → 201 `PayoutRecord`. Shop: amount must equal the whole due (422 otherwise, 409 nothing due). Rider: up to the wallet balance |
| GET | `/seller/money` (SELLER) | `SellerMoney`: due, paidTotal, commissionPct, rows (SALE / ADJUST / PAYOUT) |
`/seller/home` now also carries `due`.

### Shop KYC, pin, login (v2 P7c)
| Method | Path | Notes |
|---|---|---|
| POST | `/partners/applications` | SELLER now requires `shop: {address, pin: {lat, lng, deviceFixId?}, bank: {holder, account (9–18 digits), ifsc}, gstin?, fssai? (14 digits), aadhaarLast4? (4 digits)}`. Bank stored sealed; pin outside India → 400 |
| GET | `/admin/partners` | rows carry `shop` {address, gstin, fssai, aadhaarLast4, pin, bank: {ifsc, last4}, sellerId} — never the full account |
| POST | `/admin/partners/:id/approve` | body may carry `sellerId` (SELLER: link to an existing shop without a login) |
| PUT | `/admin/sellers/:id/owner` | `{phone}` (`partners.review`) — the account must exist and be CUSTOMER (or SELLER without a shop) → SELLER, sessions revoked. Default shop / shop with a login / staff number → 409 |
| DELETE | `/admin/sellers/:id/owner` | login removed; the person goes back to CUSTOMER |
| PUT | `/seller/pin` (SELLER) | `{lat, lng, deviceFixId?}` → the shop's pickup pin (audited) |
| GET | `/admin/payouts/bank/:sellerId` | `PayoutBank` {holder, account, ifsc} (`payouts.manage`); audited `bank.view` |
`/admin/payouts/due` shop rows carry `bank: {ifsc, last4}`; `/admin/sellers` rows carry `owner`, `bank`, `gstin`, `fssai`, `pinSource`; `/seller/home` carries `pin`.

### KYC documents (v2 P7c-2)
| Method | Path | Notes |
|---|---|---|
| POST | `/partners/documents` (CUSTOMER with a pending application, or SELLER) | multipart `file` (JPG/PNG/WEBP/PDF, ≤ 5 MB) + `kind` (SHOP_PHOTO, GST, FSSAI, BANK_PROOF, PAN, LICENCE, OTHER — no Aadhaar) → 201 `KycDocument`. 409 without application/shop or over 12 docs |
| GET | `/partners/documents` | own documents, each with a 10-minute `fileUrl` |
| GET | `/admin/partners/:id/documents` · `/admin/sellers/:id/documents` | `partners.review` |
| POST | `/admin/kyc-documents/:id/review` | `{status: ACCEPTED|REJECTED, note}` (note required to reject) |
| GET | `/files/kyc/:token` | logged-in viewer the link was made for; owner or reviewer; attachment, nosniff, no-store; audited |

### Returns / damage (v2 P8a)
| Method | Path | Notes |
|---|---|---|
| POST | `/delivery/assignments/:id/return-items` (own assignment) | `{items: [{itemId, quantity}], reason: DAMAGED|WRONG_ITEM|NOT_WANTED|QUALITY}` — before the OTP only; not everything (→ fail delivery); returns the adjusted order (`finalGrandTotal`) |
| GET | `/orders/:no/complaint` (order's customer) | `ComplaintWindow` {open, closesAt, complaint} |
| POST | `/orders/:no/complaint` | multipart: `photo` (JPG/PNG/WEBP ≤ 8 MB, required) + `data` JSON `{reason, note?, items: [{orderItemId, quantity}]}` → 201 `ComplaintView`. 422 window closed, 409 already one |
| GET | `/admin/complaints?status=OPEN|REFUNDED|REJECTED|ALL&page=` | `support.manage`; rows carry customerName, flagged, monthCount |
| POST | `/admin/complaints/:id/resolve` | `{action: REFUND|REJECT, amount?, note?}` — refund ≤ claimed and ≤ paid − already refunded, to the wallet; reject needs a note |
| GET | `/files/complaints/:token` | owner or `support.manage`; attachment, nosniff; staff views audited |
Assignment `items` now carry `itemId`. Public settings: `complaint_window_min`, `complaint_policy_hi/en`.

### Refer & earn funnel (v2 P8b)
| Method | Path | Notes |
|---|---|---|
| POST | `/referrals/open` (public, 30/h per IP) | `{code, source: WEB|APP}` → `{valid}`; one LINK_OPEN per address per code per day; never names the referrer |
| GET | `/referrals/me` | `MyReferrals` {code, link, reward, minOrder, counts, earned, friends (first name, stage)} |
| — | `POST /auth/otp/verify` | `referralSource` ab `LINK | CODE | INSTALL` (P8c, C151) — sirf naye account par |
| GET | web `/.well-known/assetlinks.json` | Android App Links — `android_cert_sha256` setting se; khaali ho to `[]` |
| GET | `/admin/referrals/funnel?days=30` | `customers.manage` — steps LINK_OPEN → SIGNUP → FIRST_ORDER → DELIVERED → REWARDED (+ FLAGGED), paid, top |
| GET | `/admin/referrals?status=PENDING|FLAGGED|REWARDED&page=` | `ReferralRow[]` |
| POST | `/admin/referrals/:id/approve` · `/admin/referrals/:id/reject` `{note}` | reject: never paid afterwards; audited |
`POST /auth/otp/verify` also takes `referralSource: LINK|CODE`. Web: `/r/CODE` sets cookie `fb_ref` (30 days) and goes home.

### Rate boards (v2 P9a, C152)

| Method | Path | Notes |
|---|---|---|
| GET | `/rates` (public) | `RateBoardSummary[]` — only boards whose feature is on |
| GET | `/rates/:slug` (public) | `RateBoardView` — 404 when the board's feature is off |
| GET | `/admin/rates` (rates.manage) | every board (on/off) with every item incl. hidden, `enabled` |
| POST | `/admin/rates/:boardId/items` | `{nameHi, nameEn, unitHi, unitEn, noteHi?, sortOrder?, isActive?}` → `{id}` (audited) |
| PATCH | `/admin/rates/items/:id` | any of the above; `isActive:false` = hide (never delete) |
| PUT | `/admin/rates/:boardId/rates` | `{rates:[{itemId, rate:"2450.50"}]}` (1–200) → `{changed, date}`; only changed rows written + history + one audit |

### Shop self-listing (v2 P9b-1, C153) — role SELLER

| Method | Path | Notes |
|---|---|---|
| GET | `/seller/catalog?q=&categoryId=` | goods only, max 24: `{id, name, nameHi, pack, categoryHi, packs[], mine[]}` |
| GET/POST | `/seller/offers` | POST `{productId, variantId?, price, stockQty, codEnabled?, buyEnabled?}` → PENDING offer of the caller's shop |
| PATCH | `/seller/offers/:id` | `{price?, stockQty?, codEnabled?, buyEnabled?}`; another shop's → 404; price change → PENDING |
| GET/POST | `/seller/product-requests` | POST `{name, pack, price, stockQty, categoryId?, note?}` |
| GET | `/seller/categories` | C311 — `{categories, preferred}`: our live goods categories a shop may list in |
| POST/PUT | `/seller/items` · `/seller/items/:productId` | C311 — a shop's own new item `{categoryId, name, nameHi?, description?, brand?, unit, unitValue, price, stockQty, codEnabled?}` → `{productId, offerId}`; PUT only until it is accepted. Photo and video follow under `OFFER/:offerId` |
| DELETE | `/seller/offers/:id` | the shop stops selling it; a never accepted item goes altogether |
| GET | `/admin/product-requests?status=NEW|DONE|REJECTED` | products.view, paged |
| POST | `/admin/product-requests/:id/done` · `/reject` | products.manage; `{productId?}` / `{reason}` |
| — | `POST /partners/applications` | new optional `categorySlug` (SELLER) |

### School / coaching listings (v2 P9b-2, C154) — feature `schools`

| Method | Path | Notes |
|---|---|---|
| GET | `/listings?kind=&villageId=&page=` (public) | approved only, `ListingView[]` paged (24) |
| GET | `/listings/:slug` (public) | approved only |
| GET | `/listings/mine` | the caller's own, with status/reason |
| POST | `/listings` | `{kind, name, villageId?, villageText, address, classes, medium?, feesText?, timings?, about?}` → PENDING; phone-like text → 422 |
| GET | `/admin/listings?status=` | content.manage |
| PATCH | `/admin/listings/:id` | edit any field (audited) |
| POST | `/admin/listings/:id/approve` · `/reject` · `/archive` | reason required for reject/archive |

### Escalations (v2 P9c-1, C155) — orders.view

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/escalations/stats?days=7..90` | `{days, series[{date, counts{ORDER_RIDER,SELLER_PACK,WORKER_ACCEPT,RIDE}}], kinds[{kind,count,open,avgWaitSec,avgResolveSec}], causes[]}` |
| GET | `/admin/escalations?open=1&kind=&page=` | newest first, paged |

### Worker (v2 P9c-2, C156) — role WORKER

| Method | Path | Notes |
|---|---|---|
| GET | `/worker/home` | `{available, skills[], skillChoices[] (worker_booking categories), walletBalance}` |
| POST | `/worker/available` | `{on}` |
| PUT | `/worker/skills` | `{categoryIds[]}` — sirf worker_booking categories |
| GET | `/worker/offers` | khule kaam jo mere hunar ke hain: `{orderNumber, job, jobEn, pack, quantity, village, date, slotStart, slotEnd, note, earning}` (phone nahi) |
| POST | `/worker/offers/:orderNumber/accept` | pehla jeete; baaki 409; hunar nahi → 404 · rate limit 60/10 min |
| GET | `/worker/jobs` | mere kaam (naam + pata, phone nahi) |
| POST | `/worker/jobs/:no/start` · `/complete {otp}` · `/give-back {reason}` | sirf apna (warna 404) · complete rate limit 30/10 min |
| GET | `/admin/workers` | staff.view — workers, hunar, available |
| PUT | `/admin/workers/:id/skills` | partners.review — audited |

### Doctors (v2 P9d-1, C157)

| Method | Path | Notes |
|---|---|---|
| POST | `/partners/applications` | `requestedRole: 'DOCTOR'` + `doctor{regNo, council, qualification, deptIds[1–5] (old app: speciality), experienceYears?, fee}` — feature `doctor` off → 404; fee > `doctor_fee_max` → 422 |
| POST | `/admin/partners/:id/approve` | a DOCTOR application also needs `doctors.verify` (403 otherwise) and every paper of `doctor_docs_required` accepted (422 names what is left) |
| GET | `/doctors/depts` | public, feature `doctor`; active departments, big (`parentId: null`) and small, each with the number of listed doctors (P14f, C199) |
| GET · POST · PUT | `/admin/doctors/depts` · `/admin/doctors/depts/:id` | doctors.verify; all departments, add, rename, order, on/off |
| GET | `/doctors?speciality=&dept=slug` · `/doctors/:id` | public, feature `doctor`; verified + listed only; `{id, name, qualification, speciality, regNo, council, experienceYears, languages, about, fee, available}` — no phone |
| GET · PUT | `/doctor/me` | role DOCTOR; PUT `{fee?, about?, languages?, available?, reason?}` — fee change → history + audit; phone-like text → 422 |
| GET | `/admin/doctors` · `/admin/doctors/:id/fee-history` | doctors.verify |
| PUT | `/admin/doctors/:id` | doctors.verify · `{fee?, listed?, displayName?, qualification?, speciality?, deptIds?[1–5], reason}` (reason required) — doctor notified of a fee change |

### Doctor consultations (v2 P9d-2, C158)

| Method | Path | Notes |
|---|---|---|
| GET | `/doctors/:id/slots` | public, feature `doctor`; free slots of an available doctor, next 14 days, starting ≥ 10 min from now |
| POST | `/consultations` | `{doctorId, slotId, patientName, patientAge, patientGender F/M/O, problem, consent: true, payMethod WALLET/ONLINE}` → WALLET: CONFIRMED (wallet debited) · ONLINE: PENDING_PAYMENT, slot held · taken slot → 409 · rate limit 10/10 min |
| GET | `/consultations/mine` · `/consultations/:no` | own only (404 otherwise) |
| POST | `/consultations/:no/pay?client=web\|app` · `/check` · `/cancel` | Cashfree session (DC- ref) · ask the gateway · cancel (in time → whole fee to wallet) |
| GET · POST · DELETE | `/doctor/slots` · `/doctor/slots/:id` | role DOCTOR; POST `{date, from, to}`; DELETE only free slots |
| GET | `/doctor/consultations` | his own: patient name/age/gender/problem (no phone) |
| POST | `/doctor/consultations/:no/complete` · `/cancel {reason}` | complete after the start time → share to wallet · cancel → whole fee to the patient |
| GET | `/admin/consultations?status=&page=` | doctors.verify; no problem text; `overdue` flag |
| POST | `/admin/consultations/:no/cancel` | doctors.verify; `{reason}` → whole fee to the patient's wallet |

### Consultation video + prescription (v2 P9d-3, C159)

| Method | Path | Notes |
|---|---|---|
| GET | `/consultations/:no/room` | patient or that doctor · `{open, opensAt, closesAt, status}` |
| POST | `/consultations/:no/call` | patient or that doctor · inside the window, the other online (409 otherwise) → `CallSession` with `video: true`, `maxSec` = `doctor_call_max_seconds` · then the usual `/calls/:id/answer · signal · end` · rate limit with calls |
| GET | `/consultations/:no/prescription` | patient or that doctor only (admin 404) · `null` until written |
| PUT | `/doctor/consultations/:no/prescription` | that doctor · `{diagnosis, medicines[≤15]{name, dose, when, days, note?}, investigations?, advice?, followUpDays?, noRestrictedDrugs: true}` · after the time; locked `rx_edit_hours` after completion |

### Ride vehicles + legal check (v2 P10a, C162)

| Method | Path | Notes |
|---|---|---|
| GET | `/rider/ride-vehicles` | DELIVERY_BOY + flag `rides` (else 404) · own vehicles, papers (10-min links), `ready`, `missing`, `expiringSoon` |
| POST | `/rider/ride-vehicles` | `{kind: BIKE\|AUTO\|TAXI, regNo, model, colour?, seats}` · number cleaned + unique · ≤ 3 |
| POST | `/rider/ride-vehicles/:id/docs` | multipart `kind, docNo?, expiresOn?, file` (photo/PDF ≤ 5 MB) · expiry required for INSURANCE/LICENCE/PERMIT/FITNESS/PUC |
| GET | `/admin/ride-vehicles?status=` | `rides.verify` · with rider name |
| POST | `/admin/ride-vehicles/:id/review` | `{status: APPROVED\|REJECTED\|ARCHIVED, note?}` (note required unless approving) |
| POST | `/admin/ride-vehicles/docs/:id/review` | `{status: ACCEPTED\|REJECTED, note?}` |
| GET / POST | `/admin/ride-legal-checks` | read: `rides.verify` · add: global admin only `{checkedOn, validUntil, summary}` |
| GET | `/files/ride-doc/:token` | the paper (attachment) — owner rider or reviewer, link bound to the viewer |

`PUT /admin/settings` with `feature_rides_enabled: '1'` → 422 until a current legal check exists.

### Rides (v2 P10b, C163)

| Method | Path | Notes |
|---|---|---|
| GET | `/rides/options` | public · `{on, kinds[{kind, ratePerKm}], minFare, maxKm, cancelFee}` |
| POST | `/rides/quote` | public, rate-limited · `{kind, pickup{lat,lng,label,villageId?}, drop{lat,lng,label}}` → `RideQuote` (fare, exact metres, ROAD/STRAIGHT, ridersOnline) |
| POST | `/rides` | login · quote body + `pickupFixId?, payMethod WALLET\|ONLINE, quotedFare, note?` → `RideView` · 409 fare changed / no rider / a ride already open |
| GET | `/rides/mine`, `/rides/:no` | own only (404 otherwise) |
| POST | `/rides/:no/pay?client=web\|app`, `/rides/:no/check`, `/rides/:no/cancel` | Cashfree session (RD-…) · reconcile · cancel `{reason?}` (fee after a rider took it) |
| GET | `/rider/rides` | DELIVERY_BOY + flag · `{offers, active, history, ready[], onDuty}` |
| POST | `/rider/rides/:no/accept · arrived · start {otp} · complete · give-back {reason}` | first to accept wins; start needs the customer's code |
| GET | `/admin/rides?status=&page=` · `/admin/rides/:no/riders` | `rides.verify` |
| POST | `/admin/rides/:no/assign {riderId}` · `/admin/rides/:no/cancel {reason}` | assign a ready free rider · cancel = full refund |

### During a ride (v2 P10c, C164)

| Method | Path | Notes |
|---|---|---|
| POST | `/rider/rides/:no/location` | `{lat, lng, accuracy?, ts}` · that rider, ride on · `{accepted, reason?}` (A19 filter) · 40/min |
| — | `RideView.riderAt` | `{lat, lng, at, accuracyM, stale}` while the ride is on, else null |
| POST | `/chats/ride/:rideNumber` | customer or that rider, ride on → `ChatView` (kind RIDE); then the usual `/chats/:id/…` and `/chats/:id/call` |
| POST | `/rides/:no/sos` | customer or rider · `{note?, lat?, lng?}` · 5 / 10 min |
| GET | `/admin/ride-sos?open=1\|0` | `support.manage` or `rides.verify` |
| POST | `/admin/ride-sos/:id/handle` | `{note}` — once |

### P12b (24 Dec 2026)
| Route | Kaun | Kya |
|---|---|---|
| `GET /calls/current?device&after` | login | meri call abhi: status, bacha samay (`leftMs`), chhooti ghanti, `after` ke baad ke signal; call na ho to `null` |
| `POST /calls/:id/signals` | call wale | `{device, items[]}` kram se; purana `/signal` bhi chalta hai |
| `POST /calls/:id/connected` | call wale | `{device, via: DIRECT\|RELAY}` → call log |
| `GET /admin/call-relay` | ADMIN + `settings.manage` | relay jaanch ke liye 2 minute ka credential |
| `POST /admin/bulk-requests/:no/refunds/:id/sent` | `bulk.manage` + `payments.refund` | `{reference}` — bank/UPI se bheja, UTR |
| `POST /admin/bulk-requests/:no/refunds/:id/retry` | wahi | Cashfree ne mana kiya tha → dobara |

`BulkView.refunds[]`: `{id, amount, method: ONLINE\|MANUAL\|WALLET, status: PENDING\|SENT\|FAILED, reference, at}`.

### P12c (24 Dec 2026)
- `GET /catalog/home` — naya `rail[]`: `{id,name,nameHi,slug,image,icon,…,feature?,href?,joinRole?}`; `roots` jaisa tha waisa.
- `GET /catalog/categories/:slug` — `joinRole`, `feature`.
- `POST|PUT /admin/categories` — `joinRole`: `SELLER|DELIVERY_BOY|WORKER|DOCTOR|SCHOOL|NONE|null` (null = apne aap). Seva wali category: DELETE = band, parent/saaman nahi (409).
- `POST /partners/applications` — `categorySlug` ab har role ke liye.

### P13 (25 Dec 2026)
| Route | Kaun | Kya |
|---|---|---|
| `GET /plans/goods?q=` | sab (120/min) | plan me jud sakne wala saaman |
| `POST /plans/:id/subscribe` | login | naya `items?: [{productId, quantity}]` — grahak ki apni list |
| `POST /users/me/plans/:subNo/items/quote` | apna plan | `{items}` → `{perDelivery, remaining, balance, extra, fewer, leftAtEnd, nextDate, lines[]}` |
| `POST /users/me/plans/:subNo/items` | apna plan | `{items, settle: NONE\|WALLET\|ONLINE\|FEWER, extra}` → `{subscription, payChange}`; rakam badli ho to 409 |
| `POST /users/me/plan-changes/:number/pay?client=` | apna | Cashfree session (`PC-…`) |
| `GET\|POST /users/me/wallet/withdrawals` · `POST …/:no/cancel` | grahak | `{amount, dest: {method: BANK, holder, account, ifsc} \| {method: UPI, holder, upi}}` |
| `GET /admin/withdrawals?done=1` · `GET …/:no/account` · `POST …/:no/paid {reference}` · `POST …/:no/reject {reason}` | ADMIN + `payments.refund` | khaata dekhna audit me |
| `POST /admin/payments/gateway-test` | `settings.manage` | `{result, mode, enabled, webhookUrl, lastWebhookAt}` |

`SubscriptionView`: `balance`, `pendingChange`, `items[].productId`. Wallet source `WITHDRAWAL`.

## P14 — 26 Dec (C184–C188)
- `GET /users/me/shelf?all=1` → 24 tak (home ki row bina `all`).
- `ProductCard.variantId` — card jis pack ka daam dikhata hai; cart me wahi bhejein. `null` = asli pack.
- `POST/PUT /users/me/addresses`: `line1`, `landmark` ab zaroori nahi; na bhejein to purana bana rehta hai, naye me "{अभिभावक} का घर".

### Sawari (C189–C193)
- `POST /admin/ride-vehicles/riders/:id/work` `{rideOnly}` (rides.verify). `GET /admin/rides/:no/riders` me `onDuty`.
- `GET /ride-later/vehicles?kind=` (public) → `RideVehicleCard[]`.
- `POST /deals` `{vehicleId}` · `GET /deals/mine` · `GET /deals/:no` · `POST /deals/:no/{offer,accept,pay,check,start,finish,cancel}` — sirf us booking ke do log; doosre ko 404. `accept` me `version` zaroori. `pay` `{payMethod}`: ONLINE par `session`.
- `POST /chats/deal/:no` · `GET /admin/deals` · `POST /admin/deals/:no/cancel` (rides.verify).
- Cashfree ref `DL-…` sawari ki tarah usi webhook se.

### Sevaayein (C195–C198)
- Public: `GET /work/types` · `GET /work/types/:slug?page=` (feature `work_booking` band → 404).
- Karigar: `GET /worker/ads` · `POST /worker/ads` · `PUT /worker/ads/:id` · `POST /worker/ads/:id/change` `{do: ON|OFF|REFRESH|REMOVE}`.
- Booking: `POST /deals/book` `{adId, qty, date, time, pickup, note?}` (tay daam; daam server ka) · `POST /deals` `{adId}` (baat karke). Aage wahi `/deals/:no/*`; kaam me `start` bina code, `finish` `{otp}`.
- Aur kaam: `POST /deals/:no/extra` `{amount, reason}` · `POST /deals/:no/extra/:id/pay` `{payMethod}` · `POST /deals/:no/extra/:id/refuse`. Cashfree ref `DX-…`.
- Admin: `GET|POST /admin/work/types` · `PUT /admin/work/types/:id` · `GET /admin/work/workers` · `GET /admin/work/workers/:id/documents` · `POST /admin/work/ads/:id/hide` `{reason|null}` (partners.review) · `POST /admin/deals/:no/finish` `{reason}`. `/admin/deals` me sawari `rides.verify` ko, kaam `delivery.assign` ko.
- `POST /partners/documents` me `docNo` (GST, FSSAI, PAN, LICENCE, AADHAAR ke liye zaroori); WORKER bhi bhej sakta hai.

### Medical store (v2 P14g, C203–C208)
- Public (feature `medstore`; app also needs `pharmacy_app`): `GET /med/items?q=&store=&page=` · `GET /med/stores`.
- Customer: `POST /med/rx` (photo) · `GET|POST /med/orders` · `POST /med/parchi` · `GET /med/orders/:no` · `POST /med/orders/:no/pay|check|cancel|return`. Prices, delivery charge and "prescription needed" come from the server; a prescription medicine without a photo → 422 `PRESCRIPTION_REQUIRED`. Gateway ref `MD-…`.
- Store (role SELLER; a shop that is not a medical store → 404): `GET|PUT /seller/med/store` · `POST /seller/med/items` · `PUT /seller/med/items/:id` · `POST /seller/med/items/:id/change` · `GET /seller/med/orders` · `POST /seller/med/orders/:no/take|pass|bill|accept|out|deliver` · `POST /seller/med/returns/:id/decide|done`. `take` is won by the first store (409 for the rest). `out` needs batch + expiry of every pack.
- Admin (`medstore.manage`): `GET /admin/med/stores` · `PUT /admin/med/stores/:id` · `GET /admin/med/items` · `POST /admin/med/items/:id/decide` · `GET /admin/med/orders[/:no]` · `POST /admin/med/orders/:no/cancel|finish` · `POST /admin/med/returns/:id/decide`.
- `GET /seller/home` also carries `medical: boolean`. Chat with the other side: `/chats/med/:no`. Socket: `med.update {link}`.

### Test centres (v2 P14h, C211–C216)
- Public (feature `labs`; app also needs `doctor_app`): `GET /care/centres` · `GET /care/services?q=&type=&centre=&page=` · `GET /care/centres/:id/slots?date=YYYY-MM-DD` → `[{time, left}]`.
- Customer: `POST /care/rx` · `GET|POST /care/bookings` `{centreId, serviceIds[], how: HOME|VISIT|RIDE, date, time, patient, addressId?, rxId?, wantPaper, noSexTest?}` · `GET /care/bookings/:no` · `POST /care/bookings/:no/pay|check|cancel`. A time taken meanwhile → 409. Gateway ref `CB-…`.
- Report file: `GET /files/care-report/:token` — signed for one person, 10 minutes, rights checked again.
- Centre (role SELLER; any other shop → 404): `GET|PUT /seller/care/centre` · `POST /seller/care/services` · `PUT /seller/care/services/:id` · `POST …/:id/change` · `GET /seller/care/bookings` · `POST /seller/care/bookings/:no/accept|go|done|report|reported|paper` (`done` takes the customer's code, `report` one file, `reported` ends it and books the money).
- Admin (`care.manage`): `GET /admin/care/centres` · `PUT /admin/care/centres/:id` · `GET /admin/care/services` · `POST …/:id/stop` `{reason|null}` · `GET /admin/care/bookings?status=LATE|…` · `POST …/:no/cancel|finish`.
- Chat `/chats/care/:no`. Socket `care.update {link}`. `GET /seller/home` also carries `care: 'LAB' | 'HOSPITAL' | null`.

## v2 P14i — Hospitals (feature `hospital`; app also needs `doctor_app`)

The same `/care` routes; a list without `kind` means test centres only.
- `GET /care/depts` · `GET /care/centres?kind=HOSPITAL&dept=<slug>&q=` · `GET /care/centres/:id` · `GET /care/services?kind=HOSPITAL&centre=<id>`.
- `POST /care/bookings` also takes `how: AMBULANCE`, `now: true` (vehicle or ambulance only) and `days` 1–30 (BED, ICU, VENTILATOR: price × days). No bed free, or the hospital closed → 409.
- `PUT /seller/care/centre` also takes `ambulanceOn, ambulanceFee, emergency, about, deptIds[]`; the ambulance needs its accepted RC (422). A `now` booking may go `BOOKED → …/go` without `accept`.
- Without a test in it (`needsReport: false`) the code ends the booking and pays the hospital; papers can still be added.
- Admin: `POST /admin/care/bookings/:no/send` `{reason}` — he arranged the vehicle himself; the patient reads the text.

## Call requests, app switches (C240–C242, migration 081)
- `POST /chats/support/call-me` → the customer-care chat with `callMe: 'ASKED'`. One open request at a time. `POST /chats/:id/call` on a customer-care chat by the customer → 409 `ASK_CALL`.
- `ChatView.callMe`: `ASK | ASKED | null`. `GET /admin/support/threads` rows have `callAskedAt` (first in the list) and `canCall` (online, or a push can ring the phone). An answered call clears the request.
- Push `data.kind = 'call'` (loud channel, 40 s lifetime) when the person called has no open socket; `call.missed` notification when nobody answered.
- Settings `feature_{medstore,labs,hospital,doctor}_app_enabled` work without the website switch. Requests with `X-Platform: ANDROID` get the app's categories; `feature_pharmacy_app_enabled` = 0 hides the old medicines category there.
- `PUT /admin/categories/:id` takes `appSwitch`: `null | OFF | medstore_app | labs_app | hospital_app | doctor_app`.

## Partner papers, shut shop, item reviews (C237–C239, migrations 079, 080)
- `POST /admin/partners/:id/approve` → 422 with the missing papers for riders (`rider_docs_required`) and shops (`shop_docs_required`) too. The name on the form becomes the account's name when it had none.
- `GET /delivery/earnings` has `rideOnly`; `GET /delivery/assignments` has `pickups[{name, address}]`; `GET /admin/staff` has `rideOnly`; `GET /seller/home` has `listed`.
- `POST /orders/quote` → `startsInMin` (0 = open); the warning `CLOSED_NOW:HH:MM` now carries the time the goods come. `GET /orders/:no` → `clockStartAt` is in the future while the shop is shut.
- `GET /orders/:no` → `toReview[{type PRODUCT|RIDER, id, name, nameHi, mine}]`; send with `POST /orders/:no/review` `{targetType, targetId, rating, comment?}`.

## Photos and reviews of services (C234–C236, migration 078)
- `GET /feedback/:subject/:id?page=` — public: `{avg, count, stars{1…5}, items[{id, rating, comment, what, name (first name), createdAt}]}`. Subjects `WORKER`, `RIDER`, `DOCTOR`, `SELLER`, `LISTING`.
- `GET /feedback-state/:ref` · `POST /feedback` `{ref, rating 1–5, comment?}` — customer of a finished booking (`DL-`, `RD-`, `DC-`, `CB-`, `MD-` number) or `SL-<id>` for a school; once, 30 days. Somebody else's booking → 404. 20 per hour.
- `GET /service-photos` (mine) · `POST /service-photos/:subject/:id` (multipart `photo`, ≥600×600, ≤8 MB) · `DELETE …`. Subjects `WORK_AD`, `CARE_SERVICE`, `SELLER`, `DOCTOR`, `LISTING`, `VEHICLE`; owner only, others 404. 40 per hour.
- Admin (`content.manage`): `GET /admin/feedback?what=PHOTOS|REVIEWS&waiting=0|1&page=` · `POST /admin/feedback/photos/:id` `{ok, reason?}` · `POST /admin/feedback/reviews/:id` `{show}`.
- Cards of work, doctors, listings, care, medical stores and ride vehicles carry `photo {url, sm} | null` and `rating {avg, count} | null`. `listings.kind` also takes `LIBRARY`.

## Chat, no answer → customer care (C229–C233, migration 077)
- `GET /admin/support/threads?status=LATE` — waiting past `chat_escalate_minutes`; every row has `kind` and `escalated {who, role, about, at, open, waitingSince}`. `userId` null = visitor (`userRole: 'GUEST'`).
- Escalated conversations between two people can be read (audit `support.read_escalated`) and answered through the same `/admin/support/threads/:id…`; before that 404.
- Settings `chat_nudge_minutes` (5), `chat_escalate_minutes` (10). Fast cron `chat:waiting`. Escalation kind `CHAT_REPLY`.
- Call errors are 409 with `reason`: `ASK_CALL`, `SELF`, `GONE`, `TAKEN`, `OFF`, `BUSY`, `OFFLINE`.

## Riders: outside riders, medicine trips, one position (C244–C247, migration 082)
- `GET /delivery/pool`, `POST /delivery/claim/:no`: a ride-only rider sees and may take an order once `orders.outside_at` is set (cron `delivery:outside`, setting `pool_outside_minutes`).
- `GET /rider/position` → `{ active }`; `POST /rider/position` `{lat, lng, accuracy?, speed?, ts}` → `{ active }` (DELIVERY_BOY, 40/min). One call feeds every order, ride and medicine trip he has on; with none on nothing is stored. `/delivery/ping`, the socket event and `/rider/rides/:no/location` stay for older app builds.
- `GET /rider/med/trips` → `{ offers, active }` (`MedTripView`); `POST /rider/med/trips/:id/take | picked | deliver {otp} | give-back {reason}`. A trip that is not his turn or not his → 404.
- `POST /seller/med/orders/:no/out` on an order our rider brings → `READY` and a trip; `POST …/deliver` by the store is then 409.
- `MedOrderView.byRider`, `.trip` `{ kind, status, riderName, escalated, riderAt }`; socket `med.location`, `med.update`. `POST /chats/med-rider/:medNumber` while a rider has the job.
- Admin (`medstore.manage`): `GET /admin/med/riders` · `POST /admin/med/trips/:id/assign {riderId}` · `POST /admin/med/orders/:no/store-brings`.
- `PUT /users/me/addresses/:id/pin {lat, lng, deviceFixId?}` → the address with only its spot changed.

## Which map (C253–C257, migration 084)
- `GET /maps/state` (public) → `{mode: 'GOOGLE' | 'OSM'}`. Costs nothing.
- `POST /maps/open` (public, 300/h per IP) → `{mode, key?}`. Counts one website map. Call it only right before a new Google map is made.
- `POST /maps/fail` `{what: 'KEY' | 'LOAD'}` (public, 10/h per IP) — tells the owner; changes nothing for others.
- `POST /maps/live` `{kind: 'ORDER' | 'RIDE' | 'MED', no, at?: {lat, lng}}` (login, 60/h) → `{to: 'PICKUP' | 'DROP', route: RoadRoute} | null`. The customer or the rider of that job, others 404. `at` counts only from the rider. `null` = nobody is on the way, or no fresh position.
- Header `x-map: google` on `/rides/quote`, `/delivery/assignments/:id/maps`, `/maps/live`: this screen shows Google's map. Without it the answer never holds Google's road.
- `RoadRoute.by` `'GOOGLE' | 'OSM' | null`. `RideQuote.routeToken` → send it back in `/rides/quote` (another vehicle) and `POST /rides`; good for 10 minutes and for the same two points. `GET /delivery/assignments/:id/maps` has `status`.
- Owner: `GET /admin/maps` (settings.manage) → `MapAdminStatus` · `POST /admin/maps/test` (one counted question) · `/resume` · `/raise` `{sku: 'web_map' | 'routes', used}`.
- Settings: `map_mode` AUTO/OSM, `google_maps_web_key`, `google_maps_android_key` (public), `google_maps_server_key` (secret), `map_switch_percent` ≤ 90, `map_day_limit` ≤ 2000, `map_switch_url`. `app_map_provider` is no longer read.

## Ringing (C258–C262)
- `POST /notifications/test` `{what: 'ORDER' | 'CALL'}` (login, 15/h) → `{setUp, phones, browsers, error, delaySec}`. Checks the key and the phone's address at once; the ring comes after `delaySec`. `error` is Google's own text for the owner, `'SERVER'` for others.
- `POST /calls/decline` `{key}` (public, 60 per 10 min per IP) → `{ok: true}` always. `key` came with the ring; it works for that call and person while it rings.
- `POST /notifications/web-push`: the endpoint must be a browser push service (Google, Mozilla, Microsoft, Apple), else 400.
- FCM data of a ring: `kind, title, body, link, ringSec`, plus `callId, declineKey` (call) or `orderNumber, actions` and the order's fields (job). `call_end` `{callId}` = stop ringing.

## People, second lock, notification choices (C267, C268, C271 — migrations 085–087)
- `GET /admin/people?q&role&status&page` (`customers.view`; staff rows need `staff.view`) · `POST /admin/people/:id/block {reason}` · `/unblock` · `/remove {reason, blockNumber?, confirm: 'REMOVE'}` (`accounts.remove`, 30/h) · `GET | DELETE /admin/people/blocked-numbers[/:id]`. Each answers `{status, handedBack, holds}`; `holds` = what still stands in the way of removing; the hourly job `accounts:remove-waiting` finishes the waiting ones. The older `/admin/staff/:id/disable|enable` and `/admin/customers/:id/status` do the same work.
- `POST | DELETE /admin/people/:id/email` (`accounts.link_email`; admins and supervisors only by the owner). `POST /admin/mail/test {to}` (`settings.manage`, 10 per 10 min) → `{sent, problem: {code, hi, en, detail} | null}`.
- A blocked person gets `ACCOUNT_DISABLED` on the next request; the app then forgets the login.
- After `POST /auth/otp/verify` a staff login with a second lock answers `{mfa: 'CODE' | 'SETUP', ticket, expiresIn}` instead of tokens. Then `POST /auth/mfa/verify {ticket, code}`, or `/auth/mfa/setup {ticket}` → `/setup/confirm {ticket, code}`. Own lock: `GET /auth/mfa` · `POST /auth/mfa/start | enable | backup-codes | disable`. Owner: `POST /admin/staff/:id/mfa-reset`.
- `GET /users/me/notification-choices` → `[{topic, on}]` for the caller's role · `PATCH` the same path `{topic, on}`. Topics: shared `NOTIFY_TOPICS`; anything else is 400.

## Notice board (C273–C278 — migration 088)
`:kind` = `khad | yojana | naukri | vakil | zameen`. A switched-off category answers 404 everywhere.
- `GET /board/:kind?part&topic&stage&villageId&q&page&perPage` and `GET /board/posts/:id` (open; with a login `mine`, `votes.mine`, and `own` for the writer and the admin) → `BoardPost`.
- `GET /board/rights` → `{open, canPost, poster}` · `GET /board/mine` · `POST /board/:kind` (fields per category: `board.schemas.ts`; land also `deviceFixId` from `POST /location/fixes`, never a typed place) · `PATCH | DELETE /board/posts/:id` · `POST | DELETE /board/posts/:id/photo` (field `photo`, ≥ 600×600, ≤ 8 MB in, ≤ 20 KB kept).
- `POST /board/posts/:id/vote {stillThere}` (fertiliser) · `POST /board/posts/:id/report` → `{ok, hidden}`.
- `POST /board/poster {kind: 'CSC' | 'OTHER', name, centreNo?, villageText, about?}`; papers through `/partners/documents` (`CSC_ID`, `BAR_ID`, `AADHAAR`), now open to every role that has a reason to send one.
- `POST /chats/land/:id` → `ChatView` (kind `LAND`). When the land is gone: `canSend: false, blocked: 'POST_GONE'`.
- Staff, permission `board.manage`: `GET /admin/board?status&kind` · `POST /admin/board/:id/approve | reject {reason}` · `GET /admin/board/posters?status` · `POST /admin/board/posters/:id/approve | reject | stop` · `GET /admin/board/papers/:userId` and `POST …/:id/review` (only the three papers above, never a bank proof).
- Settings: `board_khad_days` 30, `board_result_days` 30, `board_land_days` 0 (= stays), `board_posts_per_day` 3, `board_report_limit` 3, `board_land_accuracy_m` 100, `board_link_hosts`, `board_{csc,other,lawyer}_docs_required`.

## Rings, a ride for later, who talks to whom (C299–C301, migration 091)
- `POST /rides` takes `startsAt?` (ISO; at least `ride_lead_minutes` ahead, at most `ride_days_ahead` days) · `RideView.startsAt`, `daysAhead` in the public ride settings · rider board `upcoming[]`.
- `POST /rider/rides/:no/decline` · `POST /rider/med/trips/:id/decline` (`DELIVERY_BOY`) → that job leaves his list and does not ring him again. Not offered to him → 404.
- `GET /chats/can/:what/:ref` → `{chat, call}`; `what` = `order | shop | ride | deal | med | med-rider | care | consult | land`. Somebody else's, finished or unknown: both false.
- `POST /chats/<what>/:ref` opens the talk. `shop`: the customer sends `FB-….<sellerId>`, the shop `FB-…`. 409 `{reason: 'OFF'}` when neither chat nor call is allowed.
- `ChatView.watched`; `ChatView.blocked` also `OFF` and `THEY_START`.
- `GET /admin/talk-rules` (Global Admin) → `TalkAdminView` · `GET /admin/talk-rules/person/:id` and `PUT /admin/talk-rules {service, scope: ALL | CATEGORY | LISTING, refKey, chat, call, watch, handlerId}` (`partners.review`; other scopes than LISTING only the Global Admin). All four empty = the rule goes.

## Videos, the "our shops" line, the owner's edits, email confirm (C311–C315)

- `GET /service-videos` (mine) · `PUT /service-videos/:subject/:id` `{link: "https://youtu.be/…" | null}` · `GET /admin/feedback?what=VIDEOS&waiting=1|0` · `POST /admin/feedback/videos/:id` `{ok, reason?}` (content.manage). New subjects for photo and video: `OFFER`, `MED_ITEM`.
- `GET /catalog/partners` (public) → `[{kind: SHOP|MEDICAL|CARE|WORKER|DOCTOR, name, nameHi, href}]`.
- `GET /admin/products?sellerId=` — goods of one shop; rows carry `shop`, `shopStatus`.
- `PATCH /admin/listed/:subject/:id` `{name?, about?, price?, stockQty?, rxRequired?}` · `POST /admin/listed/:subject/:id/remove` `{reason}` — subject `MED_ITEM`, `CARE_SERVICE`, `WORK_AD`; Global Admin only.
- `POST /auth/mail/verify` with `canConfirm: true` may answer `{confirm: LINK|STAFF, ticket, expiresIn, phone: "••••••1234"}`. Then `POST /auth/mail/confirm` `{ticket, otp}` or `{ticket, fresh: true}` → a login.
