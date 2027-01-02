# ENGINEERING — kaun sa feature kahan hai, aur kyun

> Naye developer ke liye map. Har v2 phase ke saath badhta hai. Detail ke liye code ke comments padho —
> wahan "kyun" likha hai. Spec: Project instructions (v2) + `docs/V1` documents.

## Monorepo ek nazar me

| Jagah | Kya |
|---|---|
| `apps/api` | NestJS 11 API. `src/modules/<feature>/` — controller (patla) → service (logic) → SQL (Knex) |
| `apps/web` | Next.js 16 (P2.0). Public pages `src/app/(public)`, login ke baad `src/app/(app)` (mera / admin / supervisor / delivery) |
| `apps/mobile` | React Native 0.88, New Architecture (P2.0) — ek app, role se navigation (`src/navigation/RoleNavigator.tsx`) |
| `packages/shared-types` | Enums, order state machine, feature list — teeno apps yahin se import karte hain |
| `tools/app-web-harness` | App ki asli screens browser me (react-native-web + Playwright) — bina APK test |
| `infra/vps` | VPS par owner ke chalane wale scripts |
| `infra/docker` | API + web ki production Docker images (Node 26). `vps-build` repo wali copy pehle uthata hai |

DB badlav sirf `apps/api/src/database/migrations/NNN_*.sql` se, **sirf additive**. Production par migration
deploy ka kaam hai, API khud nahi chalata (`src/main.ts`).

## v2 P2 — Foundation

### P2.1 Roles: SELLER / WORKER + partner applications
- Public OTP registration sirf CUSTOMER banata hai (`modules/auth/auth.service.ts`, role literal).
- Seller/worker/rider **application** deta hai → `partner_applications` (PENDING) → ADMIN approve kare tabhi role
  (`modules/partners`). Application kabhi role set nahi karti.
- Web: `/mera/partner` (form), `/admin/partners` (review). App: `PartnerApply`, `AdminPartners`.

### P2.2 Feature flags
- List: `packages/shared-types/src/features.ts` (`FEATURES`). Har feature = ek `settings` row `feature_<key>_enabled`.
- **Sirf GLOBAL admin** badal sakta hai: `SettingsService.update(..., actorIsGlobalAdmin)` → `isGlobalOnlySetting()`.
- OFF = poori tarah gayab: API 404, sitemap se bahar, web/app me link nahi.
- Web: `/admin/features`. App: `AdminFeatures`.

### P2.3 Records: audit log + full activity log
Do alag cheezen, jaanbujh kar:

| | `audit_logs` (Changes) | `activity_logs` (All activity) |
|---|---|---|
| Kya | Zaroori business badlav — before/after ke saath (dam, stock, payment, staff, settings) | **Har** write request (POST/PUT/PATCH/DELETE) — har customer, seller, rider, staff, aur bina-login OTP koshish |
| Kaun likhta | Service khud, transaction ke andar (`AuditService.log`) | `ActivityMiddleware` — response khatam hone par, apne aap |
| Kaun padhta | `audit.view` permission | **Sirf GLOBAL admin** (permission nahi — ADMIN de bhi nahi sakta) |
| Kitne din | Kabhi delete nahi | `settings.activity_log_retention_days` (default 180, 30–730), cleanup cron |

- Code: `apps/api/src/modules/activity/` (service, middleware, controller), migration `021_activity_logs.sql`.
- Middleware hai, interceptor nahi: guard interceptor se pehle chalta hai — 401/403 wale (rokay gaye) request bhi trail me aane chahiye.
- Log likhna fire-and-forget hai (response jaane ke baad) — log ki galti kabhi order fail/slow nahi karti.
- Body me kya **nahi** jaata: OTP, code, token, password, bank account, Aadhaar, PAN (key se drop); phone masked
  (`9876XXXX10`); lambi string 200 char par kat; 2 KB se badi body → sirf keys. `/auth/*` par sirf masked phone + purpose.
  Webhook body kabhi nahi.
- Search (dono): date range (IST, `to` inclusive), mobile ke aakhri 4+ ank, role; activity me method, path, nateeja (2xx/4xx/5xx).
- Web: `/admin/audit` (tab `?tab=activity` sirf owner ko). App: `AdminAudit` ("Records"). Retention owner ko Settings → security me.
- Tests: `apps/api/test/integration/activity.spec.ts` (ACT-01..08), app: `tools/app-web-harness/flow-records.cjs`.

### Staging test logins
- `infra/vps/fb-staging-testlogin.sh` + `node dist/cli.js test-accounts` (`database/seeds/test-accounts.ts`): ek tayyar khata har role ka; naya role aaye to usi soochi me jodo. Jaanch: `flow-roles.cjs`.
- `TEST_LOGIN_PHONES` / `TEST_LOGIN_OTP` / `TEST_LOGIN_UNTIL` (`apps/api/src/config/env.ts`). API boot hi mana kar
  deta hai agar koi `ALLOWED_ORIGINS` staging/localhost nahi — live par chal hi nahi sakta.

## v2 P6b — In-app voice call (19 Dec 2026, C136–C138)
- API `modules/chat/call.service.ts` + `call.controller.ts`: live calls in memory (one API process), the `calls` row is the log
  (closed as FAILED/RESTART on boot). Ring and max timers are server-side. Rules reuse `ChatService.access/state`.
  TURN credential = coturn use-auth-secret. Migration 036: feature `voice_call`.
- Web: `components/call/CallLayer.tsx` (WebRTC audio, top bar, countdown, mute) loaded by `CallSlot` (next/dynamic) only when logged in
  and the feature is on — the logged-out home page does not load it. `lib/call-bus.ts` → any button starts a call.
  ChatThread "कॉल करें", SupportHub "Call", `/admin|supervisor/support/calls` (CallLogTable). Socket cap per user 3 → 5.
- Reusable call kit (C140): `packages/shared-types/src/call/peer.ts` (`CallPeer`, injected RTC impl — browser or
  react-native-webrtc, audio/video) + `call/turn.ts` (`turnCredential`, server only; deep import `@fb/shared-types/dist/call/turn`).
  Not exported from the package index (keeps node:crypto out of client bundles). Tests: `packages/shared-types/test/call-kit.test.js`.
- Shared relay (C139): `infra/shared/callrelay/` — compose (host network), config template, `callrelay.sh`
  (check/install/add-tenant/remove-tenant/selftest/loadtest/set/status/usage/health-check/rollback), README. Setting `turn_tenant`
  (migration 037). `vps-monitor.sh` runs every `/srv/*/health-check`.
- App (P6b-3, C141): `components/CallOverlay.tsx` (root, top bar, vibrate on ring, mic permission), `services/callBus.ts`,
  `i18n/call.ts`, ChatThreadView "कॉल करें", AdminSupport "Call"; `react-native-webrtc` 155.0.2; manifest RECORD_AUDIO +
  MODIFY_AUDIO_SETTINGS. Harness: `mocks/webrtc.ts` (browser WebRTC), `flow-call.cjs` (app ↔ website call), and `lib.cjs` now
  sends the app's websocket to the local API too (before, socket events never reached harness flows).

## v2 P6a-2 — Chat rules, presence, read ticks (19 Dec 2026, C129–C134)
- Migration 035: `conversations`, `conversation_messages` (delivered_at / read_at), `calls`; P6a data copied; settings
  `chat_offline_send_enabled`, `presence_timeout_sec`, `call_max_seconds`, `call_ring_seconds`, `stun_urls`.
- `modules/chat/` (was `support/`): `ChatService` (seat USER/PARTNER/STAFF, `isActive` per order/assignment, `state` →
  canSend/canCall/blocked, `ack` receipts), `PresenceService` (gateway sockets + pings), `ChatController`.
- Web: `ChatThread` (ticks, online dot, blocked line), `/mera/chats`, `/mera/chats/[id]`, `/delivery/chat/[id]`,
  `OpenOrderChat` (rider card), order page chat links, `PresencePing` (header + staff shell). BFF: 204 replies pass through.
  `getMe` logs why /auth/me failed. App: `ChatThreadView`, Chats/Chat (customer), RiderChat, presence ping in auth store.
- E2E note: the suite logs in ~12 times; the production `login:ip` limit (20 / 15 min) is hit when both projects run back
  to back from one IP → run `--project=mobile` and `--project=desktop` separately with a fresh limit (each 12/12).

## v2 P6a — Customer care chat (Dec 2026, C127–C128, design `docs/design/P6.md`)
- Migration 034: `support_threads` (one per user, unread counts, assigned, status), `support_messages`; permission `support.manage`;
  feature `support_chat`; settings `support_*` (group `communication`).
- `modules/support/` (service, controller): `cleanBody` (plain text), user send / staff send / start-with-anyone, assign/close
  (audited), retention cron `support:retention`. Socket: `TrackingGateway.emitSupport`, room `ops:support` joined by the server.
- Web: `lib/use-live.ts` (socket + polling fallback), `components/support/SupportChat.tsx` (/mera/help, /delivery/help),
  `SupportHub.tsx` (/admin/support, /supervisor/support). App: `components/SupportChatView.tsx` (customer Help, rider Help),
  `screens/staff/AdminSupport.tsx`. Tests: `support.spec.ts`; harness `flow-help.cjs`, `flow-admin-support.cjs`.

## v2 P5d — Weekly / monthly plans (Dec 2026, C122–C126)
- Migration 033: `plans`, `plan_items`, `subscriptions` (price + money locked), `subscription_items`, `orders.subscription_id`,
  ENUM `PLAN` on orders/payments, settings `plan_*`, feature `plans` (OFF).
- `modules/plans/plans.service.ts`: plans CRUD, subscribe (gap options → deliveries), Cashfree via `PaymentsService.registerExternal`
  ("SUB-" refs: webhook/reconcile hand the capture to the plan), worker crons `plans:deliveries` (morning/evening, row-locked,
  one order per due date, items out of stock skipped) and `plans:unpaid` (2 h → EXPIRED), state hook: a cancelled plan order gives
  its money back to the plan (payments hook skips PLAN). Cancel → refund queue; admin refund WALLET/MANUAL once.
- Web: `/plans` (PlanCard), `/mera/plans`, `/mera/plans/[subNo]` (PlanActions), `/admin/plans` (PlansAdmin). App: Plans, MyPlans,
  PlanDetail (customer), AdminPlans (staff). Tests: `plans.spec.ts`; harness `flow-plans.cjs`, `flow-admin-plans.cjs`.

## v2 P5b — Rider's two maps + routing contract (Dec 2026)
- `location/routing.service.ts` — `route(from, to)`: STRAIGHT (haversine, no guessed time) or VALHALLA (`POST {routing_url}/route`,
  motorcycle, timeout, cache, polyline6 decode); any failure → STRAIGHT (§11.8). Settings `routing_*` (migration 032, globalOnly).
- `delivery/rider-maps.service.ts` + `GET /delivery/assignments/:id/maps` (OwnershipGuard; closed assignment → 409): pickups (default
  shop = snapshot pickup pin, other sellers = `sellers.lat/lng`), drop = checkout snapshot pin, approach point, route to the VERIFIED
  approach point else the pin. Test: `rider-maps.spec.ts` (exact strings, fake Valhalla, fallback, approach).
- Web `components/map/LiveMap.tsx` (was RouteMap) + `RiderMaps.tsx` (inside RiderPanel, loaded on tap); app `components/map/LiveMap.tsx` +
  `screens/delivery/RiderMaps.tsx` (button on every active state of OrderDetail). Harness: `flow-rider-maps.cjs`.
- Infra (C143, replaces C121): shared `infra/shared/georoute/` (Valhalla, all-India tiles, `georoute.sh` install/attach/status/rollback),
  tiles built by `.github/workflows/geo-tiles.yml` (`tools/geo/build-tiles.sh india`, trigger: `tools/geo/REGIONS`) → GitHub release
  `geo-<ver>`. Project API joins network `georoute` (compose.override.yaml); `routing_url` = http://georoute:8002 (migration 038).

## v2 P5c — Order messages with time + names (Dec 2026)
- `istClock()` (common/utils/time.ts) — "DD/MM HH:mm" IST, used in every order notification body.
- Placed (customer + admin), assigned/claimed (rider gets customer + shop names via `shopNames()`, customer gets rider name),
  PICKED_UP/OUT_FOR_DELIVERY (rider name) — names only, never a phone (C117). Test: `notify-messages.spec.ts`.
- Web success banner shows the slot + promised time (`slotLabel`, `promisedBy`); the app shows the same on OrderTracking (P5a).
- Shared map/routing service design: `docs/design/GEO_SHARED.md` (C118).

## v2 P5a — Delivery slots + category slot sets (Dec 2026)

- `orders/slots.service.ts` `choose(itemSetIds, floorMinutes, wantedId, trx)`: set per item = category → parent → default; one set per cart (slowest
  fastest-slot wins); options = active slots with `max_minutes ≥` the cart's ETA floor (else the slowest one); wanted must be an option
  (SLOT_UNAVAILABLE). Cache `delivery:slots` 60 s, cleared by admin edits; reads inside the order trx use the trx connection.
- Quote: slot fee (not NULL) replaces the area delivery fee before `computeQuote`; `QuoteResponse.slots {selectedId, options[]}`. Placement stores
  `slot_id`, `slot_label`, `promised_by` (now + max(slot max, ETA)), `slot_needs_admin` + notification. Order detail `slotLabel`, `promisedBy`.
- Admin: `orders/slots-admin.controller.ts` — `GET/POST /admin/slots`, `PATCH /admin/slots/:id`, `PATCH /admin/categories/:id/slot-set` (service_area.manage, audited).
- Web `Checkout.tsx` "कब चाहिए", `components/admin/SlotsAdmin.tsx` + `/admin/slots`; app Checkout chips, OrderTracking line, `screens/staff/AdminSlots.tsx`.
- Tests `slots.spec.ts` SLOT-01..04 (test reset re-seeds the shipped slots); harness `flow-slots.cjs`.

## v2 P4b — Sales analytics + finance dashboard (Dec 2026)

- `admin/analytics.service.ts`: `breakdown(by, from, to)` (product/seller/village/rider/customer/hour/day; delivered orders; grouped in SQL, ≤200 rows),
  `finance(from, to)` (collected by method on paid_at, refunds by route on refunded_at, waiting money now, sales totals, wallet entries, by day), `toCsv()`
  (BOM + formula-injection guard). Endpoints in `admin.controller.ts`: `reports/breakdown` (reports.view; customer also customers.view), `reports/finance`
  (payments.view), `reports/export` (CSV, audit `report.export`, 60/hour). Range ≤ 366 days.
- Web `components/admin/ReportsV2.tsx` (server-only; GET form; CSS bars; `/api/bff/admin/reports/export?...` download — BFF passes `content-disposition`
  and bytes). App `screens/staff/Reports.tsx`.
- Tests: `analytics.spec.ts` ANA-01..03.

## v2 P4a — Cashfree (all options, webhook, reconcile, refunds) + old UPI switch-off (Dec 2026)

- `payments/payment-methods.service.ts` (RecordsCoreModule, settings only): `onlineMethods()` → Cashfree `payment_methods`, `gatewayReady()`,
  `upiDirectAvailable()`, `online()`. Used by quote (`QuoteResponse.online`), order placement, `GET /payments/methods`, PaymentsService.
- `gateway.provider.ts` CashfreeProvider: signature = Base64(HMAC-SHA256(ts + rawBody, client secret)), ts in ms, 5-min window; `x-api-version` from
  settings; `createOrder({… paymentMethods})`; `orderPayments()` for reconcile; refunds keyed `orderNumber:cfPaymentId`.
- `payments.service.ts`: `applyCaptured()` (row lock; dead order → REFUND_PENDING), `reconcile()` (customer `POST /payments/gateway/check/:no`, admin
  `POST /admin/payments/gateway-check/:no`, cron `payments:gateway-reconcile` every 15 min for 10–180 min old), refund method `GATEWAY` (partial ok).
- Web: Checkout GATEWAY card → `/payments/gateway/session` → `/pay/s?sid&m&o` (`CashfreeCheckout.tsx` loads sdk.cashfree.com only there) → return
  `/mera/order/{no}?check=1` (`GatewayPay.tsx`). App: `services/gateway.ts` opens `/pay/s` in the browser, return `/pay/done`, OrderTracking checks on
  AppState active. CSP allows sdk/api/sandbox.cashfree.com only.
- Tests: `cashfree.spec.ts` CF-01..05 (Cashfree stubbed through `globalThis.fetch`), unit `secretbox.spec.ts`; harness `flow-gateway.cjs`.

## v2 P3d — Shop pages, dukan patti, testimonials, social links (Dec 2026)

- API: `ShopsService` (`catalog/shops.service.ts`, cache `catalog:shops` 5 min) — ACTIVE shops with stock; `GET /catalog/shops`, `/catalog/shops/:slug`;
  `GET /catalog/products?shop=slug` → `ListFilters.shop` (default shop = product rows in stock; other shop = its approved base-pack offer in stock) and
  `OffersService.pinShop()` puts THAT shop's price/stock/offer on each card (C99).
- `TestimonialsService` (`content/testimonials.service.ts`): `GET /content/testimonials` (max 6, `testimonials_enabled`), admin `GET/POST/PATCH
  /admin/content/testimonials` (content.manage; plain text via `plain()`, audit `testimonial.*`, no hard delete).
- Web: `components/SiteBand.tsx` in `(public)/layout.tsx` above `Footer` — server-only, CSS marquee `.fb-patti` (globals.css), 0 JS. `/dukan`,
  `/dukan/[slug]` (ListBody, canonical, breadcrumb LD), sitemap entries, admin `/admin/testimonials` (`TestimonialsAdmin.tsx`).
- App: `components/ShopBand.tsx` (Animated, native driver) at the end of Home, `screens/customer/Shop.tsx` (route `Shop`), `screens/staff/AdminTestimonials.tsx`.
- Tests: `shops.spec.ts` SHOP-01/02, TST-01; harness `flow-shops.cjs`.

## v2 P3c — Product photo budget + photo count + shop video (Dec 2026)

- `images.service.ts`: product widths `[300, 600]`; `fitToBytes()` steps WebP quality 82→34 until the file fits (`PRODUCT_TARGET_BYTES` 600 → 20 KB, 300 → 8 KB);
  EXIF never kept; `width/height` stored. Categories/banners unchanged. `removeByUrl` also deletes `-300` files. Old photos untouched (C94).
- `admin-catalog.service.ts addImage`: refuses (422) when the product already has `product_images_max` photos (setting, 1–6, globalOnly).
- `offers.service.ts packsForProduct` → `video` = YouTube id of the base pack's best shop (else any approved shop) via `youtubeId()`; never the raw URL.
  `seller_video_enabled` hides it. Shop video links are validated as YouTube in `sellers-admin.service.ts` (422).
- Web: `components/SellerVideo.tsx` (button → youtube-nocookie iframe only after tap; CSP `frame-src https://www.youtube-nocookie.com`);
  admin photo guide = `productPhotoGuide()` (shared-types `uploads.ts`). App: Product screen button → `Linking.openURL` YouTube.
- Tests: `images.spec.ts` IMG-01/02, `sellers.spec.ts` SELL-10; harness `flow-video.cjs`.

## v2 P3b-2 — Reviews page + filters (Dec 2026)

- API: `GET /catalog/products/:id/reviews?page&perPage` (paged, newest first, first name only — C91), `GET …/reviews/summary` (avg, count, stars 1–5).
  `GET /catalog/products?maxPrice=&minRating=` (`ListFilters.maxPrice/minRating`).
- Web: `components/ReviewsBlock.tsx` (summary bars + 3 newest, server-only, strings `ns/reviews.ts`), `/product/[slug]/reviews` (20 a page,
  noindex when no reviews), CategoryView filter chips (links; sort + price + rating carried together; canonical stays the category).
- App: Product screen 3 reviews + "सभी रिव्यू देखें", `screens/customer/Reviews.tsx`, Categories filter chips (sort / price / 4★).
- Tests: `test/integration/reviews-filters.spec.ts` REV-01, FIL-01; harness `flow-reviews.cjs`.

## v2 P3b — Packs / sizes (A36) + "पूछताछ करें" + product rules screen (Dec 2026)

- **Data (027):** `product_variants` (sirf dusre pack; product row = base pack, C85), `cart_items.variant_id` + generated `variant_key`
  (unique `cart_id, product_id, variant_key`), `seller_offers.variant_id/variant_key` (unique `product_id, variant_key, seller_id`),
  `order_items.variant_id/variant_label`, `inventory_logs.variant_id`, `products.buy_enabled`, `enquiries`.
- **Line key:** `lineKey(productId, variantId)` (`catalog.service.ts`). `CatalogService.linesForOrder(lines)` = har line (product + pack + dukaan)
  ka price/stock/COD. Quote (`computeQuote` lines par `key`), placement, cart sab isi par. `productsForOrder` purane callers ke liye wrapper.
- **Naam (C307, 093):** `products.pack_label_hi/en` = mool pack ka naam. Niyam `catalog/pack-names.ts`; likhawat `packUnit()` (`product-mapper.ts`) aur shared `packText/packName`; web `pack-words.ts`, app `hooks/usePackLines.ts`; panel `ProductPacks` / app `AdminSellers` ek hi form (`PackForm`) mool aur doosre pack dono ke liye.
- **Turant dikhna:** website ke har cached `/catalog` read par `CATALOG_TAG` (`lib/api.ts`); BFF panel ke saaman-wale badlav par use hata deta hai.
- **Stock:** offer → `seller_offers`; warna pack → `product_variants`; warna product row. Restock usi jagah (`order_items.variant_id/offer_id`).
- **Best seller per pack:** `OffersService.packsForProduct()` → product page `variants` (har pack ka best seller) + `offers` (har pack ke saare sellers, `variantId` ke saath).
  Card: `variantCount`; base pack ke offers hi card par. Public `GET /catalog/products/:id/variants`.
- **Kharid band:** `products.buy_enabled=0` → card/page "पूछताछ करें" (`/puchtach`, app `Enquiry` screen); cart/quote 422. `enquiries` module.
- **Web:** `PackPicker.tsx` (chips, product page), card link "{n} विकल्प" (script 0, C87), `EnquiryForm.tsx`, `/puchtach`, `/admin/enquiries`,
  product admin page: `ProductRulesPanel` + `ProductPacks` (+ ProductOffers me pack chunna).
- **App:** Product screen chips, tile "{n} विकल्प"/"पूछताछ करें", `Enquiry` screen, `AdminEnquiries`, AdminSellers → ek product: niyam + pack.
  Admin `TextField` ab `label` (accessibilityLabel) leta hai.
- Tests: `test/integration/variants.spec.ts` VAR-01..05 + ENQ-01; harness `flow-packs.cjs`, `flow-packs-customer.cjs`.

## v2 P3a — Sellers + offers + automatic best seller (Dec 2026)

- **Data (migration 026, additive):** `sellers` (default "Fatanpur Bazaar" row, `is_default=1`), `seller_offers` (sirf dusri dukaanein — C79),
  `products.pinned_seller_id`, `cart_items.offer_id`, `order_items.seller_id/offer_id/seller_name`, `inventory_logs.offer_id`, best-seller weights settings.
- **Scoring:** `packages/shared-types/src/offers.ts` → `pickBestOffer()` (A34, pure, test OFFER-01..06). Sirf stock > 0 wale; pin jeetta hai; tie → default, phir kam offer id.
- **API:** `catalog/offers.service.ts` — ek IN query me page ke saare offers; `decorateCards()` (listing/home/search), `offersForProduct()` (product page),
  `resolve()` (cart/quote/order: chuni hui dukaan ka price/stock/COD). `productsForOrder(ids, trx, choice)` me hi offer lagta hai, isliye quote/placement ka baaki code wahi.
  Stock: `InventoryService.reserveForOrder/restock` offer ho to `seller_offers` par, warna product row par (lock order product_id ASC wahi).
  COD: dukaan/offer ka "no COD" product-level `p_cod = 0` ban kar PaymentRules me jaata hai (A31 ek level aur).
- **Admin:** `catalog/sellers-admin.service.ts` + `AdminSellersController` — sellers CRUD (default kabhi pause/archive nahi), offers submit → PENDING → approve/reject/remove (reason), pin.
- **Web:** `components/OtherSellers.tsx` (product page sheet, strings `ns/sellers.ts` — home bundle se bahar), card/cart/order par dukaan ka naam, `/admin/sellers`, product admin page par `ProductOffers`.
- **App:** `components/OtherSellers.tsx`, ProductTile/Cart/Checkout me offerId, `screens/staff/AdminSellers.tsx` (shops + review queue + ek product ke sellers).
- Tests: `test/integration/sellers.spec.ts` SELL-01..09; harness `flow-sellers.cjs`.

## v2 P2.6 — Global Admin control plane (Dec 2026)

**Ek registry:** `packages/shared-types/src/settings-registry.ts` — har setting: group, type, naam hi/en, help, min/max/options/pattern,
`secret` (encrypted, write-only), `globalOnly` (sirf owner), `confirm` (API 409 bina pushti), `envOnly` (.env), `system` (khud likha jaata).
Naya setting = migration me row + registry me entry (SET-01 test dono ko milata hai). Form web/app apne-aap banta hai.
**API:** `modules/settings/settings.service.ts` (refusal, checks, confirm, `sharePhones()`), `common/utils/secretbox.ts`
(`sealSetting/openSetting`, enc:v1 APP_SECRET / enc:v2 SETTINGS_ENC_KEY), `admin.controller.ts` `GET /admin/settings/integrations`,
`notifications/notification.service.ts` `pushConfig()` (panel → .env).
**Numbers (C75):** dukaan ka number `publicSettings()` me sirf switch ON par; rider↔customer `SettingsService.sharePhones()` —
orders-query, tracking, delivery (assign/claim/myAssignments), alerts. Web `components/ContactLinks.tsx` (root layout provider),
app `components/ContactButtons.tsx`. Kahin bhi naya contact dikhana ho to yahi component — kabhi `tel:` seedha nahi.

## v2 P2.5b — Location system (A52, MASTER §11) (Dec 2026)

**Teen cheezein alag (§11.6):** DEVICE_FIX = `location_fixes` (phone ki reading) · DELIVERY_PIN = `addresses.latitude/longitude` +
`pin_source/pin_confirmed_*` (map par rakha + pakka) · APPROACH_POINT = `approach_points` (sadak). Dukaan ka pickup pin =
settings `center_lat/lng` + `store_pin_*`. Order par `order_location_snapshots` (ek baar, kabhi nahi badalta).
**Ek niyam-code:** `packages/shared-types/src/geo.ts` (checkPoint, bestFix, validateGeometry, pointInGeometry, samePoint).
India outline sirf API me: `apps/api/src/common/utils/india.ts` + `src/data/india-boundary.geojson` (build par copy, C72).
**API:** `modules/location/` (fixes, store pin, approach points, pin review) · `users.service.saveAddress` pin decide karta hai
(`LocationService.decidePin`) · `orders/order-placement.service.ts` step 10a snapshot · `domain/zone-validate.ts` sakht GeoJSON.
**Web:** `shared-types/map-view.ts` (tile maths), `lib/client.ts` `acquireFix/registerFix`, `MapPicker` (exact pin, moved flag), `LiveMap`,
`AddressForm` (GPS → map → pushti), `Checkout` (map + "इसी जगह डिलीवरी करें"), `admin/LocationsAdmin`.
**App:** `components/MapPin.tsx` (MapPin + PinPreview, bina native library), `services/pin.ts`, `utils/mapTiles.ts`, AddressForm, Checkout,
`screens/staff/AdminLocations.tsx`. Tiles: Global Admin `map_tile_url` (C73) — host badle to web build env `MAP_TILE_ORIGIN` (CSP) bhi.
**Kabhi round nahi (§11.7):** client poori value bhejta hai, DB DECIMAL(10,7), API/link me DB string jaisi ki taisi.

## v2 P2.5a — AreaRules, PaymentRules, item niyam (Dec 2026)

**Ek niyam-engine:** `packages/shared-types/src/rules.ts` — `resolveAreaRules` (ilaka → gaon → zone → setting; NULL = upar se,
0 = kuch nahi), `resolveItemRules` (product → category; ghante joda me), `evaluateCod` (codes COD_OFF, ITEM_NO_COD, PREPAID_VERTICAL,
AREA_NO_COD, COD_WINDOW, TRUST, RISK — pehli "nahi" jeetti, hi/en wajah), `inWindow` (IST, aadhi raat paar; din = jis din khand shuru),
`openState`, `displayEta` (zyada wala). Test: `packages/shared-types/test/rules.test.js`.
**API:** `domain/serviceability.ts` `feeAndMin()` kram lagata hai; `orders/quote.service.ts` COD + band item + ETA tay karta hai
(POST /orders wahi `build` — dobara jaanch apne aap). COD-khand cache 60 s (`rules:cod-windows`), order ke `trx` ke andar padha jaata hai.
Admin: `PATCH /admin/villages/:id` (rule*), `/admin/villages/:id/localities`, `/admin/cod-windows`, `PATCH /admin/categories|products/:id/rules`.
**DB:** migration 023 (additive). **Web:** `VillageRulesPanel`, `CodWindowsAdmin`, `CategoriesAdmin` (rules alag endpoint),
`ShopClosedNote` (browser me khula/band — product card cached hote hain; home bundle ke liye apni chhoti copy). **App:** same screens.

## v2 P2.4 — Design tokens, halka home (Dec 2026)

**Rang ek jagah:** `packages/shared-types/src/design-tokens.ts` — page + card `#FFFFFF` (owner 11 Dec, C68), charcoal
text, primary `#166B3C`. Web: `npm run build:tokens` → `apps/web/src/styles/tokens.css` (generated, commit hota hai;
stale ho to shared-types test fail) + `tailwind.config.ts` wahi object import karta hai. App: `theme/tokens.ts` re-export;
`android/.../colors.xml` test se jaancha jaata hai. **Naya rang = sirf design-tokens.ts badlo + build:tokens.**
Test TOKENS-02 har text/bg jodi ka WCAG AA naapta hai.

**Home ka HTML halka (har product card do baar jaata hai — HTML + page data):**
- Button = CSS class (`.fb-btn .fb-btn-primary .fb-btn-sm`, `globals.css`), utility ki lambi line nahi. `ui.tsx` me
  class naam poore likhe hain (template string se banaye to Tailwind ka scan unhe nahi dekhta aur CSS gayab).
- Icon (`.fb-i`): fill/stroke/caps CSS se, har `<svg>` par attribute nahi. Product card ke hisse `.fb-pcard-*`.
- `ProductArt` (photo na ho to label tile) alag file; `SafeImg` ko `fallbackArt` (chhote props) milte hain, poora tile
  nahi — pehle har photo wale product ka fallback tile bhi page data me jaata tha.
- Naap (staging data, gzip -6): live purana build 22.6 KB → naya 20.5 KB; raw 255 → 184 KB.
  ⚠️ Live 60.8 KB isliye dikhta hai ki live raste par compression kamzor hai (same HTML gzip-6 par 22.6 KB) —
  staging par deploy ke baad naapna.

**Shabd (i18n) ab namespace-wise:** `apps/web/src/lib/i18n/ns/<naam>.ts` — har file me Hindi aur theek neeche English
(`Widen` type har key jaanchta hai). `hi.ts`/`en.ts` sirf jodte hain; server `dict(lang)` se poora leta hai.
**Browser wala component (`'use client'`) kabhi `dict()` nahi** — `pickNs(lang, { cart: nsCart })` (`lib/i18n/pick.ts`),
warna dono bhasha ke saare shabd (17 KB gzip) home ke JS me chale jaate hain. `Lang` hamesha `import type` se
(`import { type Lang }` side-effect import rakhta hai aur poora shabdkosh khinch laata hai).

**Sheets pehle tap par load (`next/dynamic`, `ssr: false`):** AddressSheet, ProfileSheet, BuySheet, BagSheet,
RailSoonSheet, AutoLocatePrompt. Button wahi component me, sheet ka code + shabd alag file me. Naya sheet banao to
yahi pattern.

**Home JS (C66: 150 KB gzip, owner 11 Dec):** 175 → **158 KB**. Naap (source map se): framework (Next 16 + React 19 +
Turbopack runtime) ≈ 141 KB — hamara apna code ab ≈ 15–17 KB. 150 ke liye apna code ≈ 9 KB karna padega.

**Text overrides (A32 / C32):** table `i18n_overrides` (migration 022, additive) · API `TextOverridesService`
(`modules/content`) — public `GET /content/i18n`, owner `GET/PUT/DELETE /admin/texts` (sirf GLOBAL_ADMIN, plain text,
audit). Allowlist `apps/api/src/modules/content/i18n-keys.ts` — generated: `npm run build:i18n-keys -w apps/web`
(shabdkosh me nayi line jodo to ye chalao; test I18N-07 purani list pakadta hai). Web: root layout list laata hai
(60 s) → `lib/i18n/overrides.ts` (`dict()` aur `pickNs()` dono lagate hain) + `TextOverrides.tsx` wahi list browser
ko deta hai (hydration same). App: `store/lang.tsx` start par laata + storage me rakhta hai; `useSite()` lagata hai
(`applyNamespaceOverrides`, shared-types). Screen: web `/admin/texts`, app `AdminTexts`.

**Staff panel ki bhasha (C28):** web `staffLang(role)` (`lib/session.ts`) — cookie `fb_staff_lang`, warna role se
default: rider/seller/worker **Hindi**, admin/supervisor English. Toggle `StaffLangToggle` (staff header). Rider ke
saare shabd `ns/staff.ts` me. App: `useRiderDict()` (`store/lang.tsx`) — rider screens + DeliveryStack titles; apna
storage pref `fb.staffLang`, `LangToggle scope="rider"` Dashboard par. App `hi.ts` me rider/staff ki jo lines sirf
English me thi wo jodi (`en.ts` ke barabar). Admin/supervisor screens abhi English hardcode — agla tukda.

**Sitemap + llms.txt** ab `force-dynamic`: build ke waqt API nahi hoti, to build-time sitemap me sirf 3 URL bante the
aur deploy ke baad wahi chalta (staging "3 URL" bug). Ab har request par bante hain (API jawab safeApi 1 h cache).

## v2 P2.0 — Platform upgrade (Dec 2026)

Versions: Node **26 LTS** · Next.js **16.5** + React 19.2 (web) · React Native **0.88.2** + React 19.3 (app, New Architecture) ·
Socket.IO **4.8.4** (server + dono client) · NestJS 11.2 · zod 4 · sharp 0.35. Design note: `docs/design/P2.0.md`.

| Kya | Kahan | Kyun |
|---|---|---|
| Docker images repo me | `infra/docker/{api,web}.Dockerfile`, `.dockerignore`, `infra/ci/docker.yml` | Pehle PC par untracked the (C65). Base `node:26-bookworm-slim` — bookworm isliye ki `mariadb-client` 10.11 server se mel khaye |
| API image me `apps/api/node_modules` bhi copy | `api.Dockerfile` runtime stage | Jo package root par hoist nahi hota (sharp — web ka next purana sharp maangta hai) wo wahin rehta hai; iske bina image me sharp hi nahi tha |
| `proxy.ts` (purana `middleware.ts`) | `apps/web/src/proxy.ts` | Next 16 ka naam; ab Node runtime → `lib/edge.ts` asli `node:net` `isIP` use karta hai |
| Route config re-export nahi | supervisor order page | Next 16 `dynamic` jaisi config static padhta hai; re-export par build rukta hai |
| Home budget naap | `apps/web/scripts/measure-home.cjs` | Next 16 build "First Load JS" nahi dikhata. `node apps/web/scripts/measure-home.cjs <url>` → HTML/JS/CSS gzip + h-scroll, 360 + 1280. Hard budget tootne par exit 1 |
| zod 4 | `apps/api/src/config/env.ts` | `required_error`/`errorMap` ki jagah `error` option; baaki schemas bina badlav |
| GPS ek jagah | `apps/mobile/src/services/geo.ts` | `react-native-geolocation-service` (2022 se band, old arch) ki jagah `@react-native-community/geolocation` (TurboModule, Fused provider). Screens sirf `geo.ts` se lete hain |
| Firebase modular API | `apps/mobile/src/services/fcm.ts` | RNFB 27: `getMessaging()` + `getToken(m)` aadi. Native side `firebase-bom` wahi jo RNFB use karta hai |
| MainApplication | `android/.../MainApplication.kt` | RN 0.88 me `ReactNativeHost` nahi — `getDefaultReactHost(context, packageList)`; hamare 3 Kotlin modules interop layer se chalte hain |
| Status bar rang | `android/app/src/main/res/values/styles.xml` | RN 0.88 `StatusBar` me `backgroundColor` nahi; band ka rang theme me |
| Mobile lint | `apps/mobile/.eslintrc.js` | Pehle config hi nahi tha. 0 error; 40 warning (purane unused naam) screen-by-screen saaf honge |
| Android toolchain | `android/build.gradle`, `gradle.properties`, wrapper | Gradle 9.4.1, AGP 9 (RN plugin se), Kotlin 2.2, compileSdk 37, targetSdk 36, `newArchEnabled=true` |

## P7a — dukaan ka panel aur order ghanti (C145)

| Kya | Kahan | Kyun |
|---|---|---|
| Dukaan ka hissa | `apps/api/src/modules/seller/seller.service.ts` · table `order_seller_tasks` (039) | Ek order me kai dukaan; har dukaan ka apna NEW → ACCEPTED → READY. `holdForPacking` sirf login wali, ACTIVE, non-default dukaan ke liye task banata hai |
| Pool rukna | `delivery.service.ts` `announceToPool` / `availablePool` / `poolAlert` / `claim` | `sellers.pendingSubquery()` — jab tak koi task NEW/ACCEPTED, order pool me nahi; claim 409 `PACKING`. Aakhri READY par `orderPacked` event → pool announce |
| Escalation | cron `seller:escalate` | `seller_accept_minutes` (20) ke baad NEW task → `support.manage` walon ko ek baar (`escalated_at`) |
| Cancel | state hook `seller-tasks` | CANCELLED/REJECTED/PAYMENT_FAILED par task CANCELLED |
| Web | `components/seller/SellerPanel.tsx`, `app/(app)/seller/page.tsx`, `ns/shopPanel.ts` | Awaaz browser ki apni (WebAudio, file nahi); browser tap ke bina awaaz nahi chalata → "घंटी चालू करें" |
| App | `screens/seller/Orders.tsx`, `navigation/SellerStack.tsx`, `i18n/shop.ts`; `FbMessagingService.kt` kind `seller_order` | App band ho tab bhi rider jaisi ghanti (OrderAlertModule) |
| Test | `test/integration/seller.spec.ts` SEL-01..03 · harness `flow-seller.cjs` | |

## P7b — saathiyon ka hisaab aur payout (C146)

| Kya | Kahan | Kyun |
|---|---|---|
| Dukaan ki bikri | `modules/payouts/payouts.service.ts` `recordSales` (state hook `seller-ledger` on DELIVERED) · table `seller_ledger` | `INSERT IGNORE` + unique(kind, order, seller) → do baar DELIVERED par bhi ek hi line |
| Bakaya | `dues()` | Dukaan: `payout_id IS NULL` lines; rider: wallet balance (kamai A17 me wallet me jaati hai), purani kamai = aakhri PAYOUT ke baad ki pehli RIDER_EARNING |
| भेज दिया | `pay()` · table `payouts` | Dukaan: lines `FOR UPDATE`, server ka jod == admin ki rakam warna 422; rider: `wallet.debit(PAYOUT)` (balance se zyada mana). Audit + notification `payout.sent` |
| Yaad | cron `payouts:remind` | `sendToPermission('payouts.manage')`, dedupe din + saathi + level |
| Dukaan ka hisaab | `GET /seller/money` | Sirf apni dukaan (login se) |
| Web / app | `/admin/payouts` + `components/admin/PayoutsBoard.tsx` · app `AdminPayouts` · seller panel "हिसाब" tab dono me | |
| Test | `test/integration/payouts.spec.ts` PAY-01..03 · harness `flow-payouts.cjs`, `flow-seller.cjs` | |

## P7c — dukaan ka KYC, jagah, bank aur login (C147)

| Kya | Kahan | Kyun |
|---|---|---|
| KYC schema | `modules/partners/partners.schemas.ts` `ShopKycSchema` | SELLER aavedan me `shop` zaroori (refine); Aadhaar sirf 4 ank |
| Pin | `partners.service.ts kycColumns` + `seller.service.ts setPin` → `LocationService.decidePin` | §11.3/11.4: source server tay kare; coordinates exact (DECIMAL 10,7) |
| Bank | `common/utils/secretbox.ts sealBank/openBank` | alag chaabi (BANK_ENC_KEY ya derived); dikhana sirf `payouts.service bank()` + audit |
| Approve → dukaan | `partners.service.ts shopFor` | nayi ya bina-login dukaan se jodna; default/login wali mana |
| Login jodna | `SellerOwnerController` `PUT/DELETE /admin/sellers/:id/owner` → `linkOwner/unlinkOwner` | role badlav = session band + audit |
| Web | `components/ShopPinField.tsx` (apply + seller panel), PartnersAdmin, SellersAdmin, PayoutsBoard | |
| App | `components/ShopPinField.tsx`, PartnerApply, AdminPartners, AdminSellers, AdminPayouts, seller/Orders | |
| Test | `test/integration/seller-kyc.spec.ts` KYC-01..03 · harness `flow-seller-apply.cjs` | |

## P7c-2 — KYC dastavez (C148)

| Kya | Kahan | Kyun |
|---|---|---|
| Upload / list / review / serve | `modules/partners/kyc-documents.service.ts` + `kyc-documents.controller.ts` | prescriptions (A21) jaisa: sniff, re-encode, private, signed + viewer-bound + DB re-check, audit |
| Approve par dukaan se judna | `partners.service.ts shopFor` | `kyc_documents.seller_id` |
| Web | `components/KycDocs.tsx` (apply + seller panel), `admin/AdminKycDocs.tsx` (partners + sellers) | file link BFF se (`/api/bff/files/kyc/…`), cookie, token JS me nahi |
| App | `components/KycDocs.tsx`, `services/filePart.ts` (+ `.web.ts` harness ke liye) | system photo picker |
| Test | `test/integration/kyc-documents.spec.ts` · harness `flow-seller-apply.cjs` | |

## P8a — returns / damage (C149)

| Kya | Kahan | Kyun |
|---|---|---|
| Darwaze par wapsi | `delivery.service.ts returnItems` → `adjustment.service.ts adjust(…, door)` | A16 ke paisa niyam ek jagah; door mode: sirf PICKED_UP/OUT_FOR_DELIVERY, restock sirf NOT_WANTED, sab wapas = mana |
| Shikayat | `modules/complaints/complaints.service.ts` (+ controller, module) | window server ki ghadi se; photo private + signed link; refund wallet; dukaan ADJUST |
| Web | `components/ComplaintBox.tsx` (order page), `delivery/DoorReturn.tsx` (RiderPanel), `admin/ComplaintsAdmin.tsx` + `/admin/complaints` | |
| App | `components/ComplaintBox.tsx` (OrderTracking), `components/DoorReturn.tsx` (rider OrderDetail), `screens/staff/AdminComplaints.tsx` | admin photo `Image` + Authorization header |
| Test | `test/integration/returns.spec.ts` RET-01..03 · harness `flow-returns.cjs` | |

## P8b — Refer & earn funnel (C150)

| Kya | Kahan | Kyun |
|---|---|---|
| Kadam | `modules/referrals/referrals.service.ts` (`event`, `open`, `firstOrder`, state hook) + `auth.service.ts createCustomer` (SIGNUP) | ek table `referral_events`, A22 guard pehle jaise |
| Invite link | web `app/r/[code]/route.ts` → API `POST /referrals/open` (server se, asli pata edge header se) → cookie `fb_ref` | LoginForm cookie padhkar code + source LINK |
| Customer page | `GET /referrals/me` · web `/mera/refer` (ReferPanel) · app `Refer` screen | dost sirf pehla naam |
| Admin | `GET /admin/referrals/funnel`, `GET /admin/referrals`, approve/reject · web `/admin/referrals` · app `AdminReferrals` | |
| Test | `test/integration/referral-funnel.spec.ts` · harness `flow-refer.cjs` | |

## P8c — Refer & earn: app link, install referrer, ₹10, wallet default (C151)

| Kya | Kahan | Kyun |
|---|---|---|
| Inaam ₹10 | migration `045_referral_app.sql` (sirf 50.00 → 10.00) | owner 22 Dec; panel se badalta hai |
| Wallet default ON | web `components/Checkout.tsx` · app `screens/customer/Checkout.tsx` (`walletTouched` — customer ne chhua to wahi) | inaam seedha shopping me |
| Android par `/r/CODE` | web `app/r/[code]/route.ts` (Android UA + Play link → `/invite/CODE`) · `app/(public)/invite/[code]/page.tsx` (noindex) | Play `referrer=…ref=CODE` |
| App Links | web `app/api/assetlinks/route.ts` (rewrite `/.well-known/assetlinks.json`, force-dynamic) + setting `android_cert_sha256` · `AndroidManifest.xml` (sirf dukaan ke path) | staff page browser me hi |
| Install referrer | `android/.../InstallReferrerModule.kt` + `InstallReferrerPackage.kt` (library `com.android.installreferrer:installreferrer:2.2`) | free, Google ka; koi network hamara nahi |
| Code device par | app `services/invite.ts` (`captureInviteUrl`, `captureInstallReferrer`, `pendingInvite`, `clearInvite`; AsyncStorage 30 din) · `App.tsx` (Linking) · `screens/auth/Otp.tsx` (referral field) · `auth.ts` source LINK/CODE/INSTALL | |
| Test | `referral-funnel.spec.ts` REF-00 (₹10) + INSTALL source · harness `flow-invite.cjs`, `flow-gateway.cjs` (wallet default) | |

## P9a — Rate boards (C152)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `046_rate_boards.sql` (3 table, 3 flag, permission `rates.manage` ADMIN+SUPERVISOR) | additive |
| API | `modules/rates/rates.service.ts` + `rates.module.ts` (public `/rates`, `/rates/:slug`; staff `/admin/rates…`) | A59 |
| Web public | `app/(public)/bhav/[slug]/page.tsx` (ISR 5 min, 0 JS) · footer `SiteBand` "आज के भाव" · `sitemap.ts` | gaon ke log, SEO |
| Web staff | `components/admin/RatesAdmin.tsx` · `app/(app)/admin/rates`, `app/(app)/supervisor/rates` · nav "Today's rates" | |
| App | `screens/customer/RateBoard.tsx` (+ Home chips, linking `bhav/:slug`) · `screens/staff/AdminRates.tsx` (+ Menu) · `i18n/rates.ts` | |
| Test | `test/integration/rates.spec.ts` · harness `flow-rates.cjs` (admin + customer) | |

## P9b-1 — Shop self-listing + category "दुकान जोड़ें" (C153)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `047_seller_listing.sql` (`partner_applications.category_id`, `product_requests`) | additive |
| API | `modules/seller/seller-catalog.service.ts` + `seller.controller.ts` (`/seller/catalog`, `/seller/offers`, `/seller/product-requests`) · `product-requests.controller.ts` (admin) · `catalog/sellers-admin.service.ts` (review → shop notified; exported) · partners apply `categorySlug` | A60 |
| Web | `components/seller/SellerItems.tsx` (+ SellerPanel tab "मेरा सामान", `/seller?tab=items`) · `components/admin/ProductRequestsAdmin.tsx` (Sellers page) · `CategoryView` button · `PartnerApply` category chip · `PartnersAdmin` category | |
| App | `components/seller/SellerItems.tsx` (+ Orders tab) · `Categories.tsx` footer button · `PartnerApply.tsx` category · `AdminSellers.tsx` requests · `AdminPartners.tsx` · `Input` ab `accessibilityLabel` deta hai | |
| Test | `test/integration/seller-listing.spec.ts` · harness `flow-seller-items.cjs` | |

## P9b-2 — School / coaching listings (C154)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `048_listings.sql` (`listings`, flag `schools` OFF) | additive |
| API | `modules/listings/listings.service.ts` + `listings.module.ts` (public `/listings`, admin `/admin/listings`) | A61 |
| Web | `app/(public)/school/page.tsx`, `school/[slug]/page.tsx` · `app/(app)/school/add` + `components/SchoolForm.tsx` · `components/admin/ListingsAdmin.tsx` + `/admin/listings` · help `?msg=` (ChatThread `initialText`) · footer + sitemap + robots | |
| App | `screens/customer/Schools.tsx`, `School.tsx`, `SchoolAdd.tsx` (+ Home chip, linking) · `Help` `{prefill}` (ChatThreadView `initialText`) · `screens/staff/AdminListings.tsx` (+ Menu) · settings `schoolsOn` · `i18n/schools.ts` | |
| Test | `test/integration/listings.spec.ts` · harness `flow-schools.cjs` (customer + admin) | |

## P9c-1 — Escalation record + chart (C155)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `049_escalations.sql` | additive |
| API | `modules/escalations/` (@Global `EscalationsService` open/resolve/sweep/stats/list + `/admin/escalations`) · hooks in `alerts/alerts.service.ts`, `seller/seller.service.ts` | A62 |
| Web | `components/admin/EscalationChart.tsx` (server SVG, categorical slots 1–4, hover title, legend + table) · `EscalationsBoard.tsx` · `/admin/escalations`, `/supervisor/escalations` · nav "Escalations" (Sales) | |
| App | `screens/staff/AdminEscalations.tsx` (+ StaffStack, Menu) | |
| Test | `seller.spec.ts` SEL-02/02b · `delivery-pool.spec.ts` escalation → CLAIMED · harness `flow-escalations.cjs` | |

## P9c-2 — Worker booking (C156)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `050_worker_booking.sql` (`categories.worker_booking`, `service_bookings.worker_escalated_at`, `worker_profiles`, `worker_skills`, settings) | additive |
| API | `modules/workers/` (WorkersService: offer hook, accept row-lock, start/complete/give-back, cron escalate; `/worker/*`, `/admin/workers`) · `orders/quote.service.ts` (worker item → COD off) · `delivery.service.ts` (assign WORKER, "काम की कमाई") · `payouts.service.ts` (WORKER dues) · `escalations.service.ts` (WORKER_ACCEPT finished) · `tracking.gateway.ts` (`worker.offer`) · `common/utils/time.ts` `dateOnly()` | A63 |
| Web | `components/WorkerPanel.tsx` + `app/(app)/worker/page.tsx` · `lib/bell.ts` (seller + worker) · `CategoriesAdmin.tsx` "Worker booking" (SERVICE) · `i18n/ns/workerPanel.ts` | |
| App | `screens/worker/Jobs.tsx` + `navigation/WorkerStack.tsx` · RoleNavigator (WORKER chunta hai panel/kharidari) · `AdminCategories.tsx` toggle · `i18n/worker.ts` · `FbMessagingService.kt` (`worker_offer` ghanti) | |
| Test | `test/integration/workers.spec.ts` WRK-01/02 · unit `misc.spec` dateOnly · harness `flow-worker.cjs` | |

## P9d-1 — Doctors join (C157)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `051_doctors.sql` (role DOCTOR, `partner_applications.doctor_*`, `categories.doctor_booking`, `doctor_profiles`, `doctor_fee_history`, flags, settings, `doctors.verify`) | additive |
| Shared | `enums.ts` Role/PARTNER_ROLES/ROLE_HOME (`/doctor-panel`) · `features.ts` doctor / doctor_app / pharmacy_app · `permissions.ts` doctors.verify · `settings-registry.ts` · `api.ts` CategoryNode.doctorBooking | |
| API | `modules/doctors/` (public `/doctors`, `/doctor/me`, `/admin/doctors`) · `partners/` (doctor apply + approve needs doctors.verify + profile) · `catalog` (doctor_booking in category + tree + admin save) | A64 |
| Web | `components/DoctorPanel.tsx` + `app/(app)/doctor-panel` · `components/admin/DoctorsAdmin.tsx` + `/admin/doctors` + nav · `PartnerApply` doctor fields (`?role=DOCTOR`) · `CategoryView` door · `PartnersAdmin` doctor block · `CategoriesAdmin` toggle · robots · `ns/doctorPanel.ts`, `ns/partner.ts` | |
| App | `screens/doctor/Profile.tsx` + `navigation/DoctorStack.tsx` + RoleNavigator · `PartnerApply` doctor fields · `Categories` door · `staff/AdminDoctors.tsx` (+ StaffStack, Menu) · `AdminPartners`, `AdminCategories` · `store/settings` doctorAppOn · `i18n/doctor.ts`, `site.ts` | |
| Test | `test/integration/doctors.spec.ts` DOC-01/02 · harness `flow-doctor.cjs` | |

## P9d-2 — Doctor consultations booking (C158)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `052_consultations.sql` (`doctor_slots`, `consultations`, `consultation_number_seq`, settings) | additive |
| API | `modules/doctors/consultations.service.ts` (slots, book, Cashfree external `DC-`, cancel, complete, admin, cron sweep) + controllers in `doctors.module.ts` · `payouts.service.ts` (DOCTOR dues) | A65 |
| Web | `/doctors`, `/doctors/[id]` (`components/ConsultBook.tsx`) · `/mera/consultations`, `/mera/consultations/[no]` (`ConsultDetail.tsx`) · `components/DoctorWork.tsx` in `/doctor-panel` · `admin/ConsultsAdmin.tsx` + `/admin/consultations` · category link, mera card, nav, sitemap, `/pay/s` + `/pay/done` DC- link · `ns/consult.ts` | |
| App | `screens/customer/Doctors.tsx`, `DoctorBook.tsx`, `Consultation.tsx`, `MyConsultations.tsx` (+ CustomerTabs, Profile, Categories) · `components/doctor/DoctorWork.tsx` in doctor Profile · `staff/AdminConsultations.tsx` (+ StaffStack, Menu) · `services/gateway.ts` openConsultPayment · settings `doctorSlotMinutes` · `i18n/consult.ts`, `doctor.ts` | |
| Test | `test/integration/consultations.spec.ts` CON-01/02 · harness `flow-consult.cjs` | |

## P9d-3 — Consultation video + prescription (C159)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `053_consult_video_rx.sql` (conversations kind CONSULT + consultation_id, `consult_prescriptions`, settings) | additive |
| Shared | `api.ts` ChatKind CONSULT, CallSession/CallRing `video` · `call/peer.ts` localStream / setCameraOff · settings-registry | |
| API | `chat/call.service.ts` (`begin` + `startConsult`, per-call video + limit; CONSULT blocked on the chat door) · `doctors/consultations.service.ts` (room, call, writeRx, readRx, hasRx) + routes in `doctors.module.ts` (imports ChatModule) | A66 |
| Web | `call/CallLayer.tsx` (video overlay in a portal, camera toggle, early-signal queue, offer after camera) · `lib/call-bus.ts` (consult target, queued tap) · `ConsultDetail` (room + call button + parchi link) · `DoctorWork` (call + prescription form) · `/mera/consultations/[no]/parchi` · `next.config.js` Permissions-Policy camera=(self) · layout callsOn with doctor | |
| App | `components/CallOverlay.tsx` (RTCView video, camera permission, queue) · `services/callBus.ts` · `Consultation.tsx` (room, call, prescription) · `doctor/DoctorWork.tsx` (call + prescription form) · AndroidManifest CAMERA (not required) · harness `mocks/webrtc.ts` RTCView | |
| Test | `test/integration/consult-video.spec.ts` CON-03/04 · harness `flow-consult-video.cjs` (app ↔ website, real WebRTC, fake cameras) | |

## P9e — Shop at another bazaar (C160, A67)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `054_other_bazaar.sql` (switch + link + button text, public settings) | additive |
| Shared | `features.ts` flag `other_bazaar` + `otherBazaarLink()` · settings-registry (link is globalOnly, https) · test `other-bazaar.test.js` | one check for web + app |
| Web | `app/dusra-bazaar/page.tsx` (redirect or 404) · `SiteBand` link · `(public)/layout.tsx` · `robots.ts` | |
| App | `store/settings.tsx` `otherBazaar` · Home chip (`Linking.openURL`) | |
| Test | `test/integration/other-bazaar.spec.ts` OB-01/02 · harness `flow-other-bazaar.cjs` | |

## P10a — Ride vehicles, papers, legal check (C161, C162, A68)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `055_ride_vehicles.sql` (`ride_vehicles`, `ride_vehicle_docs`, `ride_legal_checks`, settings, `rides.verify`) | additive, never hard-deleted |
| Shared | `api.ts` ride types + kinds · `features.ts` flags `rides`, `rides_app` · settings-registry group `rides` · permission `rides.verify` (41) | |
| API | `modules/rides/ride-vehicles.service.ts` (readiness verdict, private papers, legal check, daily expiry alerts) · `rides.module.ts` (rider / admin / legal / file controllers) · `settings.service.ts` `registerEnableGuard` (a switch that needs something true first) | |
| Web | `/delivery/vehicles` (`components/delivery/RideVehicles.tsx`, i18n `ns/rideVehicles.ts`) · `/admin/ride-vehicles` + `/supervisor/ride-vehicles` (`components/admin/RideVehiclesAdmin.tsx`) · nav | |
| App | `screens/delivery/RideVehicles.tsx` (+ dashboard button, stack) · `screens/staff/AdminRideVehicles.tsx` (+ menu) · `i18n/rideVehicles.ts` · settings `ridesOn` / `ridesAppOn` | |
| Test | `test/integration/ride-vehicles.spec.ts` RV-01..03 · harness `flow-ride-vehicles.cjs` (rider), `flow-ride-vehicles-admin.cjs` | |

## P10b — Ride booking (C163, A69)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `056_rides.sql` (`rides`, `ride_number_seq`, 7 settings) | additive |
| Shared | `api.ts` RideQuote / RideView / RiderRideView / RideOptionsView, socket events `ride.offer` / `ride.update` · `features.ts` `rideKindsOn()` · settings-registry | |
| API | `modules/rides/rides.service.ts` (quote, book, Cashfree `RD-`, offer, accept, arrived, start, complete, give back, cancel, admin assign/cancel, sweep + escalation) · `ride-vehicles.service.ts` `readyRiders()` · controllers in `rides.module.ts` · escalation sweep knows RIDE · gateway events | |
| Web | `/sawari` (`RideBook`), `/mera/rides(/[no])` (`RideDetail`), `/delivery/rides` (`RiderRides`), `/admin/rides` + `/supervisor/rides` (`RidesAdmin`), SiteBand link, account link, pay pages RD-, i18n `ns/rides.ts` | |
| App | `RideBook`, `RideDetail`, `MyRides` (customer), `delivery/Rides`, `staff/AdminRides`, gateway `openRidePayment`, Home chip, Profile link, dashboard button, i18n `rides.ts` | |
| Test | `test/integration/rides.spec.ts` RD-01..04 · harness `flow-ride-book.cjs`, `flow-ride-rider.cjs`, `flow-rides-admin.cjs` | |

## P10c — During a ride: live position, chat / call, SOS (C164, A70)

| Kya | Kahan | Kyun |
|---|---|---|
| DB | migration `057_ride_live_sos.sql` (rides.last_*, `ride_locations`, `ride_sos`, conversations.ride_id) | additive |
| API | `rides.service.ts` riderLocation (A19 filter per ride), riderAt in the customer view, sos / sosList / sosHandle · `rides.module.ts` `/rider/rides/:no/location`, `/rides/:no/sos`, `AdminRideSosController` · `chat.service.ts` RIDE kind (isActive, calls, openRideChat) + `/chats/ride/:no` | |
| Web | `RideDetail` (where the rider is, chat, SOS) · `RiderRides` (watchPosition while a ride is on, chat, SOS) · `RideSos` · `/admin/ride-sos` (`RideSosAdmin`) + Rides banner + nav · `OpenOrderChat` takes an endpoint | |
| App | `RideDetail` + `delivery/Rides` (same) · `components/RideSos` · `staff/AdminRideSos` | |
| Test | `rides.spec.ts` RD-05..07 · harness flows ride-book / ride-rider extended · web scratch | |

## C165 — tester jaanch (24 Dec)
| Kya | Kahan | Kyun |
|---|---|---|
| Doosra bhugtan | `payments.service.ts` `firstSeen`, migration `058_external_payments_seen.sql` | webhook + reconcile ek hi kaam do baar na karein |
| Zor ki push | `notifications/providers.ts` `LOUD_KINDS`, app `FbMessagingService.kt`, `services/fcm.ts` | app band ho to sirf channel tay karta hai ki phone baje |
| Notification tap | app `navigation/openLink.ts` | ek jagah: website ka path → app ki screen |
| Slot ki ginti | `services/booking-records.service.ts` | worker aur technician alag pool |
| API path jaanch | `python3 tools/check-api-paths.py` | app/website ka har address server par hai ya nahi |

## P11d — bada order (C169)
`domain/bulk.ts` (paisa) · `modules/bulk` (`/bulk-requests`, `/admin/bulk-requests`) · migration `062_bulk_orders.sql` · `ListShop` (web + app) ka `bulk` mode — list padhne/jaanchne ka code ek hi · web `/bada-order`, `/mera/bada-order`, `/admin/bulk`, `/supervisor/bulk` · app `BulkOrder`, `MyBulkOrders`, `BulkDetail`, `AdminBulk`, `DayPicker` · `proxy.ts`: supervisor ko `/admin/x` link → `/supervisor/x`.

## P11c — bolkar madad + "हाँ" (C168)
`shared-types/voice-guide.ts` (niyam) · web `lib/say.ts` (speechSynthesis), `GuideBar`, `GuideSwitch`, `VoiceOrder`, `header/VoiceSearch` (tap par load) · app `VoiceModule.kt` (`FbVoice`, TextToSpeech), `services/voice.ts`, `GuideBar`, `VoiceOrder` · shabd: web `ns/voiceGuide.ts`, app `i18n/voiceGuide.ts` (dono ek jaise rakhein) · migration `061_voice_guide.sql` · server guard `order-placement.service.ts` (`expected`).

## P11b — list se cart (C167)
`domain/list-parser.ts` (bina DB) · `modules/shopping` (`POST /shopping/parse`) · `cart.service addMany` (`POST /cart/items/bulk`) · `shared-types/list-cart.ts` (jaanch screen ki state, dono client) · web `ListShop.tsx`, `lib/speech.ts`, `/list` · app `ListShop.tsx`, `services/speech.ts`, native `SpeechModule.kt` (`FbSpeech`) · migration `060_list_shopping.sql`. App me list module variable me rehti hai taaki login ke baad gum na ho.

## P11a — smart shelf (C166)
`domain/shelf.ts` (score, bina DB) · `modules/shelf` (raat ka cron `shelf:nightly`, `GET /users/me/shelf`, `/admin/shelf`) · migration `059_smart_shelf.sql` · web `(public)/page.tsx` `myShelf()` · app `Home.tsx` `loadShelf`.

## P11e — parchi ki photo (C170)
Server `modules/shopping/list-photos.{service,controller}.ts` (migration 063) · web `PhotoList`, `lib/photo-mode.ts`, `admin/ListPhotosAdmin` · app `PhotoList`, `services/reader.ts`, `ReaderModule.kt`, `AdminListPhotos`.
Browser photo ko bhejne se pehle 1800 px tak chhota karta hai (dheema net). Manifest ka `ocr_devanagari` model ko install ke saath mangata hai.
**File bhejne ka niyam:** controller `new RawResponse(buffer)` de; `TransformInterceptor` use `StreamableFile` banata hai. Seedha Buffer lautaya to framework use JSON likh deta hai — 24 Dec tak parcha, KYC, shikayat aur gaadi ke kaagaz isi wajah se nahi khulte the. Test me sirf status nahi, bytes bhi jaancho.

## P11f — advance + rakam ki jaanch (C171)
`domain/bulk.ts` `advanceOf`, `payRef(part)` · `BulkService.settle/payable/captured` (migration 064). Status ka naam PAID hi raha (purana code/ENUM), matlab "advance aa gaya, delivery baaki".
Checkout (web + app) `place()` hamesha `expected` bhejta hai; web par sandesh neeche chipke button ke upar dikhta hai.

## P12a — security jaanch + mazbooti (C172)
- `test/integration/security-sweep.spec.ts`: chalte server se saare 440+ route khud padhta hai. Naya route bina taale ka → test fail. Kisi route ko public karna ho to `OPEN` list me jaanbujh kar jodo.
- `common/throttle.ts`: kul seema (C172). Token ka signature sirf ginti ka dabba chunta hai, login nahi.
- `getMeOrFail()` (web `lib/data.ts`): login wale page isi ko lein. Server vyast → "dobara koshish karein" (`BusyScreen`), login page nahi.
- Library badhate samay `node_modules/mysql2` root par hi rahe: npm ise `apps/api/node_modules` me rakh de to Knex ko nahi milti aur API chalu nahi hoti. `npm ci` ke baad API chala kar dekho.

## P12b — call engine, paisa wapas, hamle (C173–C176)
- **Call:** `packages/shared-types/src/call/client.ts` (`CallClient`, saara faisla) + `peer.ts` (WebRTC, ICE restart). Website: `lib/call-client.ts` (page ki ek call, React ke bahar), `components/call/CallLayer.tsx` sirf dikhata hai, `lib/ring-tone.ts`. App: `services/callClient.ts`, `CallOverlay.tsx`, `CallAudioModule.kt` (call mode, speaker, ghanti, screen jaagti). Naya bug aaye to pehle `call-client.test.js` me dohrao.
- **Live connection:** website me poore page ka ek socket — `lib/live-socket.ts` (har koshish par naya token, kabhi haar nahi maanta). `useLive` usi par. App: `services/socket.ts`.
- **Server:** `chat/call.service.ts` — `current()`, har signal ka number, kis page ke paas call hai (`device`). `tracking.gateway.ts` `recheck()` — har 30 s: band/logout/badle hue aadmi ka socket kaat do; 10 s me 100 se zyada message → bahar.
- **Paisa wapas:** `bulk_refunds` (066), `bulk.service.ts` `giveBack` → `queueRefund` → job `bulk.refund`. Gateway refund me `key` zaroori hai: wahi key = wahi refund.
- **Photo:** anjaan photo sirf `common/utils/image.ts` `openPhoto` se kholo (70 MP seema).
- **Hamle ke test:** `attack.spec.ts` (har route par zehreela input, nakli file, socket), `test/helpers/routes.ts` = chalte server ke saare route.
- **Website ki memory:** `web.Dockerfile` me `NODE_OPTIONS` (384 MB heap). Hatana mat — bina iske load me 1.3 GB.

## P12c — sevaayein bhi category, registration category ke andar (C177)
- `shared-types/src/doors.ts` — `DOORS` (feature → website page), `doorOpen`, `joinRoleOf`, `joinOpen`, `joinHref`. Nayi seva jodni ho: yahan ek line + migration me ek row + app ke `services/rail.ts` ka `SCREEN`. Home ke client component me ise import mat karo (JS seema 160 KB); API `href` bhejti hai.
- API: `homeSections().rail` = saaman ki category + khuli sevaayein, admin ke kram me. `roots`, category tree, sitemap, slot aur product form me seva wali row nahi aati. `common/utils/shipped-art.ts` — `src/data/category-art` ki photo storage me (server ka storage alag volume hai, image me nahi hota). `/uploads` par na mili photo ab 404 (pehle 500 + error log).
- Website: `CategoryTiles`, `JoinCard` / `FeatureJoin`, `/judein`, `Footer`, `ProfileSheet`. `/mera/partner?role=&category=` = ek hi form.
- App: `services/rail.ts` (`useRail`, `openCategory`, `openJoin`), `components/CategoryTiles`, `components/JoinCard` (`JoinLinks`), `screens/customer/Join`. Menu = Profile tab.
- Photo dobara banani ho: `node tools/category-art/make.cjs`.

## Panel guides
`docs/guides/*.md` (Hindi) → PDF: `python3 tools/guides/make-pdf.py <folder>`. Screen ka button badlo to guide bhi badlo.

## P12d — Play Store (C178, C179)
- `docs/play/` — PLAY-CONSOLE.md (har form ka jawab), STORE-LISTING.md, privacy-policy.html, icon, feature graphic. Dobara banani ho: `node tools/play-art/make.cjs`.
- Khaata band: `users.service.ts` → `eraseTraces`. **Nayi table me grahak ki jaankari rakho to yahan bhi jodo** — `account-deletion.spec.ts` (DEL-01) har text column me naam/number dhoondhta hai.
- App me nayi permission / SDK jode to Data safety table bhi badlo.

## P13 — plan badalna, wallet → bank, Cashfree jaanch, patti (C180–C183)
- **Plan:** `plans.service.ts` (`goods()` = plan me kya aa sakta hai; `toWallet()` = bacha paisa), `plan-changes.service.ts` (quote → change → `PC-` ka bhugtan). Rakam hamesha server ki; client `extra` wapas bhejta hai, badal gayi ho to 409. `deliveries_planned` = asal kharida, `deliveries_total` = ab kitni. Website `components/plans/{PlanItems,PlanChange}`, app `components/{PlanItems,PlanChange}`.
- **Wallet → bank:** `wallet/withdrawals.service.ts`. Wallet ki row lock hoti hai; `INSERT IGNORE INTO wallets` transaction ke **bahar** (andar do tap par deadlock). Naya inaam source jodo to `available()` me bhi.
- **Cashfree:** `payments.service.ts` `gatewayTest()`, `openSession()`. Naya prepaid cheez jodni ho: `registerExternal(prefix, …)` + `firstSeen`.
- **Number:** `common/utils/money-number.ts` (`PC-`, `WD-`).
- **Patti:** website `ShopStrip` + `.fb-shops` (CSS sticky). Page ke neeche apna pay bar ho to us par `data-bottom-bar` lagao. App `components/ShopStrip`, `BagBar place="tabs|page"` (`CustomerTabs`).
- **Registration:** sirf `ProfileSheet`, `Footer`, app `JoinLinks` → `/judein`. Page par card mat lagao.

## P14 — home, card, menu, pata (C184–C188)
- Sabse sasta pack: `offers.service.ts` `cheapestPack` + shared `offers.ts`. Dukaan ke page par `pinShop` usi dukaan ka pack wapas rakhta hai.
- Menu wale darwaze: shared `doors.ts` `MENU_DOORS`. Rail (`catalog.service.ts`) unhe chhod deti hai.
- Chhota registration button: web/app `JoinButton`.
- Photo ka kinara: `common/utils/image.ts` `productSquare`; purani photo `database/tighten-photos.ts`.
- Google Maps link: shared `google-link.ts` (sirf text padhta hai) + `location.service.ts` `fromGoogleLink` (chhota link; allowlist har hop par — SSRF nahi). `MapPicker` / `MapPin` dono me, isliye jahan bhi naksha khulta hai wahan link chalta hai (sawari, dukaan ka pin bhi).
- Ghanti ka kram: `rides.service.ts` `ring()` — `rides.ring_step` + `next_ring_at`; har minute ka cron aage badhata hai, step pehle pakda jaata hai phir ghanti (do baar nahi).
- Kaagaz ke number: shared `paper-number.ts` (server, website, app ek hi).
- Aage ki booking: `modules/deals` (table `deals`, `kind` RIDE; WORK bijli/mistri ke liye agla). Website `components/deals`, app `components/deals.tsx`.
- Bhugtan ke baad wapasi ka page: `web/src/lib/pay-back.ts`.
- Sevaayein: `modules/work` (prakar, karigar ke kaam, kaun dikhega — ek hi `visible()`), booking `modules/deals` (`kind` WORK, `deal_extras`). Website `components/work`, `/sevayen`; app `screens/customer/Work*`, `components/WorkerAds.tsx`.

## P14f — Doctor departments and papers (C199–C202)

| Layer | Where |
|---|---|
| DB | `072_doctor_depts.sql`: `doctor_depts` (parent/child), `doctor_dept_map`, `partner_applications.doctor_dept_ids`, KYC kinds REGISTRATION and DEGREE |
| Shared | `paper-number.ts` rules · `when.ts` says dates and times in plain words ("28 दिसंबर · शाम 5:15"); use it instead of raw `YYYY-MM-DD HH:MM`. Its own month names, because old phones have no Hindi in Intl |
| API | `doctors.service.ts` depts, `saveDept`, `list(speciality, dept)` · `partners.service.ts` `assertDoctorPapers` |
| Web | `DeptPicker`, `DoctorList`, `/doctors`, `/doctors/vibhag/[slug]`, `DoctorsAdmin` Departments tab |
| App | `DeptPicker`, `Doctors` (`dept` param), `AdminDoctors` Departments tab |
| Test | `doctors.spec.ts` DOC-03 · `when.test.js` · harness `flow-doctor.cjs` (set `FB_LOCAL_ENV` for `flow-consult-video.cjs`) |

## P14g — Medical store (C203–C208)

Kept apart from the shop's own orders on purpose: one order = one store, the store delivers, and every pack carries a batch and an expiry.

| Layer | Where |
|---|---|
| DB | `073_medical_store.sql`: `med_stores`, `med_items`, `med_orders`, `med_order_items`, `med_returns`, `med_return_items`, `med_number_seq`; `prescriptions.for_stores`; `seller_ledger.ref` (unique: `MD-…` sale, `MR-<id>` return) |
| Shared | `medical.ts` (types, `monthEnd`: a strip marked 08/2027 is good till the 31st) |
| API | `modules/medical`: `medical.service` (stores, list, admin), `med-orders.service` (list order UNPAID→PLACED→ACCEPTED→OUT→DELIVERED; prescription OPEN→TAKEN→UNPAID→…; a sweep every minute). Papers: `partners.service` `assertPapers` |
| Web | `components/medical`, `/medical`, `/mera/dawa`, `/seller/dawa`, `/admin/medical` |
| App | `components/medical`, `screens/customer/{Medical,MedOrder,MyMedicines}`, `screens/seller/{MedDesk,SellerMedOrder}`, `screens/staff/AdminMedical` |
| Test | `medical.spec.ts` MD-01…08 · `medical.test.js` · harness `flow-med.cjs` (two phones and the admin) |

## P14h — Test centres (C211–C216)

Named `care`, not `labs`: hospitals (P14i) use the same tables, slots, clocks and pages.

| Layer | Where |
|---|---|
| DB | `074_care_labs.sql`: `care_centres`, `care_services`, `care_bookings`, `care_booking_items`, `care_reports`, `care_number_seq`; KYC kinds CLINIC_REG, PCPNDT, AERB |
| Shared | `care.ts` (types, `careLawPapers`, `HOME_TYPES`, `CARE_RX_TYPES`) |
| API | `modules/care`: `care.service` (centres, tests, free times), `care-bookings.service` (UNPAID→BOOKED→ACCEPTED→COMING→DONE→REPORTED, `care:sweep`). In `book()` both row locks come before the first plain read; otherwise REPEATABLE READ shows an old snapshot and two people get the last place |
| Common | `common/utils/private-file.ts` (prescriptions and reports are saved one way) · `modules/medical/ship.ts` (address → what is kept on an order) |
| Web | `components/care`, `/jaanch`, `/mera/jaanch`, `/seller/jaanch`, `/admin/jaanch` |
| App | `components/care`, `screens/customer/{Labs,LabBooking,MyLabs}`, `screens/seller/{LabDesk,SellerLabBooking}`, `screens/staff/AdminJaanch`. A PDF report opens on the website, a photo in the app |
| Test | `care-labs.spec.ts` LAB-01…08 · harness `flow-care.cjs` |

## P14i — Hospitals (C217–C220) and the fast clock (C221)

| Layer | Where |
|---|---|
| DB | `075_hospital.sql`: `care_centre_depts`, new service types and columns on the `care_*` tables, KYC kinds FIRE_NOC, BMW, AMBULANCE, category `aspatal` |
| Shared | `care.ts`: `LAB_TYPES` / `HOSPITAL_TYPES`, `CARE_DAY_TYPES` (priced by the day), `CARE_REPORT_TYPES` (a report is owed) |
| Web | `/hospital`, `/hospital/[id]`; everything after booking is the `/…/jaanch` pages. `careWords(m, hospital)` swaps the words |
| App | `components/care/CareShop` (tests and hospitals), `screens/customer/{Hospitals,Hospital}` |
| Clock | `cron.service`: a task with `{ fast: true }` runs in the API every 30 s (`startFast()` in `main.ts`); the 5-minute worker takes it only if it has not run for 2 minutes. Anything a person waits for (a ring, an escalation) belongs here |
| Test | `hospital.spec.ts` HS-01…05 · `cron.spec.ts` CRON-01 · harness `flow-hospital.cjs` |

## Direct chat, escalation, visitors (C229–C233)
| Where | What |
|---|---|
| API `chat/chat.service.ts` | `write` (the one place a message is stored and the waiting clock is set or stopped), `lookAtWaiting` (cron `chat:waiting`), `silentSide` (who did not answer), `guestSend` / `guestView` / `adoptGuest`, `linkFor` (where each side opens it) |
| shared-types `chat-time.ts` | `chatDay`, `chatClock`: Indian days and time for all three screens |
| Web | `chat/ChatLog.tsx` (messages, everywhere) · `chat/GuestChat.tsx` · `/chat` · `CareFab.tsx` + `.fb-care` (a plain link, no script on the home page; hidden by `data-chat`, lifted by `data-bottom-bar`) |
| App | `ChatLog.tsx`, `GuestChatView.tsx`, `CareFab.tsx` (drawn once over each navigator; `setBottomBar` tells it how tall the tabs are) |
Why the visitor's socket is not used: `emitChat(null)` is the customer care room, so a visitor's page asks every 5–20 seconds instead.

## One rates category, packs, endless lists (C224–C228)
`components/MoreProducts.tsx` + `MoreRows.tsx` load the next page when the end is 800 px away; the page links stay for no-script and crawlers. `PackPicker`/`BuySheet` (web) and `PackSheet` (app) ask for the pack first.

## Photos and reviews of services (C234–C236)
| Where | What |
|---|---|
| API | `modules/feedback` — one place for all kinds; other modules only call `dress(cards)`, which adds `photo` and `rating` in two queries for the whole list |
| DB | `service_photos` (PENDING / APPROVED / REJECTED; the old one stays until the new one passes) · `service_reviews` (`ref` unique = one per booking) |
| Web | `components/service/*` (`CardPhoto`, `ServiceReviews`, `RateService`, `PhotoPick`) · `/admin/feedback` |
| App | `components/ServiceFeedback.tsx` · `screens/staff/AdminFeedback.tsx` |
Why the products' own `ratings` table is not used: it hangs on order items, and a visit, a ride or a consultation has none.

App drawings: `Icon.tsx` draws every SVG shape (path, rect, circle, ellipse…); product drawings are named `art-<icon>`, as on the website.

## A few shared pieces (C237–C239)
- `packages/shared-types/src/when.ts`: `sayDay`, `sayTime`, `sayWhen`, `sayStamp`, `sayIn`. Use these for every date a customer or partner reads; old phones have no Hindi in Intl. App hook: `useStamp()`.
- `RateBox` (web `service/RateService.tsx`, app `ServiceFeedback.tsx`): one star box for a booking, a school, a product and a rider.
- App `components/admin/KycReview.tsx`: papers of a partner on the phone; also used by Services, Medical stores and Test centres. A photo opens with the reviewer's own token.

## Maps and the rider's position (C244–C248)
- `packages/shared-types/src/map-view.ts`: all map maths (view, pan, pinch, fit, tiles). The view's centre is in world units, never a rounded coordinate. Web imports `dist/map-view` directly so the home page does not carry it.
- `MapCanvas` (web and app `components/map/`): tiles and fingers. `LiveMap`: pins, road, moving rider, small on the page and full screen on a tap. `MapPicker` / `MapPin`: the pin stays in the middle; a map that was not moved returns exactly the point it opened at.
- `components/map/GoogleMap.tsx` (app, C249): the same props as our own map. `MapCanvas` picks it while `store/mapMode.ts` says GOOGLE (C253); the harness has a stand-in (`mocks/maps.tsx`, `FB_GOOGLE=1`). Never create a `MapView` without a key: the SDK stops the app.
- Position: web `RiderBeacon` (staff layout, asks the phone every 12 s) and `lib/my-place.ts` (one watch for the rider's own map); app `LocationTracker.sync()` (call it whenever a job starts or ends) and `useTracker()`. The server side is `modules/rider-position`.
- `modules/medical/med-trips.service.ts` knows trips only; what a step does to the order (code, money, stock) is in `med-orders.service.ts`. Words for both clients: shared `med-trip-words.ts`.

## Google first, our own map second (C253–C257)
**Who decides.** `infra/shared/georoute/switch.mjs` (container `mapswitch`, port 8010, SQLite in `switch-state/`) counts for every project on the server and never talks to Google. `modules/location/maps.service.ts` asks it: `now()` = which map, `open()` = one website map + the key, `road()` = one route from Google. Every doubt is OSM. Never call Google without `take()` first.
- `RoutingService.route` gives Google's road only to a request with `x-map: google` (`common/client.ts`), i.e. from a screen that is showing Google's map. `RoadRoute.by` says whose road it is; a screen draws a road only on the map of the same house. Never cache or store a `by: 'GOOGLE'` answer.
- `modules/maps`: `/maps/state | open | fail | live`, the owner's `/admin/maps`, and `MapsWatch` (fast cron: 80 %, each switch; daily 05:40: does an OSM picture still open).
- `leg()` in `rider-maps.service`, `rides.service`, `med-trips.service` = who asks, where the rider is, where he goes now. `/maps/live` is the only reader.
- Rides: `way()` signs the measured way (`routeToken`); quote and book take it back. Google's metres never reach the table.

**Website.** `lib/map-mode.ts` (one mode for the page, asked every 45 s, `mapCall` sends the header) · `lib/google-map.ts` (Google's script, loaded only with a map on the page; one map object is handed from the small map to the big one to the next page, because Google counts each new one) · `MapCanvas` keeps fingers, buttons and pins; Google only paints below them. At whole zoom levels both maps are the same to the pixel, so in Google mode the zoom rests on whole levels. · `lib/live-road.ts` + `LiveMap trip={…}` = road, minutes and km.
**App.** `store/mapMode.ts`, `hooks/useLiveRoad.ts`, `hooks/useGlide.ts` (the rider drives to his next point), `openWay` / `openPlace` for the phone's own map app. The Android key comes from the panel while Gradle builds (`android/app/build.gradle`), or from `.env` if it is filled in.
**Shared.** `map-mode.ts` (`onRoad`, `etaOf`, `askRoad`, `navLink`), `map-admin-words.ts`.
**Trying it without keys.** Set `GOOGLE_ROUTES_URL` (ignored in production) to a stand-in, run `switch.mjs` with `SWITCH_DB=…`, put any 39 letters in the three fields. Google's own library also runs without a key, with "for development purposes only" on the picture.

## A phone that rings (C258–C263)
- **Server.** `modules/notifications/providers.ts`: `LOUD_KINDS` go to FCM as data only; put the words in `title`/`body`, the page in `linkUrl`. `NotificationService.pushNow` = now, no row, no queue (calls). `.test` = the self-test behind `POST /notifications/test`.
- **Phone, app closed or behind.** `FbMessagingService.kt` (extends the push library's service and replaces it in the manifest) → `PhoneAlerts.kt`: channels `calls`, `urgent_orders`; one entry per tag; buttons without a screen go to `AlertButtons`. A channel's sound is frozen once created: to change it, make a new channel id.
- **Phone, app open.** `store/alerts.tsx` (`fromPush`, `showIncoming`, `work` card) and `services/callClient.ts` ring. Both ask `AppState` first and hand over to the native entry when the app is not in front.
- **Opened from a notification.** `takeLaunch()` once per tap; carries a per-install secret because MainActivity is exported.
- **"सूचना और घंटी"** = `components/RingSetup.tsx`, one sheet over the whole app (`openRingSetup()`); opens by itself for partners and staff, once a day at most, while something is wrong.
- **Website.** `public/sw.js` only shows notifications, it caches nothing. `lib/webPush.ts`, `components/PushCard.tsx`; logout unsubscribes.
- A new kind of work that must ring: add it to `LOUD_KINDS`, to the `when` in `FbMessagingService.kt`, to `JOB_KINDS` in `store/alerts.tsx`, and its link to `openLink.ts`.
- Tests: `test/unit/push-loud.spec.ts`, `call.spec.ts` CALL-20, harness `flow-ring.cjs`. The sound itself needs a real phone.

## Blocking people, the second lock, choices (C267–C271)
- `modules/people`: the only place that blocks or removes. `PeopleService.block` ends sessions, sockets and push, gives un-started work back and shuts his shop. `blocked-number.ts` keeps a keyed hash, never the number.
- `modules/auth/mfa.service.ts` + `common/utils/totp.ts`: secret encrypted with the settings key; a code works once (`last_step`). Locked out for good: `node dist/cli.js mfa-reset --phone …` on the server.
- New notification: if somebody waits for it, do nothing. If not, add its type to `TOPIC_OF` in shared `notify-topics.ts`.
- `common/cache/cache.provider.ts`: one question at a time per key, and the last good copy for `catalog|content|sa|settings` while the database is away.
- Look: `.fb-card` for one thing that stands alone, `.fb-list` + `.fb-row` for rows that belong together. In staff panels `EmptyState` is one line (`data-staff` on the layout). Codes reach a person only through `plainCode()` or a word list.
- Pages outside the category tree: `<Trail lang at={[…]} />` = breadcrumb line + the same for search engines. A new door for customers also gets a line in `app/llms.txt/route.ts`.
- `.github/workflows/security.yml`: packages, secrets, licences, SBOM, own site check, OWASP ZAP; weekly and when a lockfile or the CSP changes. `tools/site-check.mjs` refuses every address except this machine and staging.

## Notice board (C273–C278)
- One table and one service for five categories: `modules/board`. What differs per category lives in shared `board.ts` (parts, topics, dates, who may post) and in `board.schemas.ts` (fields).
- Words: shared `board-words.ts`, for both clients. The form: shared `board-form.ts` returns the list of questions; `components/board/BoardForm.tsx` (web) and `screens/customer/BoardEdit.tsx` (app, also in the staff panel) only draw it. A new question = one line there, one in the schema, one column.
- Web pages `/khad /yojana /naukri /vakil /zameen` are five thin files over `BoardList` / `BoardDetail`. They are read with the reader's own login and never cached, because a post must be seen at once.
- The public GET routes use `@OptionalAuth()`, not `@Public()`: with `@Public()` the login is not read and the writer cannot open his own waiting post.
- Fertiliser rows have buttons, so that list has plain pages; the others load more rows while scrolling (`MoreRows` copies plain HTML and wires nothing up).
- Pictures: `tools/category-art/make.cjs khad|yojana|naukri|vakil|zameen`. No emblem, no logo.
- Tests: `board.spec.ts`, shared `board.test.js`, harness `flow-board.cjs`.

## Several roles per number, the night, page edges (C292–C296)
- `common/held-role.ts` is the only place that reads or writes who holds what: `holdsRole(alias, …)` for SQL filters, `writeRoles()` for changes. Never filter on `users.role = 'DELIVERY_BOY'`: a rider may have another main role.
- `RolesGuard` moves a request into the held role its endpoint asks for; `req.user.role` is then that role with that role's rights only. Clients name the open panel in `x-fb-role` (web: `lib/panels.ts` from the page's path, in the server client, the BFF and the socket token; app: `setActingRole`).
- Giving and taking: `modules/staff/roles.service.ts`. What a removal must wait for is `HOLDS_OF`. Words and the list of works: shared `roles.ts`.
- The night: shared `quiet-hours.ts`; `NotificationService.deliverPush` and `CallService.start` obey it, the app's own sounds too. A new way of making noise must ask `quietNow()` / `isQuiet(night)`.
- App pages: `navigation/edges.tsx` (`useStackLook`, `TABS_LOOK`, `UnderClock`) leaves room for the clock, the phone's buttons and the keyboard. Only a `<Modal>` has to add `useSafeAreaInsets()` itself.
- Customer care box: web `CareFab` (`<details>` + `/chat-box`, no script), app `CareBox`.
- Tests: `roles.spec.ts`, shared `quiet-hours.test.js`, harness `flow-work.cjs`, emulator `05-edges.yaml`.

- **Customer notifications (C298):** `NotifyAsk.tsx` asks on the pages in `WAITING` only; first time the system dialog, later our one line. What cannot be switched off is decided by the server (C271), `NotifyChoices.tsx` shows the rest.
- **Name of a new account (C297):** `UsersService.saveAddress` copies the receiver of the first address when `users.name` is empty.
- **Heights:** a row or button with text uses `minHeight`; a fixed `height` cuts the words when the phone's font is large.

## Rings, a ride for later, who talks to whom (C299–C301, migration 091)
- `modules/escalations/rings.service.ts` counts rings for every kind of work (`request_rings`) and keeps who said "busy" (`job_declines`). A new kind of request asks it for `times()` and `next()`; it does not keep its own counter.
- `rides.starts_at` is null for a ride now. `rideOnNow` / `lead()` / `clash()` in `rides.service.ts` decide when a booked ride counts as the rider's work: use them, never the status alone.
- Days and times to choose, and how they are said: shared `when.ts`, for the website and the app.
- Who talks to whom: rules and their order are in shared `talk.ts`; `modules/chat/talk.service.ts` finds the service, category and person of a talk. `ChatService.place()` is the only place that knows the two people of an order, ride, booking, deal…; `state()` asks the rule again for every message and call.
- Buttons: `TalkButtons` (web and app) asks `GET /chats/can/:what/:ref`; cards of a list bring `talk: {chat, call}` themselves.
- Panel: web `TalkAdmin.tsx`, app `AdminTalk.tsx`; `TalkForPerson` is the same for one partner in Partner applications.
- Tests: `talk.spec.ts`, RD-24 to RD-26, POOL C299, shared `talk.test.js` and `when.test.js`, harness `flow-talk.cjs`.

## The login code fills itself (C304)
- App: `OtpModule.kt` (SMS User Consent of Play services, no SMS permission) and `services/otpFill.ts`. `sendOtp` in `store/auth.tsx` starts the listening before the code is asked for; `useOtpFill` on the code page takes it. On coming back to the app only text copied after the request is looked at, and only six bare digits are used.
- Website: `LoginForm.tsx`: `autocomplete="one-time-code"`, WebOTP, paste button. WebOTP asks only when the SMS ends in `@fatanpurbazaar.com #123456`; today's provider writes its own text.
- Reading a code out of a text: shared `otp-text.ts`. Tests: `otp-text.test.js`, harness `flow-otp.cjs`, emulator `06-otp-*.yaml` (a real SMS is sent to the emulator).

## Login by email (C305)

The button on the login page follows `mailButton()` in `shared-types/features.ts` (C308: `mail_login_button_show`, `mail_login_button_invisible`), website and app alike.
- `modules/mail/mail.service.ts`: one mailbox over SMTP (nodemailer), settings `smtp_*`, owner only. `problem()` logs in without sending; it is also the guard of the switch `feature_mail_login_enabled`.
- `modules/auth/mail-code.service.ts`: the codes (`mail_otps`), limits, the letter. `contact.service.ts`: joining a number and an email, and the only place where two accounts become one. A new table with customer data goes into its `USED` list.
- `users.phone` of an account without a number holds `MAIL…` (`common/utils/phone.ts`: `noPhoneMark`, `hasPhone`, `localPhone` → ''). Never print `users.phone` without `localPhone()`.
- `users.login_email` opens the account; `users.email` is what we show.
- Web: `LoginForm`, `ContactAdd` (in the profile, C306), `/api/auth/mail-*` and `link-phone`; the open proxy refuses the routes that answer with tokens. App: `ContactAdd.tsx`, `Phone.tsx`, `Otp.tsx`. Words: shared `contact-words.ts`; address rules: shared `email.ts`.
- Tests: `mail-login.spec.ts`, shared `email.test.js`, harness `flow-mail.cjs` (needs `FB_MAILBOX`).

## Pull to refresh in the app (C310)

- `hooks/usePull.tsx`: `refreshControl={usePull(load)}`; admin pages pass `onRefresh` to `AdminScreen`. Give `null` while a reload would wipe typed text: the control then sleeps, it is never taken out (that would rebuild the page and close the keyboard).
- Every pull also calls the `onPull` listeners: the public settings, the text overrides, and blocks that load by themselves inside a page (`DealList`, the maps status).
- A failed reload must leave the page standing: show the error page only when there is nothing loaded yet (`if (err && !data)`).
- Forms and chats have no pull. Test: harness `flow-pull.cjs` as owner, rider and customer.

## A shop's own goods, photo and video, the "our shops" line (C311–C314, migration 094)

- A shop's own item is a normal `products` row with `listed_by_seller_id`; its price and stock live in that shop's `seller_offers` row and `products.stock_qty` stays 0. `listed_at` is set when the admin first accepts it: until then it is the shop's draft. `shopStandsSql()` in `product-mapper.ts` is the one condition that hides drafts and the goods of a blocked shop; every customer query of goods uses it.
- `seller-catalog.service.ts`: `categories()` decides what a shop may list in. `admin-catalog.service.ts` → `ownOffer()`: price and stock changed on the product go to the offer.
- Photo and video of an offer wait in `service_photos` / `service_videos` (subject `OFFER`) and are accepted together with a waiting offer (`catalog/offer-media.ts`); they are not in the photo queue then. `showOfferMedia()` puts them on the product's page.
- Videos of everything else: `FeedbackService` (`setVideo`, `decideVideo`); `dress()` gives every card `photo` and `video`.
- `modules/directory`: `GET /catalog/partners` is built from the lists customers already see, so it needs no rule of its own. `/admin/listed/*` is the owner's edit and delete for medicines, tests and workers' jobs.
- Web: `seller/ItemForm.tsx`, `service/PhotoPick.tsx` (photo and link), `service/CardPhoto.tsx` (`CardVideo`), `admin/ListedEdit.tsx`. App: `seller/ItemForm.tsx`, `ServiceFeedback.tsx`, `admin/ListedEdit.tsx`. Words for both: shared `listing-words.ts`.
- Tests: `shop-items.spec.ts`; harness `flow-seller-items.cjs`, `flow-owner-goods.cjs`.

## After the login (C315, C316)

- Website: a login link carries `next`. In the browser use `loginHref()` (`lib/safe-next.ts`); pages behind the login get it from the proxy (`x-fb-here`). `LoginForm.enter()` is the only place that decides where he lands.
- App: `navigation/afterLogin.ts` takes the login screens out of the stack and leaves the rest as it was. A screen that no visitor may see replaces itself with `Phone` and gives `then`, or it would be lost.
- An email that stands unproved in a profile: `ContactService.mailLogin` answers `MailConfirm`, but only to a client that sends `canConfirm`; an app from before gets the old answer. `POST /auth/mail/confirm` finishes it.
- Tests: ML-20 to ML-22, harness `flow-login-back.cjs`, `flow-mail.cjs`.

## Sheets on the website (C317)

Everything that covers the screen hangs on `<body>` through `Sheet.tsx`. A `position: fixed` element written inside a card is trapped in it where the card has `content-visibility`, `transform` or `filter`.
