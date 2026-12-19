# Faisle aur Takraav (Decisions & Conflict Register)

> Project ki shuruaat (Sept 2026 ka v1 BUILD prompt) se 8 Dec 2026 tak ke **saare** instruction, owner ke
> chat faisle, project docs aur repo ke `ASSUMPTIONS.md` ko padh kar banaya gaya.
> Har jagah jahan do niyam aapas me takraate the, yahan **ek** faisla likha hai — wahi `MASTER_INSTRUCTIONS.md`
> aur `ALGORITHMS_V2.md` me laagu hai.
>
> **Status:** ✅ = pakka. 10 Dec ko owner ne kaha "aap khud confirm kar lo" — isliye saare pehle ke 🟡 default ab ✅ hain;
> owner kabhi bhi badal sakta hai (naya C-number).
> Naya takraav mile to isi file me naya C-number jodo, chup-chaap mat badlo.

## Kaun sa niyam jeetta hai (precedence)

1. Owner ka **sabse naya** chat faisla (tareekh ke saath, is file me darj)
2. `MASTER_INSTRUCTIONS.md` (Project Instructions)
3. `ALGORITHMS_V2.md` (v1 A1–A27 + v2 A28 se aage, takraav hata ke)
4. LOCKED docs (`ROLE_PERMISSION_MATRIX`, `SECURITY_AUDIT`, `LIVE_TRACKING`, `API_DOCUMENTATION`) — jahan upar wale chup hain
5. `ASSUMPTIONS.md` (purane rounds ke chhote faisle)
6. Purani history docs (`BUILD_STATUS`, `V2_MASTER_PLAN`, `PEHLA_UPDATE…` aadi) — sirf reference, niyam nahi

---

## A. Infra, deploy, kaam ka tareeka

| # | Takraav | Faisla | Status |
|---|---|---|---|
| C01 | v1: Hostinger shared, "Docker BILKUL NAHI", 384 MB cap, koi worker nahi, zip release | **Hostinger KVM 2 VPS + Docker Compose**, `worker` container, image CI/VPS par build, `vps-build`/`vps-deploy` | ✅ 6 Dec |
| C02 | v1 §0 "har phase ke baad bina poochhe aage badho" vs v2 "production ko bina approval mat chhoo" | Sandbox me development **lagataar** (manzoor scope ke andar). Staging deploy, production, live data, VPS, DNS, Play Console → **likh kar approval** | ✅ |
| C03 | Purana deploy `seed` chalata tha (12 Nov incident) | Deploy **kabhi seed nahi**. Seed sirf owner, haath se | ✅ 12 Nov |
| C04 | Node `--max-old-space-size=384/160` (shared hosting) | VPS policy: bina wajah + approval memory limit nahi. Budget (RSS ≤150 MB) naapte raho | ✅ |
| C05 | GitHub Actions purana deploy workflow | Band (owner, 7 Dec). CI = lint + test + build sirf; deploy sirf `vps-build` + `vps-deploy` (owner chalata hai) | ✅ |
| C06 | Code PC par kaise pahunche | Claude sandbox me commit → patch PC repo par `git am` (branch `v2-pN`) → **owner push** karta hai. Claude GitHub par push nahi karta | ✅ 7 Dec |

## B. Business model aur catalog

| # | Takraav | Faisla | Status |
|---|---|---|---|
| C07 | v1: single store, "supplier ka koi login nahi" vs v2 marketplace sellers | Dono: **SELLER** = login wali dukaan (offer, orders, payout). **Supplier** = andar ki jaankari (maal kahan se aaya), login nahi | ✅ 8 Dec |
| C08 | 7 Dec "har seller ki alag listing" vs 8 Dec "one product card" | **Ek product = ek card** + seller offers + auto best seller + admin pin | ✅ 8 Dec |
| C09 | v1 card par MRP strike + "% छूट" ribbon | **Sirf selling price** (DB me `mrp` rahe, UI me kahin nahi) | ✅ 26 Sep + 7 Dec |
| C10 | Abhi ke product kis seller ke? | Default seller **"Fatanpur Bazaar"** — saare maujooda product + stock, same price, commission 0%. Live data migration: backup + dry-run + approval | ✅ 8 Dec |
| C11 | Ads: v2 6 Dec me Ads manager phase | **Koi ad nahi**, kahin nahi. Apne banners ads nahi hain | ✅ 8 Dec |
| C12 | v1 grid mobile 2 column | Owner (2 Oct): listing **3 → 4 → 5 → 6** column; home har category ek block (mobile 3×3) | ✅ 2 Oct |
| C13 | Dawai: v1 OFF, Sep me website par ON, Play audit: app se hatao | Website par flag se; **app me band** jab tak Play Organization account. Prescription screen + CAMERA app me nahi | ✅ 10 Nov + 8 Dec |
| C14 | "वीडियो पर डॉक्टर" category (Sep) vs Doctor consultation module (8 Dec) | P9 ka Doctor module purani placeholder category ki jagah lega; tab tak category flag se band | ✅ 10 Dec |

## C. Service area, delivery, payment niyam

| # | Takraav | Faisla | Status |
|---|---|---|---|
| C15 | ETA: v1 doori formula `20 + ceil(km×4) + 10` vs v2 "admin ka samay hi chalega" | **Admin ka samay** (ilaka → gaon → zone → `settings.default_eta_minutes`). Doori formula sirf admin ko sujhav ke roop me | ✅ 8 Dec |
| C16 | Picker me km dikhana (v1) vs nahi (Oct + v2) | Customer ko **km kabhi nahi**; admin ko dikhe | ✅ |
| C17 | Min order / fee kis se: v1 A8.8 zone→gaon→setting; A12 gaon→setting; ASSUMPTIONS A3 gaon(>0)→zone→setting; v2 ilaka→gaon→setting; "0 = default" (v1) vs "khaali ≠ 0" (v2) | **Ilaka → Gaon → Zone → Setting.** `NULL` = upar wale se lo, `0` = koi minimum/fee nahi. Purane `villages.min_order/delivery_fee = 0` ka matlab "default" tha → additive migration me nayi nullable override columns, 0 wali values NULL ban kar copy | ✅ 10 Dec |
| C18 | "Mera gaon list me nahi": v1 GPS andar → SERVE + flag; owner (Sep H) "sirf list, doosra option nahi"; code: request form | List ke bahar wala **order nahi** de sakta → sirf "हमें बताएं" lead form. GPS-only serve ka switch `allow_unlisted_gps_orders` = **OFF** (global admin chahe to ON) | ✅ Sep + 10 Dec |
| C19 | Rider assign: v1 A18 manual; owner 2 Oct broadcast pool (rider khud le); v2 §7.5 "admin rider assign" | `dispatch_mode` setting: **POOL + manual fallback** (abhi jaisa). Default seller ke order CONFIRMED par pool me; dusre seller ke order **READY_FOR_PICKUP** par pool me. Admin kabhi bhi manual assign | ✅ 10 Dec |
| C20 | Escalation "assign nahi hua" 120 s baad — packing ke dauraan bhi bajta (PEHLA_UPDATE §3) | Timer **pool me aane ke waqt** se chalega (seller order: ready ke baad). Saari timing global admin Alerts screen se | ✅ 10 Dec |
| C21 | (⚡10 Dec: online ab Cashfree; ye niyam Cashfree webhook PAID par laagu) COD-band samay + UPI direct: v1 GATE-PAY-CONFIRM ₹500 tak UPI bina verify CONFIRMED kar deta | COD-band khand me (aur prepaid-only vertical me) `upi_auto_accept_limit` **0 maana jaayega** → payment pakka hone par hi CONFIRMED. UPI direct + Cashfree dono chalenge | ✅ 10 Dec |
| C22 | Store band hone ka samay (v1 A12.3) vs delivery slots (v2) vs gaon ka min samay | Store band → agar slots ON to **agla khula slot** chun ke order; slots OFF to v1 jaisa 422 + agla khulne ka samay. Gaon ke min samay se pehle ka slot us gaon ko dikhe hi nahi | ✅ 10 Dec |
| C23 | Customer cancel windows teen jagah: v1 (PENDING_PAYMENT/CONFIRMED), A16 adjust ke baad 5 min, v2 "delivery ke baad 3 min" | Teen alag cheezein: (1) cancel = PICKED_UP se pehle; (2) adjust ke baad 5 min cancel; (3) **delivery ke baad 3 min = return/complaint window** (cancel nahi). Teeno minute admin se | ✅ 10 Dec |
| C24 | Address form example hints (v1 A8.7) vs owner (Nov) "hint hatao" | **Koi example placeholder nahi**, sirf label. (Landmark hint wapas chahiye to owner bataye) | ✅ Nov |

## D. Roles, permissions, admin panel

| # | Takraav | Faisla | Status |
|---|---|---|---|
| C25 | v1 "ADMIN → sab (bypass)" vs Sep "sirf main admin sab" vs v2 GLOBAL_ADMIN | **GLOBAL_ADMIN** (`is_global_admin`) = bypass. ADMIN = role_permissions + jo global admin de. Koi apne paas se zyada permission kisi ko nahi de sakta | ✅ |
| C26 | Kaun staff banaye: v1 "ADMIN sirf CLI ya dusra ADMIN"; v2 "ADMIN sirf GLOBAL_ADMIN" | ADMIN banana/hatana = **sirf GLOBAL_ADMIN** (+ `allow_admin_creation` switch). SUPERVISOR/RIDER = GLOBAL_ADMIN ya ADMIN (`staff.create`); SUPERVISOR rider bana sake sirf `staff.manage_riders` se | ✅ |
| C27 | "Aakhri ADMIN" lock vs "main admin ko koi band nahi kar sakta, khud bhi nahi" | Dono: owner ka global admin account **protected**; system me hamesha ≥1 ACTIVE GLOBAL_ADMIN | ✅ |
| C28 | Panel ki bhasha: v1 Hindi-first; Sep "staff panel poora English"; v2 "Hindi + English toggle" | **Har screen dono bhasha** (toggle, profile me yaad). Default: customer/rider/seller/worker/doctor = Hindi; admin/supervisor = English. Staff strings bhi i18n file me (hardcode nahi) | ✅ 10 Dec |
| C29 | Owner (8 Dec): "global admin se **kuch bhi** edit/disable/remove" vs OTP config unchanged + `otp_driver` env-locked | OTP/SMS: panel me **dikhe (status), badle sirf env se, sirf owner**. Claude kabhi nahi badlega | ✅ 10 Dec (owner rule 6 se) |
| C30 | "Kuch bhi panel se" vs bootstrap secrets | **Sirf env:** DB_*, JWT_SECRET, JWT_REFRESH_SECRET, APP_SECRET, EDGE_SECRET, SETTINGS_ENC_KEY (jo DB ko hi bachate hain). **Baaki har integration** (Cashfree, FCM, VAPID, SMTP, TURN, map tiles, social, brand, UPI) panel se, encrypted | ✅ technical |
| C31 | "Kuch bhi hatao (remove)" vs kanooni record | Order, payment, invoice, wallet ledger, audit/activity log, KYC (retention tak) **kabhi hard-delete nahi** → "hatao" = archive/hide/soft-delete. Customer account delete = anonymize (Play policy, bana hua) | ✅ legal |
| C32 | UI ki likhai (labels) panel se badle? | Haan: **text override** — global admin kisi bhi i18n key ka Hindi/English text badal sake (allowlist, plain text, cache) | ✅ 10 Dec |
| C33 | Token kahan: v1 "access token memory me" | Web: dono token **httpOnly cookie** (BFF), socket ke liye 15-min token page memory me; app: Keychain. localStorage kabhi nahi | ✅ ASSUMPTIONS A6 |
| C34 | Rider ko customer ka number (v1 "Customer info") vs v2 "number kahin nahi" | Rider ko **naam + pata + map**, number nahi; baat **in-app call/chat** se | ✅ 7 Dec |

## E. Public info, UI, SEO

| # | Takraav | Faisla | Status |
|---|---|---|---|
| C35 | Phone public: v1 sorry screen "फ़ोन पर ऑर्डर", footer NAP, sticky call strip, login "सीधे हमें कॉल करें", app profile number | **Kahin public number nahi** — P2.6 me sab hatao; tab tak sampark = email, P6 me helpdesk chat + in-app call. LocalBusiness JSON-LD me `telephone` nahi, address + email rahega | ✅ v2 + 10 Dec |
| C36 | Footer: Sep "sirf 3 cheez / ek line" vs v2 testimonials + social + partner links + dukan patti | v2 jeeta: har footer block global admin se on/off; compact; patti lazy-load | ✅ 8 Dec |
| C37 | Design tokens: v1 green/#f6f8f6; Sep gold #CBA954 + #F5F2E9; Sep H #F7F5F0; mobile `em700 #215e3d` | **Ek token source** (`packages/shared-types` design tokens): bg `#F7F5F0`, card `#FFFFFF`, ink charcoal, muted green accents, primary `#166B3C`. Web + app dono isi se | ✅ 7 Dec |
| C38 | Home HTML budget 50 KB vs abhi 61 KB + naye blocks (testimonials, patti, "आपके लिए") | Budget wahi; neeche ke blocks lazy/streamed; har PR par naap | ✅ |

## F. Documentation, code niyam

| # | Takraav | Faisla | Status |
|---|---|---|---|
| C39 | Owner (Sep H): "code, comment, data me kisi AI/assistant ka naam nahi" vs commit me AI attribution | Product code, comment, UI, data, robots.txt, commit message — **kahin AI naam nahi**. Sirf `docs/DEV_LOG.md` (owner ne maanga) me likha ho ki kaam kaun kar raha hai | ✅ 10 Dec |
| C40 | `TEST_REPORT` RBAC-04 (403) vs A5 (404) | Assignment par 403, baaki resource par 404 | ✅ ASSUMPTIONS A1 |
| C41 | Staff routes `@Roles('ADMIN')` vs RBAC-06 (grant ke baad supervisor 200) | Role layer ADMIN+SUPERVISOR, asli rok `@RequirePermission` | ✅ ASSUMPTIONS A2 |
| C42 | Order item quantity INT vs taul (900 g) | Quantity INT; taul ka farak `final_line_total` se | ✅ ASSUMPTIONS A4 |
| C43 | Permission count "31/34" | Count fix nahi — DB me jo seeded hain wahi; naye permission migration se, ROLE_PERMISSION_MATRIX update ke saath | ✅ |


## H. 10 Dec 2026 — owner ke edits (v3.1) aur unke takraav

| # | Takraav | Faisla | Status |
|---|---|---|---|
| C44 | Online payment: v1/v3 UPI direct (HDFC VPA + UTR verify) vs 10 Dec "UPI aur saare online option Cashfree se" | Saare online option **Cashfree** se (har option panel se on/off). UPI direct **sirf Cashfree live hone tak**, phir band; purane UPI orders ka verify/record screen rahega | ✅ 10 Dec |
| C45 | Chat/call: v3 "order chat customer↔rider↔admin" vs 10 Dec "sab sirf customer care se" | **Customer care hub** (sabse naya upar). Sab customer care se; care sabse. **Apvaad:** rider apne active order ke customer ko in-app call (number chhupa), order khatam → band. Customer↔seller, seller↔rider seedha nahi | ✅ 10 Dec |
| C46 | "MRP DB me bhi nahi" vs additive-only migration | Code MRP na padhe, na likhe (naye offers me MRP nahi). Purana `mrp` column hatana = destructive → owner approval + 2-step, baad me | ✅ 10 Dec |
| C47 | Versions: v3 Node 24 / Next 15 / RN 0.81 vs 10 Dec Node 26 / Next 16 / RN 0.88 / Socket.IO 4.8.4 | Naya **P2.0 Platform upgrade abhi** (P2.4 se pehle). RN 0.82+ sirf New Architecture → location library + native alert modules badalne/jaanchne; Next 16 → `proxy.ts`, async APIs, ESLint CLI; APK + emulator test zaroori. Socket.IO "4.8.x latest patch" (4.8.4 npm par maujood hone ka sanket, register me pakka karna) | ✅ 10 Dec |
| C48 | Push: v3 "Claude kabhi push nahi" vs 10 Dec "Claude push kar sakta hai" (aur usi section me purani line) | Claude **sirf `v2-pN` branch** push karega; `main` nahi; staging build/deploy owner | ✅ 10 Dec |
| C49 | "Argon2id password hashing, server sessions" vs project me koi password nahi (OTP only), OTP hash niyam 6 | Argon2id sirf naye secret-hash ke liye; OTP hash jaisa hai; session = JWT + DB refresh sessions (bana hua) + CSRF token BFF par | ✅ 10 Dec |
| C50 | GLOBAL_ADMIN "UI/UX, DB aur backend sab control" vs suraksha | Sab control **panel features se**; raw SQL/shell console panel me kabhi nahi | ✅ 10 Dec |
| C51 | Image: "10–20 KB, owner size tay kare" vs 10 Dec "15–20 KB strict, dimension Claude set kare" | **600×600 WebP, 15–20 KB** (quality auto-tune), grid thumb 300×300 isi se; K1 band | ✅ 10 Dec |
| C52 | Dawai/doctor app me band (Play personal account) vs 10 Dec "organization account ban gaya" | App me bhi chal sakte hain — alag `_app` flag; health declarations ke baad on | ✅ 10 Dec |
| C53 | COD control: v3 product/offer/vertical/ilaka/samay vs 10 Dec "category-wise bhi" + "har category ke store hours" | PaymentRules me **category COD** jodo; **category store hours** (A53); band category → agla khula slot | ✅ 10 Dec |
| C54 | Building material: v3 sirf "COD nahi" vs 10 Dec "8–24 ghante, 8 h slot charge ke saath, 24 h slot" + page par registration/listing | Category-wise slots (A38/A54); 24 h slot charge default 0 (K6); registration + list button category page par | ✅ 10 Dec |
| C55 | Location: v1 A8 (village-first, GPS optional) vs 10 Dec §11 (pin pushti zaroori, India boundary, approach point, OSRM) | Dono: village-first gate wahi; har naye pate par **pin pushti** (GPS ≤500 m se sujhav, warna gaon ka center); checkout par saved pin ki pushti ek tap; active gaon + pin zone ke bahar → order + admin flag (A8 niyam 1); sakht validation server par (A52) | ✅ 10 Dec |
| C56 | Referral: A22 (amount setting, kai guard) vs 10 Dec "₹10, koi bhi safal kharid" | ₹10 default (panel se); "safal" = pehla DELIVERED + PAID order; A22 ke fraud guard bane rahenge | ✅ |
| C57 | Seller notification: v3 sirf notify vs 10 Dec "seller phone par ring wala on-screen alert" | Rider alert jaisa (urgent channel, ring, accept) — alerts module reuse | ✅ 10 Dec |
| C58 | Load: 50–100/din vs 50–300/din | 50–300; design 5x tak na atke; budget wahi | ✅ 10 Dec |
| C59 | Bike taxi: "legal check pehle" vs "legal check admin panel se, flag se on/off" | Legal record (permit/insurance doc, tareekh) admin panel me; feature flag global admin; K3 band | ✅ 10 Dec |

| C60 | Seller payout: Cashfree Payouts vs manual; rider/worker kamai | **Manual**: admin bank se seller, worker, delivery boy, rider ko 24–48 h me bhejta hai; system ledger + "bhejna baaki" list + 24 h yaad / 48 h alert + "भेज दिया" (rakam, UTR, kisne) + audit + statement | ✅ 10 Dec owner |
| C61 | Delivery samay / dukaan ka samay / COD: v3.1 category-level vs owner "har category AUR har product" | Kram **product → category → vertical → global**; product par "अभी दुकान बंद है — {समय} बजे खुलेगी"; customer ko gaon samay aur product samay me jo zyada wo dikhe | ✅ 10 Dec owner |

## I. 10 Dec 2026 (shaam) — P2.0 baseline me mile

| # | Takraav | Faisla | Status |
|---|---|---|---|
| C62 | Live (`main`) aur `v2-p2` par **next 15.5.4** — CVE-2025-55182/66478 (bina login RCE, CVSS 10, khula exploit) + `npm audit` prod deps 5 critical / 16 high (proxy-addr IP spoofing, multer, engine.io/ws, sharp/libvips, zod) vs kram "pehle P2.0 → P2.4…" (bada upgrade, kai din) | Sujhav: `main` se **alag security hotfix** — sirf patch-version bump (next 15.5.x latest, react 19.1 patched, express/proxy-addr, multer, socket.io 4.8.4, sharp, zod), koi feature/code nahi → test → staging → owner haan → production; live logs check + secrets rotate. Phir P2.0 | ✅ **Owner 10 Dec 22:06: alag hotfix NAHI** — P2.0 upgrade ko prathmikta (Next 16.5 + patched deps isi me aayenge; live par fix P2.0 production deploy ke saath) |
| C63 | Owner: "React Native 0.88" vs npm par 0.89.0 stable bhi aa gaya | Owner ka 0.88 — **0.88.2** (aakhri patch). 0.89 baad me alag kaam | ✅ (owner ka shabd) |
| C64 | MASTER §3 "NestJS 11", TS strict vs npm par NestJS 12 aur TypeScript 7 aa gaye | P2.0 me **major nahi**: NestJS 11 aur TS 5.9 ka aakhri patch. Badalna = owner ka naya faisla | ✅ (MASTER §3) |
| C65 | `vps-build` repo ki `infra/docker/*.Dockerfile` pehle uthata hai, warna VPS par `vps-setup.sh` ki copy — par PC repo me `infra/docker/`, `infra/ci/docker.yml`, `.dockerignore` **untracked** (git me nahi), Node 24 image | P2.0 slice 1 me Node 26 ke saath **commit** (ek source of truth). VPS par koi script nahi badlegi | ✅ technical |
| C66 | MASTER §10 home JS hard budget **150 KB gzip** vs owner ka Next 16 (C47). Naap (sandbox, same data, `scripts/measure-home.cjs`): Next 15.5 = **146 KB**, Next 16.5 Turbopack = **175 KB**, Next 16.5 webpack = 179 KB. Badhat poori framework ki hai (react-dom chunk 53→63 KB, Next client runtime 45→67 KB); hamara apna code wahi | Next 16 (owner faisla) + Turbopack rakha. Budget toota hua darj; P2.4 me apna JS ghatana (home ke client components, lazy blocks). Budget ko 150 par rakhna hai ya framework ke hisaab se badalna — **owner se poochha** | ✅ owner 11 Dec 12:52: **hard budget 160 KB** (Next 16 rahega, saare features rahenge). Pehle (06:00) 150 kaha tha; naap ke baad (framework akela ~141 KB, apna code ~17 KB) 160 tay. Lakshya ≤150 phir bhi, bina feature hataye |
| C67 | MASTER §14 "APK + owner ke PC ka emulator (release/bada milestone se pehle)" vs owner 11 Dec "main APK bana kar haath se test nahi karunga — Claude khud kisi aur tareeke se, accuracy ke saath, kam token/samay" | Do parat: (1) har badlav par app-web-harness (sandbox); (2) native/release jaanch **GitHub Actions emulator** (Android 13, KVM, free — repo public) + Maestro flows + native checks, `v2-*` push par apne-aap, nateeja Job Summary table — Claude `gh` se padhta hai, fail par hi artifacts. Owner ka kaam sirf ek baar 3 secrets. Asli gaon ka GPS/network field test baad me | ✅ 11 Dec owner |
| C68 | MASTER §10 "page `#F7F5F0`, card `#FFFFFF`" vs owner (11 Dec 04:00): "website background aur card ka colour pure white" | **Page + card dono `#FFFFFF`** (sabse naya owner faisla). Card ko page se line + shadow alag karte hain; `paper-2` (`#f3f2ee`) sirf skeleton/quiet band. Ek hi jagah badla: `design-tokens.ts` → web + app dono | ✅ 11 Dec |
| C69 | §11.3 "GPS kabhi khud final nahi, pin ki pushti zaroori" vs **live Play app** (purana version) GPS reading ko seedha pata ka pin bhejta hai | Server purane payload ko todta nahi: pin `LEGACY` (bina pushti) likha jaata hai, admin "Pin review" me dikhta hai; naya web/app hamesha map + "यही सही जगह है" se bhejta hai. Checkout par `locationConfirmed:false` = 422, na bheje (purana app) = chalne do, snapshot me 0 | ✅ technical (purane customer ka order na ruke) |
| C70 | Maujooda code map pin ko `gps_accuracy_m = 0` ("exact") likhta hai vs §11.4/11.6 "haath ke pin ko GPS accuracy wala mat batao", DEVICE_FIX alag | Map/haath ke pin par `gps_accuracy_m = NULL`; device ki reading `location_fixes` me alag; pin ka source **server tay karta hai** (pin = reading → GPS_CONFIRMED, warna MAP_PIN) — client ki baat nahi maani jaati | ✅ (§11 sakht) |
| C71 | A8.6 zone save khula ring **chup-chaap band** kar deta hai, sirf ek ring vs §11.5/11.11 "khula/malformed reject, chup-chaap theek nahi; Polygon/MultiPolygon + holes" | Server khula ring **reject** (kaunsi ring) karta hai; web zone editor ring khud band karke bhejta hai (dikhta hua kaam, client ka). Polygon + MultiPolygon + holes dono jagah (save + serviceability). A8.6 ke baaki niyam wahi | ✅ (jo zyada sakht) |
| C72 | K7 India boundary "Natural Earth/OSM" — 1:10m generalised outline par Kochi (0.7 km), Kanyakumari, Rameswaram (2.3 km) jaise kinare ke Indian point bahar aate hain | Natural Earth 1:10m (world-atlas 2.0.2, ISC) repo me versioned + **5 km buffer**. Ye sirf guardrail hai; asli faisla service area karta hai. Seema ke paas ka videshi point (jaise Nepal border se 2.5 km) buffer me aa sakta hai — service area use rok deta hai. Natural Earth de-facto seema dikhata hai; UP service par asar nahi | ✅ technical |
| C73 | §3/§11.8 "self-host tiles" vs abhi seedha `tile.openstreetmap.org` (web), app me map hi nahi | Abhi: tile URL + attribution Global Admin setting (`map_tile_url`, default OSM) — hardcode nahi; app me wahi bina-library tile map. Self-host tiles + OSRM = VPS par naya service (RAM/disk) → **P5 me owner approval** ke saath naap kar. OSM tile policy: kam traffic theek, bhaari use par block ho sakta hai — isliye P5 se pehle badalna | ✅ technical, P5 me owner |
| C74 | Web map pin `Math.round(x·1e6)/1e6`, `mapsUrl/navUrl` `toFixed(6)` vs §11.7 "kabhi round nahi, DB hi sach" | Rounding hata: client poori value bhejta hai, DB DECIMAL(10,7) rakhta hai, API/link me **DB ki string jaisi ki taisi** | ✅ (§11.7) |
| C75 | §2 "phone number kahin public nahi" vs aaj ka kaam: dukaan ka number (call strip, header, sorry screen…), customer ko rider ka aur rider ko customer ka number; in-app call P6 me | **Owner faisla 17 Dec:** do Global Admin switch (owner-only, audit, DB me): `show_support_phone` **OFF** (number API se bhi nahi jaata; WhatsApp + email dikhte hain) · `share_phone_rider_customer` **ON** jab tak P6 in-app call chal kar jaanch na jaaye, phir owner OFF kare (OFF = number API response se hi hat jaata hai). Website + app + JSON-LD sab jagah ek jaisa; app ke build me hardcoded number hataya | ✅ owner 17 Dec |
| C76 | §5.4 "secrets AES-256-GCM, SETTINGS_ENC_KEY" vs maujooda code APP_SECRET se bani chaabi (enc:v1) | `SETTINGS_ENC_KEY` env me ho to naye secret `enc:v2` (alag chaabi); purane v1 padhe jaate rahenge; env na ho to sab pehle jaisa. Owner VPS `.env` me key jode tab se laagu (badalni nahi — warna panel ke secret dobara bharne honge) | ✅ technical |
| C77 | §5.2 "integrations panel se" vs push keys sirf `.env` me (FIREBASE_SERVICE_ACCOUNT file path, VAPID) | Panel pehle, `.env` fallback: Web Push (public+private dono panel me ho tab) aur Firebase JSON panel se (encrypted). SMTP/TURN ke field abhi bane, istemal P6 se. OTP sirf status (rule 6) | ✅ technical |
| C78 | Settings form se `center_lat/lng` (dukaan ki jagah) seedha badal sakte the — zone jaanch bypass | Ab ye "system" key: sirf Admin → Locations (map + zone jaanch + audit) se. Risky keys (COD, gateway, number privacy, maintenance…) ke liye API khud "confirm" maangta hai (409) — web, app, script sab ko poochhna padega | ✅ technical |
| C79 | A33 kehta tha saare products `seller_offers` me copy (live data migration + approval) | **Owner 17 Dec: product hi default offer.** `products.price/stock_qty/cod_enabled` = Fatanpur Bazaar ka offer; `seller_offers` me sirf dusri dukaanein. Koi live data copy nahi, production migration sirf naye khaali tables + ek default seller row | ✅ 17 Dec |
| C80 | A37: kai dukaan = order group + har dukaan alag order, ya ek rider kai pickup? | **Owner 17 Dec: ek order, ek rider, kai pickup.** Har `order_items` row par `seller_id/offer_id/seller_name`; rider ko har item ke saath dukaan ka naam. `order_groups` ki zaroorat nahi | ✅ 17 Dec |
| C81 | Kai dukaan par delivery fee / min order | **Owner 17 Dec: poore order par ek baar** (AreaRules jaisa abhi) | ✅ 17 Dec |
| C82 | Card par "{dukaan} से" har card par? | Sirf jab best offer **dusri** dukaan ka ho; default seller ke liye kuch nahi badla (shor nahi). Product page par "दूसरे विक्रेता (n)" sirf n ≥ 1 par | ✅ technical |
| C83 | A35 "staff seller ka price kabhi nahi" — par seller panel P7 me aayega, tab tak price kaun likhe? | P7 tak staff seller ka bataya price likhta hai: sirf `products.price_change` permission, audit `offer.price_change`, aur price badalte hi offer **PENDING** (dobara manzoori). P7 me ye rasta seller panel le lega | ✅ technical |
| C84 | Sellers/offers ki permission alag? | Abhi maujooda `products.view` (dekhna) + `products.manage` (jodna/manzoori/pin) + `products.price_change`. Naye permission codes P7 (seller panel) ke saath | ✅ technical |
| C85 | A36 variants table (owner 17 Dec: alag table) — product row ka apna unit/price/stock kya bane? | **Product row = base pack** (C79 jaisa). `product_variants` me sirf **dusre** pack. `variant_id NULL` = base pack har jagah (cart, order, offer, inventory). Koi live data copy nahi | ✅ 17 Dec |
| C86 | Pack ka daam kaun badle? | Pack banana `products.manage`; baad me daam badalna `products.price_change` (product jaisa). Pack kabhi hard-delete nahi — `is_active=0` (purane order/cart usi ko point karte hain) | ✅ technical |
| C87 | Card par kai pack: Blinkit jaisi sheet (home JS +) ya product page? | Card par "{n} विकल्प" **link** → product page ke chips. Home JS budget (160 KB) me sheet ki jagah nahi; link ka script 0 | ✅ technical |
| C88 | "पूछताछ करें" (owner 17 Dec: form → admin list) — bina login? kaun dekhe? | Sirf login ke baad (number login se, form me nahi). 5/ghanta. Staff `customers.view` se dekhe/badle. P6 me customer care se judega | ✅ 17 Dec |
| C89 | P2.5a me product-level COD/samay/khulne ka niyam sirf API me tha, admin screen nahi (DoD adhoora) | P3b me product admin page (web) + app (Sellers → ek product) par "इस सामान के नियम" + kharid on/off | ✅ technical |
| C90 | Product page par purana MRP strike + "% छूट" abhi bhi (web + app) — C09 ke khilaaf | Hata diya. Sirf selling price | ✅ C09 |
| C91 | Review par grahak ka poora naam (gaon chhota — naam + shikayat se pehchaan) | Sirf **pehla naam** dikhe (API hi kaatta hai) | ✅ technical (privacy) |
| C92 | Filter kaun-se? | Daam "₹50/100/200/500 तक" (product ka apna daam) + "4★ और ऊपर" + maujooda sort. Web par sirf link (JS 0, filtered page ka canonical = category). Brand/COD filter baad me jab data ho | ✅ technical |
| C93 | App product screen review me `customerName`/`id` padhta tha jo API bhejta hi nahi (khaali naam) | API ka asli shape (`name`) — theek kiya | ✅ bug |
| C94 | Purani product photo (200/600/1200) ka kya? | Jaisi hain waisi (live data — badlav bina approval nahi). Nayi upload par hi 600 + 300. Purani ko naye size me badalna = alag kaam, owner approval + backup ke saath | ✅ technical (niyam 5) |
| C95 | 15–20 KB ki seema bhaari photo (shor/noise) me na aaye to? | Quality 82 → 34 tak ghatao; sabse niche wali bhi badi ho to wahi rakho (test: noise photo 20.2 KB). Upload rok kar admin ko atkaana nahi (§18.2) | ✅ technical |
| C96 | Dukaan ka video kaise chale (3G, privacy, CSP)? | Sirf YouTube link (service pehle se jaanchta hai); page ko sirf id; web par dabane tak kuch load nahi, phir youtube-nocookie; app me YouTube app/browser. Switch `seller_video_enabled` | ✅ technical |
| C97 | Footer: owner ka purana niyam "sirf ek patli line" vs MASTER v3.1 "footer: testimonials, social, partner links, dukan patti" | Footer line jaisi thi waisi; naya saman uske **theek upar ek band** me. Owner chahe to band hata/badal sakte hain (do switch) | ⚠️ owner ko bataya |
| C98 | Dukan patti "sticky" | Neeche pehle se bag bar (aur call strip ki jagah) chipki hai; 320 px phone par teesri chipki patti saaman dhak degi → patti footer ke upar, chipki nahi, apne-aap chalti. Sticky chahiye to owner bataye | ⚠️ owner ko bataya |
| C99 | Dukan page par kaunsa daam? | Usi dukan ka offer (sabse sasta nahi) — grahak ne dukan chuni hai. Default dukan = product ka apna daam. Baaki listing me best offer jaisa tha | ✅ technical (A37) |
| C100 | Dukan ki public jaankari | Sirf naam, gaon, rating, saaman ginti. Pata, phone, pin, id kabhi nahi (§2, §11.13) | ✅ technical |
| C101 | App Home ke gaon chips par "x किमी" dikh raha tha | §7 "Km customer ko kabhi nahi" — hataya | ✅ bug |
| C102 | Dukan list kitni taaza? | 5 min cache (nayi dukan/stock 5 min me dikhe); har dukan ki ginti ek query | ✅ technical |
| C103 | App me patti kaise chale (2–4 GB phone) | Native driver animation (JS par bojh nahi), ungli rakhte hi rukti, "reduce motion" par khadi | ✅ technical |
| C104 | Purane Cashfree code me signature "ts.body" + seconds maana gaya tha; refund ko sirf cf payment id | Cashfree docs (Dec 2026) ke hisaab se ts+body bina dot, ms timestamp, client secret se; refund `orders/{hamara order no}/refunds`. Unit + integration test asli format par | ✅ bug (bina iske har asli bhugtaan reject hota) |
| C105 | "QR alag on/off" (§5.2) | Cashfree ke page par QR UPI ka hi hissa hai — alag band nahi ho sakta; "UPI (ऐप + QR)" ek switch. Card = credit+debit ek switch | ⚠️ owner ko bataya |
| C106 | Paid kab maana jaye | Sirf signed webhook ya server ka Cashfree se poochhna (reconcile); client ka kuch nahi. Order row lock — webhook aur reconcile saath aaye to bhi ek hi baar | ✅ technical (§8) |
| C107 | Purana UPI kab band | Cashfree gateway taiyar + mode PROD = band; `upi_direct_keep_after_live` se owner rakh sake; TEST mode me chalu rehta hai (testing ke dauran grahak atke nahi) | ✅ owner 10 Dec |
| C108 | App checkout wallet `/wallet` maang raha tha (404) | `/users/me/wallet` — app me checkout par wallet ab dikhega | ✅ bug |
| C109 | App me Cashfree kaise (native SDK?) | Native SDK nahi (New Arch jokhim, app size) — phone ka browser hamare /pay/s page par; wapas aane par order screen server se jaanchti hai | ✅ technical |
| C110 | Cashfree API version | Setting `cashfree_api_version` (default 2025-01-01; naya 2026-01-01 bhi hai) — Global Admin badal sake | ✅ technical |
| C111 | Bikri me kaunse order gine | Sirf DELIVERED/COMPLETED, tareekh = order rakhne ka din (IST). Paisa (finance) us din jis din aaya/lauta | ✅ technical |
| C112 | Report me grahak ki jaankari | Naam + phone ke aakhri 4 ank; customers.view chahiye; export bhi audit me | ✅ technical (§2 privacy) |
| C113 | Refund ka rasta kaise pehchane | refund_ref 'WALLET' = wallet; gateway + 'rf-…' = Cashfree; baaki = haath se (UPI/bank). Aadha refund kai baar ho to aakhri tareekh par jod | ✅ technical |
| C114 | Slot ka charge (A54 `bm_fast_fee`/`bm_slow_fee` settings) | Charge slot row par hi (Admin → Delivery slots): khaali = area ka normal delivery fee, number = uski jagah (0 = muft). Alag settings nahi — ek jagah se badle | ✅ technical |
| C115 | Cart me alag-alag set wale saaman | Poore cart ka ek set — jiska sabse tez slot sabse dheema (building material cart = building delivery). Alag order me todna P7 multi-seller ke saath | ✅ technical |
| C116 | Building material category abhi nahi (P9) | Set taiyar hai; category banne par admin us par set lagaye — migration kisi category ko nahi badalta (live data) | ✅ niyam 5 |
| C117 | Notification me "naam" (MASTER §9: customer/seller/rider naam) | Sirf naam — phone kabhi nahi (§2). Customer ko rider ka naam, rider ko customer + dukaan ka naam, admin ko customer + gaon; har sandesh me IST samay "18/12 06:43" | ✅ technical |
| C118 | ~~Map/routing container~~ → C121 dekhein (owner 18 Dec) | Ek shared `geo` service: Valhalla (tile on-demand, memory-mapped) + India PMTiles (sirf dikhne wale tile). OSRM nahi (poora data RAM me). Tiles VPS ke bahar banenge. Design `docs/design/GEO_SHARED.md`; VPS par banana = owner approval (§1.15) | ⏳ owner approval |
| C119 | Rider maps (P5b) bina map SDK | Web + app dono me hamare raster tiles + SVG (pin wahi DB string). Rasta: `routing_provider` STRAIGHT default; VALHALLA sirf geo service + owner approval ke baad. Valhalla ki line (precision 6) sirf drawing ke liye — pin hamesha DB se. Unverified approach point = sirf marker, rasta pin tak | ✅ technical |
| C120 | ✅ owner 18 Dec: P6 me theek hoga — tab kahin bhi kisi ka number nahi dikhega, chat + call sirf app/website ke andar. Tab tak jaisa hai. (Pehle: Rider card par customer ka phone number dikhta hai (purana v1) — MASTER §8 "customer naam (number nahi)" + §9.1 in-app call | Abhi **nahi badla**: in-app call (P6) se pehle hataya to rider ke paas customer tak pahunchne ka rasta nahi bachega. Owner tay kare: (a) P6 tak rahe, (b) abhi hatao + customer care se baat) | ✅ owner (P6) |
| C121 (C143 ne badla) | Map/routing kahan (owner 18 Dec, C118 ki jagah) | Har project ke apne stack me `geo` service (profile `geo`, off jab tak install na ho), sirf us project ka state — Fatanpur = UP. Poora India sirf tab jab alag shared container bane. Tiles VPS ke bahar bante hain (`tools/geo/build-tiles.sh`), VPS par `fb-geo.sh` (checksum + rollback) | ✅ owner |
| C122 | Plans kaun banata hai, customer kya chunta hai (owner 18 Dec) | Admin plan banata hai aur saaman daalta hai (web + app). Customer: rozana / ek din chhodkar / do din chhodkar (`plan_gap_options` 1,2,3 — panel se) aur subah ya shaam. Plan ke din (7/30) wahi; deliveries = ceil(din ÷ gap), utna hi paisa. Poora paisa pehle (Cashfree), keemat pakki (subscription_items) | ✅ owner |
| C123 | Plan ki delivery kaise jaaye | Har din ek **aam order** (rider pool, tracking, OTP) — `payment_method = PLAN`, PAID, delivery fee 0 (owner: free). ENUM me `PLAN` aakhir me joda (in-place, purane rows/code par asar nahi). Payments ka cancel-refund hook PLAN order ko skip karta hai — paisa plan me lautta hai, wallet me dobara nahi | ✅ technical |
| C124 | Cancel (owner: kabhi bhi; agle din order nahi; admin paise lautaye) | Cancel ke baad koi naya order nahi banta; aaj ka bana hua order chala jaata hai. Bache paise = diya − istemal → "Refunds due" queue → admin wallet me ya bank/UPI (reference zaroori) se lautata hai, ek hi baar, audit | ✅ owner |
| C125 | Kisi din saaman na ho | Wo saaman us din nahi jaata, uske paise plan me jama; plan poora/band hone par refund me jud jaate hain. Kuch bhi na ho to us din order nahi, customer ko sandesh | ✅ technical |
| C126 | Plan ka bhugtan sirf online | Cashfree se (COD/plan-ke-liye-UPI-direct nahi). Production me Cashfree chalu hone tak plans flag OFF rakhein. Bina bhugtan plan 2 ghante baad EXPIRED. Sandbox me namune ke 3 plan (sirf dev DB) | ⏳ Cashfree live ke saath |
| C127 | Customer care chat (P6a, MASTER §9.1) | Har insaan ka ek thread; customer/seller/rider/worker/doctor sirf customer care se baat karte hain, customer care (`support.manage`) kisi se bhi. Live = Socket.IO (server `ops:support` / `user:<id>` room join karata hai) + 15 s polling fallback. Sirf plain text (control/direction characters hataye), 1000 akshar, 30 sandesh / 10 min. Hub me naam, role, gaon — phone kabhi nahi. Customer ko staff ka naam nahi, sirf "कस्टमर केयर". Feature flag OFF tak band | ✅ technical |
| C128 | `support.manage` kisko | GLOBAL_ADMIN ko hamesha; naye scoped admin ke starter set me bhi (customer care manager ka kaam); supervisor ko sirf grant se | ✅ technical |
| C129 | Kaun kisse chat/call (owner 19 Dec) | Customer ↔ customer care (admin dashboard). Seller → customer aur rider (delivery boy = bike rider bhi) → customer **sirf order/ride chalu rehne tak** (deliver/cancel par band, "ORDER_OVER"). Customer care → kisi se bhi, kabhi bhi. Customer ↔ customer, seller ↔ rider: nahi. MASTER §9.1 ki purani "customer ↔ seller nahi" line isse badli | ✅ owner |
| C130 | Order chat kaun shuru kare (C135 ne badla) | Owner ke teer (Seller > Customer, Rider > Customer) ke hisaab se seller/rider shuru karte hain; customer usi chat me jawab de sakta hai. Call bhi sirf seller/rider → customer, customer → customer care, customer care → sab. (Badalna ho to ek line ka badlav) | ✅ assumption — owner dekh lein |
| C131 | Online hone par hi chat/call (owner 19 Dec) | "Online" = login + app/website khula: app socket + 45 s ping (app aur website dono), `presence_timeout_sec` (75 s). Saamne wala offline → likh/call nahi sakte, saaf sandesh. Global Admin `chat_offline_send_enabled` se offline chat chalu kar sakte hain (call nahi). Customer care "online" = koi bhi support.manage wala online | ✅ owner + setting |
| C132 | Read tick (WhatsApp jaisa) | ✓ bheja · ✓✓ pahunch gaya (saamne wale ka app/website ne le liya) · neela ✓✓ padh liya (chat khuli). Receipts socket se turant, polling se bhi | ✅ owner |
| C133 | Ek conversations table (P6a ki support tables ki jagah) | `conversations` (SUPPORT / ORDER_SELLER / ORDER_RIDER / RIDE) + `conversation_messages` (delivered_at, read_at) + `calls` (P6b ke liye). P6a ka data copy (migration 035); purani `support_*` tables khali chhodi — hatana baad me owner approval se | ✅ technical |
| C134 | Voice call 2 min (owner 19 Dec) | Sirf awaaz, `call_max_seconds` 120 (panel se), us ke baad server khud kaat dega. P6b me banega; TURN (coturn) VPS par owner approval se | ⏳ P6b |
| C135 | Dukaandar ↔ customer koi baat nahi; customer bhi shuru kar sake (owner 19 Dec) | Seller ↔ customer chat/call **band** — koi bhi issue customer care dekhega aur customer ki taraf se dukaandar se (seller ka customer-care thread) baat karke suljhayega. Rider ↔ customer: **dono taraf se** shuru (chat + call), sirf delivery/ride chalu rehne tak. C130 ki "sirf seller/rider shuru karein" wali baat isse badli; `ORDER_SELLER` kind sirf purane data ke liye, hamesha band | ✅ owner |
| C136 | Voice call ka dhancha (P6b) | Sirf awaaz (WebRTC), number kahin nahi. Kaun kise call kare = chat ke niyam (C129, C135) + dono online. Ghanti `call_ring_seconds` (30) par apne aap band, uthne ke baad `call_max_seconds` (120) par **server** kaat deta hai (phone kuch bhi kare). Customer ki care-call saare online customer-care staff ko bajti hai, jo pehle uthaye uski. Ek samay ek hi call (busy). Call record **nahi** hoti — sirf log (kaun, kise, kab, kitni der) → admin "Call log". Feature flag `voice_call` (default OFF) | ✅ owner niyam + technical |
| C137 | ~~TURN relay alag chhota project `/srv/fbturn`~~ → C139 ne badla | coturn kisi app project ke compose me nahi — alag project, production aur staging dono Global Admin → Integrations se isi ko use karein (ek hi port 3478 do baar nahi khul sakta). Sirf short-lived HMAC credential (login ke bina relay nahi), private network me relay band (SSRF nahi), user/total/bandwidth seema. Owner `fb-turn.sh install` chalata hai (approval ke baad); `rollback` se band + ports band. STUN ka default 035 me Google ka free public STUN hai — TURN lagne ke baad apne server ka STUN daal dein (script batata hai) | ⏳ owner approval |
| C138 | App me call agle slice me (P6b-2) | App ke liye `react-native-webrtc` (native library) chahiye → APK + emulator test zaroori (MASTER §14). Isliye P6b me API + website; flag OFF rehta hai jab tak app bhi tayyar na ho (§15 — dono me ho tabhi "poora") | ✅ technical |
| C139 | Ek saajha call relay sab projects ke liye (owner 19 Dec) | `/srv/callrelay` (coturn), pata `turn.shrigwal.com` (DNS owner banayega). Har project **aur** har mahaul ek "tenant" — apna naam + apna secret (`fbprod`, `fbstaging`, …), SQLite me; ek ko radd karne se baaki chalte rahte. Sirf short-lived credential (`expiry:tenant-user`, HMAC). Host network (ufw hi tay kare kya khula; Docker port publishing ufw ko bypass karta hai), sirf public IP par sunta hai, private network me relay band. Seema: RAM 128m (badal sakte), CPU 0.5, ek session ~2 Mbit/s (video bhi), poora relay ~24 Mbit/s. Nigrani: vps-health har 5 min (`/srv/*/health-check` hook) + `usage` (kul + har tenant). `check`/`selftest`/`loadtest`/`rollback` (band hone ki jaanch ke saath) script me. Owner hi chalata hai | ⏳ owner approval + DNS |
| C140 | Call ka code dusre projects me bhi chale | `packages/shared-types/src/call/` — `CallPeer` (browser + React Native, audio ya video) aur `turnCredential()` (server). Baaki package se koi import nahi, apna README — dusra project folder copy kare. Fatanpur: sirf audio (C136). Alag npm package abhi nahi (Dockerfile/lockfile ka jokhim); doosra project aaye tab nikalenge | ✅ technical |
| C141 | App me call (P6b-3) | `react-native-webrtc` 155.0.2 (New Architecture ke interop layer se chalti hai — iska codegen nahi; sirf audio, video view nahi) + wahi call kit (`CallPeer`). Call sirf app khula ho tab (chat ka "online" niyam); awaaz phone ke earpiece par (speaker button baad me, alag library chahiye). Naye permission: RECORD_AUDIO, MODIFY_AUDIO_SETTINGS → **Play Console Data safety me "Microphone: in-app call, record nahi hota" bharna**. APK size: arm64 phone par ~+12 MB (Play AAB har phone ko apna hissa deta hai) | ✅ technical · ⏳ phone/emulator test |
| C142 | Customer care ki ghanti ka "TAKEN" uthane wale ko na jaaye | Bug mila (harness app→website call me): jo staff call uthata tha usi ko bhi "doosre ne utha li" jaata tha aur uski call band ho jaati. Server ab uthane wale ko chhod kar bhejta hai; website + app bhi apni uthayi call par TAKEN ko nazarandaaz karte hain | ✅ theek |
| C143 | Ek saajha sadak-raasta seva, poora Bharat (owner 19 Dec) | C121 (har project ka apna UP-only `geo`) ki jagah: `/srv/georoute` me ek Valhalla, India tiles, sab projects ke liye. Tiles GitHub Actions me bante hain (VPS par build ka bojh nahi), GitHub release se VPS par aate hain (SHA256 jaanch). Kam resource: tiles ek memory-mapped file (jitna raasta chahiye utna hi padha jaata hai), RAM 512 MB seema, CPU 1, cache 128 MB, 100 km se lambe raaste mana. Koi public port/domain nahi — projects andar ke `georoute` network se `http://georoute:8002`; bahar ke project ke liye kabhi `geo.shrigwal.com` (Nginx + key). Project API `compose.override.yaml` (`georoute.sh attach`) se judta hai. Dhyan: is network par staging aur live ke API ek-dusre tak pahunch sakte hain (dono ka API waise bhi public hai) | ✅ owner |

## G. Khule sawaal (10 Dec)

K1 ✅ 600×600 WebP 15–20 KB (C51) · K2 ✅ manual payout (C60) · K3 ✅ bike taxi flag (C59) · K4 ✅ saare default pakke ·
K5 = owner ka data-kaam (store coordinates admin map editor me) · K6 ✅ 24 h slot free, charge panel se · K7 ✅ Natural Earth / OSM boundary, repo me versioned.
**Khula:** koi nahi (C66 tay 11 Dec: 150 KB).
