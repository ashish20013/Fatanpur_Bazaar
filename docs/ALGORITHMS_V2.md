# ALGORITHMS_V2 — Fatanpur Bazaar (website + Android app, ek backend, ek database)

> Ye file `MASTER_INSTRUCTIONS.md` ka hissa hai. **A1–A27** = v1 ke original algorithms (Sept 2026), jahan
> v2 me kuch badla wahan line ke andar **⚡v2** likha hai — ⚡v2 wali line hamesha jeetti hai.
> **A28 se aage** = v2 ke naye algorithms. Takraav ka poora hisaab: `DECISIONS_AND_CONFLICTS.md`.
> Har algorithm ka test zaroori. Website aur app dono **isi API** ko bulate hain — logic kabhi client me nahi.

## Part 1 — v1 algorithms (A1–A27) with v2 overrides

> Exact logic implement karni hai. Har algorithm ka test bhi (Section 16).

### A1 — Config validation (boot pe)

```
Zod schema se saare env validate karo. Missing ya default value → process.exit(1)
with saaf message. Chup-chaap default se chalna mana.
Zaroori: DB_*, JWT_SECRET, JWT_REFRESH_SECRET, APP_SECRET (teeno alag, 32+ bytes),
ALLOWED_ORIGINS, STORAGE_PATH, TZ
```

### A2 — OTP send `POST /auth/otp/send`

```
INPUT { phone, purpose }
1. Zod: 10 digit, [6-9] se start. normalized = '91' + phone
2. RateLimit: otp:send:{phone} 3/15min  AND  otp:send:ip:{ip} 10/15min → 429 + Retry-After
3. Resend cooldown: last OTP < 60 s → 429 "1 मिनट बाद दोबारा भेजें"
4. purpose='STAFF_LOGIN' → user exist karta hai aur role != CUSTOMER? nahi to
   ⚠️ staff account BANANA NAHI — 401. (Customer flow se wo CUSTOMER bana sakta hai.)
5. otp = crypto.randomInt(100000, 999999)      ← Math.random() KABHI NAHI
6. code_hash = argon2/bcrypt hash
7. INSERT otp_requests {phone, code_hash, purpose, channel, expires_at: +5min, ip}
8. driver = settings.otp_driver ('null' | 'fast2sms' | 'msg91')
   'null' → dev me app/storage/logs/otp-dev.log me likho (response me KABHI nahi)
   warna → provider call (10 s timeout). Fail → OTP consume + 502
9. return { sent: true, expiresIn: 300, resendAfter: 60 }
⚠️ Response registered/unregistered dono case me IDENTICAL ho (enumeration).
   Timing bhi constant — dummy hash compare karo.
⚠️ OTP kabhi response me, log me (prod), ya error message me nahi.
```

### A3 — OTP verify + register `POST /auth/otp/verify`

```
INPUT { phone, otp, name?, referralCode? }        ⚠️ role field hai hi nahi
1. RateLimit otp:verify:{phone} 5/15min
2. row = latest otp_requests WHERE phone AND consumed_at IS NULL
3. !row → 400 OTP_INVALID | expired → 400 OTP_EXPIRED
4. attempts >= 3 → consume + 400 OTP_TOO_MANY
5. !verify(otp, row.code_hash) → attempts+1, 400 "OTP गलत है। {n} कोशिश बची हैं।"
6. UPDATE consumed_at = NOW()                     ← replay rok diya
7. TRANSACTION:
     user = SELECT ... WHERE phone FOR UPDATE
     IF !user:
       referralCode = unique 8 char [A-Z2-9] (0,O,1,I,L hataao), 5 retry
       INSERT users { phone, name, role: Role.CUSTOMER,   ← LITERAL. spread nahi.
                      status: ACTIVE, phone_verified: 1, referral_code }
       INSERT wallets { user_id }
       IF input.referralCode → INSERT referrals {referrer_id, referred_id, signup_ip}
       (reward abhi nahi — A22)
     ELSE:
       status != ACTIVE → 403 ACCOUNT_DISABLED
       UPDATE last_login_at, phone_verified=1
8. Session banao (A4) → return { user, accessToken, expiresIn, redirect: roleHome, isNewUser }
roleHome: CUSTOMER=/mera ADMIN=/admin SUPERVISOR=/supervisor DELIVERY_BOY=/delivery
⚡v2: SELLER=/seller WORKER=/worker DOCTOR=/doctor (apne phase me). Staff ko OTP ke BAAD hi poochho
     "स्टाफ़ के रूप में / ग्राहक के रूप में" (pehle poochhne se number ka role leak hota). App: naya customer →
     pata bharna, purana → seedha home (`reset`, back se OTP screen par wapas nahi).
⚡v2: OTP config (driver, provider, template, rate limit) JAISA HAI WAISA — Claude kabhi nahi badlega. Fixed code
     sirf do env-gated apvaad: PLAY_REVIEW_* (ek number) aur staging TEST_LOGIN_* (live par boot error).
```

### A3b — Email se login, number aur email ek khaate me (C305)

```
BHEJO  POST /auth/mail/send {email}
1. feature mail_login band → 404. Email saaf karo (chhote akshar), gmail: bindi aur +… hata kar key
2. had: key 4/15 min aur 12/din, IP 30/15 min aur 100/din, 60 s ka intezaar, din me kul `mail_otp_daily_max`
3. code crypto.randomInt, sirf bcrypt hash mail_otps me, 10 min. Mail na jaye → code radd + 502 "मोबाइल नंबर से लॉगिन करें"
4. jawab hamesha ek jaisa (khaata hai ya nahi, pata nahi chalta)
BUTTON  mailButton(settings): feature band ya mail_login_button_show=0 → NONE; mail_login_button_invisible=1 → INVISIBLE (jagah aur kaam wahi, dikhta nahi); warna SHOW (C308)
JAANCHO POST /auth/mail/verify {email, otp}
1. sabse naya code usi email + usi kaam ka (user_id NULL = login). Koshish compare se PEHLE gini jaati hai, 5 ke baad band
2. login_email = key wala khaata FOR UPDATE; na ho to CUSTOMER banao: phone = 'MAIL…' nishaan, phone_verified 0
3. ADMIN/SUPERVISOR: doosra taala chalu na ho to 403 MAIL_STAFF_LOCK, warna taale ka ticket
4. login ke waqt kuch aur nahi poochte. Number ya email jodna sirf Profile me, marzi par (C306)
JODO   POST /auth/link/{mail|phone}/{send|verify}  (login ke baad)
1. code us email/number par, aur (email me) isi user ke naam
2. kisi ka nahi → jod do. Kisi aur ka → "khaali" = CUSTOMER, wallet 0, USED list ki kisi table me kuch nahi
   email judte waqt: doosra khaata bina number ka aur khaali ho to woh band, warna 409
   number judte waqt: mera khaata khaali ho to woh band, email us number wale khaate me, naya session wahin; warna 409
HATAO/BADLO  email hati ya badli → us khaate ke baaki saare login band (khud kiya ho to apna wala rehta hai), purane pate par khabar
3. band hone wale ka cart aur pata aage jaata hai; phone 'DEL…', status DELETED, session radd
```

### A4 — JWT + refresh rotation

```
issue(user, deviceInfo):
  accessToken  = JWT { sub, role, jti }, 15 min, JWT_SECRET
  refreshToken = randomBytes(32).hex()
  INSERT auth_sessions { user_id, refresh_token_hash: sha256(refresh),
                         device_id, platform, user_agent, ip, expires_at: +30d }
  Web    → refresh httpOnly+Secure+SameSite=Lax cookie; access response body me (memory me rakhna)
  Mobile → dono response me; app Keychain/EncryptedSharedPreferences me rakhta hai
  ⚠️ localStorage me KABHI nahi
  User ke 5 se zyada active session → sabse purana revoke

refresh(token):
  hash = sha256(token); s = SELECT WHERE refresh_token_hash = hash
  !s → 401
  s.revoked_at IS NOT NULL → ⚠️ REUSE DETECTED: us user ke SAARE sessions revoke
                              + audit log + admin alert → 401
  expired → 401
  user status != ACTIVE → revoke → 403
  ROTATE: purana revoke (revoke_reason='rotated'), naya issue
```

### A5 — Guards

```
JwtAuthGuard:
  @Public() → skip
  Bearer token verify (signature + exp) → 401
  ⚠️ user = SELECT id, role, status FROM users WHERE id = payload.sub   ← DB se, 30s cache
  !user || status != ACTIVE → 403
  req.user = { id, role, permissions: await resolve(user) }

RolesGuard:        @Roles(...) me user.role nahi → 403
PermissionsGuard:  ⚡v2 isGlobalAdmin(user) → pass (sirf ADMIN role se bypass NAHI). warna user.permissions me code nahi → 403
OwnershipGuard(@Owns('order'|'address'|'cart'|'prescription'|'assignment')):
  resource DB se laao → owner check → ⚠️ fail pe 404 (403 nahi — existence leak na ho)
  → req.resource me inject (controller dobara fetch NA kare)
```

### A6 — Permission resolution

```
resolve(user):
  ⚡v2 GLOBAL_ADMIN → saari permissions (count fix nahi — DB me jo seeded hain)
  ADMIN (scoped) → base + grants, jaise baaki roles
  base = SELECT permission_code FROM role_permissions WHERE role = user.role
  ovr  = SELECT permission_code, granted FROM user_permissions WHERE user_id = user.id
  return (base ∪ granted=1) − (granted=0)
Cache 30 s per user. permissions.change pe turant invalidate.
```

### A7 — Staff creation `POST /admin/staff`

```
@Roles('ADMIN') @RequirePermission('staff.create')
1. role IN (SUPERVISOR, DELIVERY_BOY, ADMIN). CUSTOMER yahan se nahi banta.
2. role==='ADMIN' → ⚡v2 actor GLOBAL_ADMIN ho AUR settings.allow_admin_creation ON, warna 403
   ⚡v2 SUPERVISOR sirf DELIVERY_BOY bana sake, sirf `staff.manage_riders` permission se
3. Phone exists?
     CUSTOMER hai → promote allowed: role update + saare sessions revoke + audit
                    (cart/orders/wallet history rehti hai)
     already staff → 409
4. TRANSACTION: INSERT users {role, created_by} + staff_profiles {employee_code unique}
5. permissions[] diye ho → sirf wahi grant kar sakte ho jo actor ke paas khud hain
6. audit_logs: staff.create (before=null, after={phone, role, permissions})
7. Notify staff: "phone se OTP login karein"

DISABLE: status='DISABLED' + saare auth_sessions revoke + audit
  ⚠️ Active delivery hai → 409 "pehle reassign karo"
  ⚠️ Aakhri ACTIVE ADMIN → 409 "system me kam se kam ek admin zaroori hai"
  ⚡v2 Owner ka GLOBAL_ADMIN account protected (koi band/downgrade nahi, khud bhi nahi); hamesha ≥1 ACTIVE GLOBAL_ADMIN
```

### A8 — SERVICE AREA / DELIVERY BOUNDARY (6 km) — **poora section dhyan se padho**

Owner ka sabse zaroori business rule: **6 km ke bahar wale ko saaf "sorry" bolna hai** —
par bina apne hi customer ko galti se block kiye. Rural India me GPS bharosemand nahi hota,
isliye design 3 layer ka hai.

#### A8.1 — Boundary kaise store hoti hai

```
service_zones table:
  mode='RADIUS'  → center_lat, center_lng, radius_km       (default: Fatanpur, 6 km)
  mode='POLYGON' → polygon_geojson { "type":"Polygon",
                                     "coordinates":[[[lng,lat],...,[lng,lat]]] }
     ⚠️ GeoJSON me [lng, lat] hota hai — [lat, lng] NAHI. Ye sabse common galti hai;
        save karte waqt validate karo.
     ⚠️ Ring closed ho (pehla point == aakhri point)
     bbox_* columns save ke waqt compute karo (sasta pre-filter)
  Multiple zone allowed — priority ASC me match. Inner zone (0–3 km free delivery) aur
  outer (3–6 km ₹20) baad me chahiye to bina code badle ban jaayenge.
```

#### A8.2 — Geo functions (`Domain/Geo`) — ye test ho chuke hain, aise hi likho

```ts
const R = 6371; const rad = (d: number) => d * Math.PI / 180;

haversineKm(a, b):
  dLat = rad(b.lat - a.lat); dLng = rad(b.lng - a.lng)
  h = sin(dLat/2)² + cos(rad(a.lat))·cos(rad(b.lat))·sin(dLng/2)²
  return R · 2 · atan2(√h, √(1-h))

// Ray casting. ring = [[lng,lat],...]. 6 km ke area pe planar treat karna theek hai.
pointInPolygon(pt, ring):
  inside = false
  for (i = 0, j = ring.length - 1; i < ring.length; j = i++):
    xi=ring[i][0]; yi=ring[i][1]; xj=ring[j][0]; yj=ring[j][1]
    intersect = ((yi > pt.lat) !== (yj > pt.lat)) &&
                (pt.lng < (xj-xi) * (pt.lat-yi) / (yj-yi) + xi)
    if (intersect) inside = !inside
  return inside

circleToPolygon(center, radiusKm, points=64):   // map pe circle → editable polygon
  latR = radiusKm / 110.574
  lngR = radiusKm / (111.320 · cos(rad(center.lat)))
  ring[i] = [center.lng + lngR·cos(t), center.lat + latR·sin(t)],  t = i/points · 2π
  aakhri point = pehla point (closed ring)

zoneContains(zone, pt):
  RADIUS  → haversineKm(zone.center, pt) <= zone.radius_km
  POLYGON → pehle bbox (sasta): pt bbox ke bahar → false turant
            phir pointInPolygon(pt, ring)

findZone(pt): SELECT * FROM service_zones WHERE is_active=1 ORDER BY priority ASC
              → pehla jo zoneContains() pass kare, warna null
```

#### A8.3 — ⚠️ DECISION MATRIX — asli logic yahi hai

**Owner ka tay kiya hua flow: पहले गाँव चुनो → फिर validate करो.**
Matlab village **primary gate** hai, GPS/zone sirf **doosri jaanch** hai — ulta nahi.

```
        ┌─────────────────────────────────┐
        │  1. गाँव चुनें  (हमेशा पहला कदम)   │
        └───────────┬─────────────────────┘
                    │
        ┌───────────┴───────────┐
        │ list me hai?          │
     हाँ │                       │ नहीं / "मेरा गाँव नहीं है"
        ▼                       ▼
  ┌───────────┐        ┌──────────────────────┐
  │ is_active?│        │ 2. GPS से VALIDATE   │
  └──┬─────┬──┘        │   (accuracy ≤ 500 m) │
  हाँ│     │नहीं        └────┬────────────┬────┘
     ▼     ▼                 │ andar      │ bahar / GPS नहीं
  ✅ SERVE  ❌ Sorry          ▼            ▼
  (GPS की कोई              ✅ SERVE     ❌ Sorry + नंबर लो
   ज़रूरत नहीं)           + admin flag  (या village picker दिखाओ
                          "नया क्षेत्र"    अगर GPS ही नहीं मिला)
```

`checkServiceability({ villageId, lat, lng, accuracyM })` → `{ serviceable, method, zone, reason }`

| Village list me?       | GPS?                         | Zone ke andar? | Faisla                                    | method             |
| ---------------------- | ---------------------------- | -------------- | ----------------------------------------- | ------------------ |
| Haan, `is_active=1`    | koi bhi                      | koi bhi        | ✅ **SERVE**                              | `VILLAGE`          |
| Haan par `is_active=0` | —                            | —              | ❌ Sorry                                  | `VILLAGE`          |
| Nahi / "koi aur"       | accuracy ≤ 500 m             | Andar          | ✅ SERVE + **admin flag** ("naya area")   | `POLYGON`/`RADIUS` |
| Nahi / "koi aur"       | accuracy ≤ 500 m             | Bahar          | ❌ **Sorry** + lead capture               | `POLYGON`/`RADIUS` |
| Nahi / "koi aur"       | GPS nahi ya accuracy > 500 m | —              | ⚠️ **Block MAT karo** — "अपना गाँव चुनें" | `UNKNOWN`          |

```
⚠️ TEEN NIYAM JO KABHI NAHI TOOTNE:

1. VILLAGE LIST HAMESHA JEETTI HAI.
   Customer ne apna gaon chuna aur wo active list me hai → order lena hai, chahe GPS
   "6.3 km" bole. Kyunki gaon ki boundary circle se match nahi karti, aur ghar ke andar
   se liya gaya GPS 1–2 km drift karta hai. Sirf GPS pe block karoge to aap apne hi
   customer ko mana kar denge — aur usko pata bhi nahi chalega kyun.

2. KHARAB GPS PE KABHI BLOCK NAHI.
   accuracy > settings.gps_accuracy_threshold_m (500) → GPS IGNORE karo aur village
   picker mandatory kar do. "Location nahi mili" ka matlab "aap bahar hain" nahi hota.

3. BAHAR WALE KO DEAD-END MAT DO.
   Har "sorry" ke saath: kaunse area serve karte ho + number chhodne ka option.
   Ye `service_area_requests` me jaata hai — yahi aapki agli expansion ki list hai.
```

#### A8.4 — Check kahan lagta hai (3 jagah, teenon ka alag behaviour)

```
1. HOMEPAGE / pehli visit — SOFT (browsing KABHI block nahi)
   Location strip: "📍 अपना क्षेत्र चुनें" → village picker ya "मेरी लोकेशन लें"
   Andar → "✅ रानीगंज · कम से कम 45 मिनट में डिलीवरी"  ⚡v2 samay = AreaRules (A30), formula nahi
   Bahar → "अभी हम आपके क्षेत्र में डिलीवरी नहीं करते" + [हमें बताएं]
   ⚠️ Browsing band MAT karo — SEO ke liye aur future customer ke liye. Cart me daalne
      bhi do. Rok SIRF checkout pe.
   Chuna hua area 30 din cookie me (`fb_area`)

2. ADDRESS SAVE — WARN, par save hone do
   distance_km, is_serviceable, zone_id, check_method, gps_accuracy_m sab store karo
   !serviceable → save ho jaata hai par: address card pe laal badge "यहाँ डिलीवरी नहीं",
   checkout pe wo address disabled, toast "यह पता हमारे 6 किमी क्षेत्र से बाहर है"
   ⚠️ Save block karoge to poora form dobara bharna padega — aadmi chhod ke chala jaayega.

3. CHECKOUT — HARD BLOCK, aur `/orders/quote` **aur** `POST /orders` DONO me
   ⚠️ Dono jagah zaroori hai — quote aur order ke beech customer address badal sakta hai
   422 { code:'OUT_OF_SERVICE_AREA',
         message:'माफ़ करें — अभी हम {area} तक डिलीवरी नहीं करते',
   ⚡v2: distanceKm/nearestServedKm sirf admin/log ke liye — customer UI me km kabhi nahi (C16)
         data:{ servedAreas:[top 8 village names], distanceKm:8.4,
                nearestServedKm:2.1, canRequest:true } }
```

#### A8.5 — "Sorry" screen — ye dead-end nahi, lead form hai

```
┌────────────────────────────────────────┐
│              🛵                         │
│   माफ़ करें — अभी यहाँ डिलीवरी नहीं         │
│                                        │
│   हम अभी फतनपुर बाज़ार से 6 किमी तक ही     │
│   सामान पहुँचाते हैं। आपका पता लगभग        │
│   ⚡v2 doori (km) customer ko NAHI dikhegi  │
├────────────────────────────────────────┤
│   हम इन जगहों पर डिलीवरी करते हैं:        │
│   फतनपुर बाज़ार · रानीगंज · [+6 और]       │
│   [ दूसरा पता चुनें ]                     │
├────────────────────────────────────────┤
│   आपके क्षेत्र में आना चाहते हैं?          │
│   अपना नंबर छोड़ें — जब हम वहाँ पहुँचेंगे    │
│   तो सबसे पहले आपको बताएंगे।              │
│   [ 9876543210 ]  [ मुझे बताएं ]          │
├────────────────────────────────────────┤
│   ⚡v2 मदद चाहिए? [ चैट करें ] (phone nahi)  │
└────────────────────────────────────────┘
```

Submit → `POST /service-area/request` → `service_area_requests`
(user_id?, phone, area_text, village_guess, lat, lng, distance_km, source)
RateLimit `area_request:{ip}` 5/day
Admin `/admin/service-area/requests` → GROUP BY village_guess ORDER BY count DESC
**Yahi decide karta hai ki agla zone kahan banega.**

#### A8.6 — Admin map editor (`/admin/service-area`) — "map me set karna"

```
@RequirePermission('service_area.manage')
Map: MapLibre GL + OSM tiles (lazy load, sirf isi page pe)

  • Center marker (draggable) — drag karke store ka exact center set
  • Radius slider 1–15 km (default 6) — circle live update
  • Toggle: [ गोल दायरा ] [ हाथ से बनाया (Polygon) ]
      Polygon mode: map pe click se point, drag se move, right-click se delete
      "गोल दायरे से शुरू करें" → circleToPolygon(center, radius, 64) se pre-fill,
      phir usko sadak/gaon ke hisaab se kheench lo
  • Saare villages map pe dot: 🟢 andar · 🔴 bahar (live update)
  • Panel: "इस दायरे में 9 गाँव आते हैं" + distance ke saath list
  • Zone fields: delivery_fee, min_order, eta_minutes, priority
  • [ सेव करें ] → validate → save → audit_logs (before/after geojson)

⚠️ SAVE SE PEHLE VALIDATE (warna galti se business band ho sakta hai):
  a. Polygon me kam se kam 3 point
  b. Self-intersecting → reject ("रेखाएं आपस में कट रही हैं")
  c. ⚠️ Store ka center zone ke ANDAR ho ("दुकान ही दायरे से बाहर है")
  d. Area 0.5–500 km² ke beech (typo se poora India select na ho jaye)
  e. ⚠️ Kitne ACTIVE village bahar ho rahe hain? >0 → confirm maango:
       "इस बदलाव से 3 गाँव बाहर हो जाएंगे: रामपुर, अंतू, सांगीपुर।
        वहाँ के 42 ग्राहक ऑर्डर नहीं कर पाएंगे। पक्का?"
  f. Pehle se chal rahe active orders zone ke bahar ho gaye → unhe block MAT karo

Save pe: bbox recompute · villages ka is_active auto-suggest (admin confirm kare) ·
  cache invalidate · audit log

FALLBACK (agar map editor me time lage — P12 me): "GeoJSON paste karein" textarea.
  Owner geojson.io pe boundary kheenchta hai → copy → paste → save.
  20 line ka kaam, aur din 1 se chalta hai.
```

#### A8.7 — Address form (rural reality ke hisaab se)

```
⚠️ Field ORDER yahi rakhna:
  1. गाँव / क्षेत्र *    → **village picker (A8.9)** — sirf active, search + alias,
                          "मेरा गाँव इसमें नहीं है" aakhri option
                          ← YE PEHLA FIELD HAI. 90% case yahin decide ho jaata hai,
                            aur yahi service-area ka asli gate hai.
  ⚡v2 1b. इलाका/टोला       → sirf tab jab us gaon me admin ne ilake banaye hon (A30)
  2. घर / मोहल्ला *     → ⚡v2 koi example placeholder NAHI (owner, Nov) — sirf label
  3. लैंडमार्क          → optional par strongly encourage — gaon me yahi asli pata hai
  4. मोबाइल *          → डिलीवरी के लिए
  5. [ 📍 मेरी लोकेशन लें ] → optional GPS. Milne pe chhota map + "पिन ठीक करें"
                           accuracy > 500 m → "लोकेशन साफ़ नहीं मिली", GPS ignore

"मेरा गाँव इसमें नहीं है" → area_text + GPS strongly suggest
  GPS andar → allow + admin flag ("naya area: {text}")
  GPS bahar ya nahi mila → A8.5 sorry screen + lead capture
```

#### A8.8 — ETA aur fee

```
zone = findZone(pt) ?? village fallback
⚡v2 — YE PURA BLOCK A30 (AreaRules) SE BADAL GAYA. Niche ka v1 text sirf itihaas hai:
  delivery_fee/min_order/eta/cod = locality → village → zone → settings (NULL = upar se lo, 0 = kuch nahi)
  ETA = admin ka rakha samay; doori formula sirf admin ko "sujhav" me.
(v1, ab laagu NAHI):
delivery_fee = zone?.delivery_fee ?? village.delivery_fee ?? settings.delivery_fee
min_order    = zone?.min_order ?? village.min_order ?? settings.min_order
eta_minutes  = distance != null ? prep(20) + ceil(distance × 4) + 10
                                : (zone?.eta_minutes ?? village.eta_minutes ?? 45)
⚠️ distance NULL ho sakta hai (GPS nahi diya) — NULL arithmetic se "ETA: " khaali
   kabhi mat dikhana. Fallback hamesha.
```

#### A8.9 — Village picker — **ye is poore feature ka sabse zaroori UI hai**

Village primary gate hai, isliye picker ko dropdown samajh kar halke me mat lena.
Ye ek component hai jo homepage, address form, aur mobile app teeno me use hota hai.

```
┌──────────────────────────────────────┐
│  अपना गाँव चुनें                       │
│  ┌────────────────────────────────┐  │
│  │ 🔍  गाँव का नाम लिखें...         │  │  ← 8+ gaon hon tabhi search box
│  └────────────────────────────────┘  │
│  [ 📍 मेरी लोकेशन से ढूंढें ]           │  ← GPS se nearest 3 sabse upar
├──────────────────────────────────────┤
│  ● फतनपुर बाज़ार      कम से कम 30 मिनट  │  ← ⚡v2 km nahi; admin ka samay (+ min order >0 ho to)
│  ● रानीगंज            कम से कम 45 मिनट  │
│  ● कोयम               कम से कम 12 घंटे  │
│  ● कटरा  · ₹150 से ऊपर  कम से कम 1 घंटा │
│    …                                  │
├──────────────────────────────────────┤
│  ○ मेरा गाँव इसमें नहीं है              │  ← hamesha aakhri, alag styling
└──────────────────────────────────────┘
```

**Niyam:**

```
1. SIRF is_active=1 wale gaon dikhao. Inactive gaon list me aaye hi nahi —
   warna customer chunega aur checkout pe reject hoga. Wo sabse bura experience hai.
2. Order: is_popular DESC, order_count DESC, distance_km ASC
   (jo gaon sabse zyada order deta hai wo sabse upar — bina soche mil jaaye)
3. SEARCH: naam + name_hi + `village_aliases` teeno me match karo,
   accent/case-insensitive, aur Devanagari↔roman dono taraf
   "rani" → रानीगंज · "रानी" → रानीगंज · "Rani Ganj" → रानीगंज (alias)
   "Rampur Purwa" → रामपुर (HAMLET alias)
4. GPS button: permission maango → nearest 3 gaon upar pin karo, par
   ⚠️ apne aap select MAT karo — customer hi confirm kare. GPS galat ho sakta hai.
5. Chuna hua gaon 30 din cookie/localStorage me (`fb_village`) — agli baar pehle se bhara ho
6. Ek hi gaon ho to picker mat dikhao — seedha wahi set kar do
7. Mobile: bottom sheet, 48px rows, search box pe autofocus mat karo
   (keyboard khulne se list chhup jaati hai, aur gaon me log scroll karna
    type karne se zyada aasan paate hain)
8. "मेरा गाँव इसमें नहीं है" → A8.5 ka flow (GPS validate → allow ya sorry+lead)
```

⚡v2 "मेरा गाँव इसमें नहीं है" → sirf lead form (A8.5); order NAHI — jab tak global admin `allow_unlisted_gps_orders` ON na kare.
⚡v2 API response me `etaMinutes` (AreaRules), `minOrder`, `codAvailable`, `localities[]` bhi; `distanceKm` sirf admin API me.
**API:** `GET /service-area/villages` → `[{id, name, nameHi, distanceKm, etaMinutes,
deliveryFee, isPopular}]` — public, 1 ghanta cache, sirf active.

#### A8.10 — Admin: gaon manage karna (`/admin/villages`)

```
@RequirePermission('villages.manage')   — SUPERVISOR ko bhi milta hai (rozana ka kaam hai)

Table: नाम · दूरी · ऑर्डर (30 दिन) · डिलीवरी फीस · ETA · चालू/बंद · कार्रवाई
Har row me:
  - चालू/बंद toggle  ⚠️ Band karne se pehle warning:
      "रानीगंज में पिछले 30 दिन में 18 ऑर्डर आए हैं। बंद करने पर वहाँ के ग्राहक
       ऑर्डर नहीं कर पाएंगे। बंद करें?"
  - दूरी auto-compute (center se haversine) — admin manually bhi override kar sakta hai
  - per-village delivery_fee / min_order / eta_minutes (0 = settings ka default)
    ⚡v2: NULL = default, 0 = kuch nahi (A30). Har row par: डिलीवरी समय (मिनट/घंटे) · न्यूनतम ऑर्डर · COD चालू/बंद · इलाके
  - उपनाम (aliases): "+ जोड़ें" — spelling variants aur tole
  - SEO: intro_html (area landing page ke liye)

Upar do button:
  [ + नया गाँव ]  — naam + "Google Maps se coordinates paste karein" + zone auto-detect
  [ क्षेत्र अनुरोध देखें ]  — service_area_requests, gaon-wise count
     ⚠️ Yahan se seedha "इस गाँव को चालू करें" ho sake — 3 log Antu se maang rahe hain
        to ek click me Antu add ho jaaye

⚠️ Zone badalne pe (A8.6) villages ka is_active apne aap MAT badlo —
   suggest karo, admin confirm kare. Warna ek slider khiskane se business band ho jaayega.
```

#### A8.11 — Village-wise report (admin dashboard)

```
Nightly cron `villages:rollup`:
  UPDATE villages v SET order_count = (
    SELECT COUNT(*) FROM orders o JOIN addresses a ON a.id = o.address_id
    WHERE a.village_id = v.id AND o.placed_at > NOW() - INTERVAL 30 DAY
      AND o.status IN ('DELIVERED','COMPLETED'))

Admin ko ye teen list chahiye:
  1. सबसे ज़्यादा ऑर्डर वाले गाँव  → yahan stock/rider badhao
  2. 0 ऑर्डर वाले चालू गाँव        → shayad wahan koi jaanta hi nahi — marketing
  3. सबसे ज़्यादा अनुरोध वाले बंद गाँव → **agla expansion yahi hai**
```

#### A8.12 — Tests (GEO-01..16, sab pass hone chahiye)

```
GEO-01  haversine: Fatanpur→Raniganj ≈ 2.5 km (±0.3)
GEO-02  RADIUS: 5.9 km andar · 6.1 km bahar
GEO-03  POLYGON: circleToPolygon(6km) ring closed; center andar; 6.5 km bahar
GEO-04  POLYGON: custom non-circular polygon — andar aur bahar dono
GEO-05  bbox pre-filter door ka point polygon test se pehle reject kare
GEO-06  ⚠️ Village active list me PAR GPS 6.3 km → SERVE (village jeetti hai)
GEO-07  ⚠️ Village list me nahi + accuracy 800 m → block NAHI, village picker dikhe
GEO-08  Village list me nahi + accurate GPS + bahar → 422 OUT_OF_SERVICE_AREA
GEO-09  Village list me nahi + accurate GPS + andar → allow + admin flag
GEO-10  Bahar wala address save ho jaye par checkout pe disabled dikhe
GEO-11  Quote 422 de AUR POST /orders bhi 422 de (dono jagah check)
GEO-12  Sorry screen se number submit → service_area_requests row bane
GEO-13  Admin: self-intersecting polygon reject
GEO-14  Admin: store center zone ke bahar ho to reject
GEO-15  Admin: zone chhota karne pe "3 gaon bahar" confirm maange
GEO-16  Zone badalne pe chal rahe active orders block na hon
GEO-17  Picker me is_active=0 gaon dikhe hi nahi
GEO-18  Alias search: "rani" / "रानी" / "Rani Ganj" teeno → रानीगंज mile
GEO-19  Hamlet alias: "Rampur Purwa" → रामपुर mile
GEO-20  Picker order: is_popular DESC, order_count DESC, distance ASC
GEO-21  GPS button nearest 3 upar laaye par apne aap SELECT na kare
GEO-22  Admin gaon band kare jisme 30 din me order hain → confirm maange
GEO-23  villages:rollup cron order_count sahi bhare
GEO-24  Area request se "is gaon ko chalu karein" ek click me kaam kare
```

### A9 — Catalog query (ek hi builder, har jagah)

```
listProducts(filters, page, perPage=24):
  SELECT p.id, p.name, p.name_hi, p.slug, p.item_type, p.unit, p.unit_value,
         p.mrp, p.price, p.stock_qty, p.is_available, p.prescription_required,
         p.rating_avg, p.rating_count,
         s.name AS supplier_name, s.show_on_product,
         (SELECT url_sm FROM product_images WHERE product_id=p.id ORDER BY sort_order LIMIT 1) AS img
  FROM products p
  JOIN categories c ON c.id = p.category_id
  LEFT JOIN suppliers s ON s.id = p.supplier_id
  WHERE p.is_available = 1
    AND c.vertical IN (:enabledVerticals)     ← Compliance.enabledVerticals()
    AND c.is_active = 1
    [+ filters]
  ORDER BY is_featured DESC, sold_count DESC, id DESC
  ⚠️ Listing me `p.stock_qty > 0` bhi lagao.
  ⚠️ PAR product DETAIL page 200 hi rahega jab stock 0 ho — inStock:false +
     JSON-LD OutOfStock + "आने पर बताएं" + 3 alternatives.
     404 sirf tab jab product delete ho ya vertical OFF ho (tab 410 behtar).
     Warna stock 0 hote hi Google index churn hota hai — aur SEO aapki sabse badi asset hai.
```

### A10 — Search

```
1. q trim, 2..60 chars. RateLimit search:{ip} 120/5min
2. Synonym expansion: har term → SELECT maps_to FROM search_synonyms WHERE term=?
   "alu" → "aloo potato आलू"
3. FULLTEXT (fast path):
   MATCH(p.name, p.name_hi, p.search_text) AGAINST (:bool IN BOOLEAN MODE)
   bool = har term (>=3 char) ko '+term*'
4. results < 3 OR koi term < 3 char (Devanagari me aam hai) →
   LIKE fallback: name/name_hi/search_text LIKE %q%  → merge + dedupe by id
5. INSERT search_logs {query, results_count, user_id}
6. Zero results → "क्या आप यह ढूंढ रहे हैं?" (top 6 popular) + "हमें बताएं" button
   → contact_messages me demand entry (ye aapka agla stock list hai)

product save pe search_text banao:
  lower(name) + name_hi + brand + category + admin keywords + transliteration
  "आलू aloo alu aalu potato"  ← ye ek line search ko 10x behtar banati hai
```

### A11 — Cart (server-side, web+mobile same)

```
GET /cart:
  cart = user ? by user_id : by X-Guest-Key header (uuid)
  Har item pe LIVE recheck: price, stock, is_available, vertical enabled
  Mismatch → warnings[] { code: PRICE_CHANGED | STOCK_LOW | UNAVAILABLE | VERTICAL_OFF }
  needs_prescription = koi bhi item prescription_required
POST /cart/items { productId, quantity, slotDate?, slotStart? }
  quantity > max_qty_per_order → 422
  item_type='SERVICE' → slot zaroori (A26 se validate)
  ON DUPLICATE KEY UPDATE quantity (unique cart_id+product_id)
POST /cart/merge (login ke turant baad):
  guest cart ke items user cart me daalo (quantity max lo, cap lagao), guest cart delete
Cart 7 din purana → cron cleanup
```

### A12 — Pricing quote `POST /orders/quote` — **SERVER ONLY**

```
⚠️ Client se aaye kisi price/total pe kabhi bharosa nahi. Sab dobara compute.

1. address = WHERE id AND user_id (warna 404)
2. Geo check (A8) fail → 422 OUT_OF_SERVICE_AREA
3. Store open? settings.store_open_time/close_time → warna 422 (+ agli open time batao)
   ⚡v2 (C22): slots ON → band dukaan par agla khula slot chunwao; slots OFF → v1 jaisa 422
4. village = address.village
   ⚡v2 rules = AreaRules.resolve(address) (A30) → min_order, delivery_fee, eta, codAllowedHere
5. items_total = 0; needs_rx = false
   Ek hi IN query se saare products laao (loop me query MAT karna)
   FOR EACH: !available → 422 · stock < qty → 422 STOCK_INSUFFICIENT ("सिर्फ {n} बचे")
             qty > max_qty_per_order → 422
             items_total += Money.mul(p.price, qty)      ← DB ka price
6. items_total < min_order → 422 MIN_ORDER_NOT_MET
7. ⚡v2 delivery_fee = rules.deliveryFee (A30)
   items_total >= settings.free_delivery_above → 0
   order_type=SERVICE → delivery_fee = 0, visiting_charge = product.visiting_charge
8. discount = coupon ? A13 : 0
9. payable = MAX(0, items_total + delivery_fee + visiting_charge − discount)
10. wallet_used = useWallet ? MIN(wallet.balance, payable) : 0
11. grand_total = payable − wallet_used
12. TRUST GATE:
    delivered = COUNT(orders WHERE customer_id AND status IN (DELIVERED, COMPLETED))
    IF !phone_verified AND delivered < settings.trust_orders_needed
       AND method='COD' AND grand_total > settings.cod_unverified_limit
    → 422 "पहले ऑर्डर पर ₹{limit} तक ही कैश ऑन डिलीवरी — या UPI से भुगतान करें"
13. ⚡v2 eta_minutes = rules.etaMinutes (admin ka samay) — formula nahi
13b. ⚡v2 paymentOptions = PaymentRules.evaluate(ctx, nowIST) (A31) → [{method, allowed, reasonHi, reasonEn, until?}]
     COD ka TRUST GATE (step 12) bhi isi list me ek wajah ban kar aata hai
14. RETURN { itemsTotal, deliveryFee, visitingCharge, discount, walletUsed,
             grandTotal, needsPrescription, etaMinutes, breakdown[], warnings[] }
```

### A13 — Coupon

```
c = WHERE code = UPPER(TRIM(code))
!c → "कूपन कोड गलत है" · !is_active → "अभी चालू नहीं" · now < starts_at · now > expires_at
applies_to != 'ALL' && != order type → "यह कूपन इस पर नहीं चलेगा"
items_total < min_order_value → "₹{n} से ऊपर के ऑर्डर पर"
usage_limit && used_count >= limit → "कूपन खत्म"
first_order_only && !isFirstOrder → "सिर्फ पहले ऑर्डर पर"
COUNT(coupon_usages WHERE coupon_id, user_id) >= per_user_limit → "पहले इस्तेमाल कर चुके हैं"
discount = FLAT ? value : MIN(items_total × value/100, max_discount ?? ∞)
return round(MIN(discount, items_total))     ← delivery fee pe discount nahi
```

### A14 — Order placement `POST /orders`

```
INPUT { addressId, items[], couponCode?, useWallet, paymentMethod, prescriptionId?,
        note?, orderType, slot? }   + header X-Idempotency-Key
1. userId auth se (client se KABHI nahi)
2. RateLimit order:place:{userId} 6/60min
3. IDEMPOTENCY — ⚠️ SELECT-then-INSERT racy hai, ULTA karo:
   TRY   INSERT order_idempotency (user_id, idem_key)
   CATCH duplicate → row padho:
           order_id NOT NULL → us order ka response wapas do (naya order nahi)
           order_id NULL     → 409 "आपका पिछला ऑर्डर अभी बन रहा है"
4. quote = A12  (koi bhi error → 422 with Hindi message)
5. PRESCRIPTION GATE (agar quote.needsPrescription):
   !prescriptionId → 422 PRESCRIPTION_REQUIRED
   rx = WHERE id AND user_id → !rx → 404
   rx.order_id NOT NULL → 422 "यह पर्ची पहले इस्तेमाल हो चुकी है"
   rx.status='REJECTED' → 422 · expired → 422
   ⚠️ rx.status yaad rakho — step 8 me kaam aayega
6. ⚡v2 PaymentRules.evaluate(...) ORDER DAALNE KE SAMAY dobara (quote ka jawab nahi maana jaata);
   chuna method allowed nahi → 422 PAYMENT_METHOD_NOT_ALLOWED + wahi reasonHi

7. === TRANSACTION START ===
8. FOR EACH item (product_id ASC order me — deadlock se bachav):
     SELECT stock_qty FROM products WHERE id=? FOR UPDATE
     item_type='PRODUCT' AND stock < qty → ROLLBACK 422
     UPDATE products SET stock_qty = stock_qty - qty, sold_count = sold_count + qty
     INSERT inventory_logs {change_qty: -qty, qty_after, reason:'ORDER', reference}
     (SERVICE items ka stock nahi hota — skip)
9. order_number = 'FB-' + YYYYMMDD + '-' + pad(todayCount+1, 4)
   duplicate key pe 3 retry (race safe)
10. INSERT orders {
      order_number, customer_id, address_id, order_type,
      status: (method === 'COD' ? 'CONFIRMED' : 'PENDING_PAYMENT'),   ← ⚠️ COD seedha CONFIRMED
      items_total, delivery_fee, visiting_charge, discount, wallet_used, grand_total,
      payment_method, payment_status: 'PENDING',
      ship_name, ship_phone, ship_line1, ship_landmark, ship_village, ship_lat, ship_lng,
      distance_km, coupon_id, requires_prescription,
      prescription_status: !needsRx ? 'NONE'
                          : (rx.status === 'APPROVED' ? 'APPROVED' : 'PENDING_REVIEW'),
      ⚠️ pehle se APPROVED rx ko dobara review queue me MAT bhejna — warna order
         kabhi confirm nahi hoga aur auto-cancel use maar dega
      customer_note, eta_minutes }
11. FOR EACH item: INSERT order_items { ...SNAPSHOT: product_name, name_hi, supplier_name,
      image_url (step 8 ki hi query se — loop me alag query nahi), unit, unit_value,
      unit_price, mrp, tax_rate, quantity, line_total, prescription_required, item_type }
12. INSERT order_status_logs {to_status, changed_by}
13. rx → UPDATE prescriptions SET order_id
14. wallet_used > 0 → wallet FOR UPDATE, balance check, debit + wallet_transactions
15. coupon → INSERT coupon_usages + UPDATE coupons SET used_count = used_count + 1
16. INSERT payments {order_id, method, status:'PENDING', amount: grand_total,
                     upi_vpa: method==='UPI' ? settings.upi_vpa : null}
17. orderType='SERVICE' → INSERT service_bookings {scheduled_date, slot_start, slot_end,
      visiting_charge, completion_otp: pad(randomInt(0,9999),4)}
18. UPDATE order_idempotency SET order_id
19. Cart clear
20. === COMMIT ===

21. Side-effects (transaction ke BAHAR — fail ho to order fail na ho), queue me:
    socket → ops:orders "ops.order.new"
    notify staff (orders.view_all wale): FCM + in-app
    notify customer: "ऑर्डर मिल गया — {orderNumber}"
    needsRx && status PENDING_REVIEW → notify prescriptions.review wale staff
22. RETURN { orderNumber, status, grandTotal, paymentMethod,
             upi: method==='UPI' ? {intentUrl, qrUrl, vpa, amount} : null,
             etaMinutes, redirect }
```

### A15 — Order state machine

```
DELIVERY : PENDING_PAYMENT → CONFIRMED → PREPARING → READY_FOR_PICKUP
                           → ASSIGNED → PICKED_UP → OUT_FOR_DELIVERY → DELIVERED
SERVICE  : PENDING_PAYMENT → CONFIRMED → SCHEDULED → ASSIGNED → IN_PROGRESS → COMPLETED
Har state se → CANCELLED (permission ke saath)
PENDING_PAYMENT → PAYMENT_FAILED     ASSIGNED/PICKED_UP/OUT_FOR_DELIVERY → DELIVERY_FAILED
CONFIRMED → REJECTED (staff)         DELIVERED → RETURNED (admin)
Terminal: DELIVERED COMPLETED CANCELLED REJECTED PAYMENT_FAILED DELIVERY_FAILED RETURNED

PERMISSIONS:
  CUSTOMER     → CANCELLED, sirf PENDING_PAYMENT | CONFIRMED me, apna order
  DELIVERY_BOY → PICKED_UP, OUT_FOR_DELIVERY, DELIVERED, IN_PROGRESS, COMPLETED, DELIVERY_FAILED
                 — sirf apne active assignment pe
  SUPERVISOR   → orders.update_status + orders.cancel
  ⚡v2 GLOBAL_ADMIN → koi bhi (audit ke saath) · ADMIN → apni permissions ke hisaab se

changeStatus(orderNumber, newStatus, actor, extra?):
1. TRANSACTION; order = SELECT FOR UPDATE
2. newStatus NOT IN allowed[order.status][order.order_type] → 409 INVALID_STATE_TRANSITION
3. Role + permission check → 403
4. Ownership check (customer_id / assignment.rider_id) → 403
5. ⚠️ GATE-RX: newStatus=CONFIRMED AND requires_prescription
      AND prescription_status != 'APPROVED' → 409 PRESCRIPTION_PENDING
6. ⚠️ GATE-PAY-CONFIRM: method != COD AND payment_status IN (PENDING, AWAITING_VERIFICATION)
      AND grand_total > settings.upi_auto_accept_limit → 409 PAYMENT_NOT_VERIFIED
      ⚡v2 (C21): order COD-band khand me bana ho YA vertical prepaid-only ho → limit 0 maano (pakka payment zaroori)
7. ⚠️ GATE-PAY-PICKUP: newStatus=PICKED_UP AND settings.prepaid_required_before_pickup
      AND method != COD AND payment_status != 'PAID' → 409
      (admin do me se ek kare: payment verify, ya order COD me convert)
8. ⚠️ GATE-OTP: newStatus IN (DELIVERED, COMPLETED) AND actor is DELIVERY_BOY:
      a = assignment FOR UPDATE
      a.otp_attempts >= 3 → 429 + admin alert
      extra.otp !== a.delivery_otp → otp_attempts+1, COMMIT, 400 DELIVERY_OTP_INVALID
        "OTP गलत है। ग्राहक से ऑर्डर पेज का 4 अंक का कोड पूछें। {n} कोशिश बची हैं।"
      match → a.otp_verified_at = NOW(), delivery_otp = NULL
      (ADMIN override → OTP skip, par audit me reason mandatory)
9. UPDATE orders SET status + matching timestamp:
   CONFIRMED→confirmed_at  PREPARING→preparing_at  READY_FOR_PICKUP→ready_at
   ASSIGNED→assigned_at  PICKED_UP→picked_up_at  OUT_FOR_DELIVERY→out_for_delivery_at
   DELIVERED→delivered_at  COMPLETED→completed_at  CANCELLED/REJECTED→cancelled_at
10. INSERT order_status_logs {from, to, changed_by, actor_role, note}

11. IF terminal-negative (CANCELLED | REJECTED | PAYMENT_FAILED | DELIVERY_FAILED):
    FOR EACH order_item WHERE product_id NOT NULL AND is_removed=0 AND item_type='PRODUCT':
      qty = final_quantity ?? quantity
      UPDATE products SET stock_qty = stock_qty + qty,
                          sold_count = sold_count - LEAST(sold_count, qty)   ← ⚠️ UNSIGNED
      INSERT inventory_logs {reason:'CANCEL'}
    wallet_used > 0 → Wallet.credit(customer, wallet_used, 'ORDER_REFUND')
    REFUND payment_status ke hisaab se:
      'PAID' + GATEWAY → driver refund → REFUNDED
      'PAID' + UPI/COD → Wallet.credit(customer, paid) → REFUNDED
      'AWAITING_VERIFICATION' → ⚠️ customer ne paisa SACH ME bheja hai:
            payments.status = 'REFUND_PENDING'; orders.payment_status = 'REFUND_PENDING'
            → admin ke "रिफंड बाकी" queue me + URGENT notify
      'PENDING' → kuch nahi
    coupon → DELETE coupon_usages; UPDATE coupons SET used_count = used_count - LEAST(used_count,1)
    active assignment → CANCELLED + rider notify + tracking session end

12. IF DELIVERED | COMPLETED:
    collected = final_grand_total ?? grand_total
    assignment → DELIVERED, cod_collected = method==='COD' ? collected : 0
    staff_profiles: total_deliveries + 1, cod_in_hand += (COD ? collected : 0)
    Wallet.credit(rider, assignment.earning, 'RIDER_EARNING')
    method='COD' → payments {PAID, paid_at, amount_final}; orders.payment_status='PAID'
    ⚠️ customer.phone_verified = 0 → set 1
       (saman ghar pahuncha, dukaan ne baat ki — is context me yahi verification hai;
        isse COD limit sirf pehle order tak lagti hai)
    Referral.check(customer, order)              [A22]
    Tracking session end (end_reason='DELIVERED')
    Queue: 30 min baad review request notification
13. COMMIT → socket broadcast + notifications (queue me) → audit log

Hindi labels:
  PENDING_PAYMENT "भुगतान बाकी"  CONFIRMED "ऑर्डर पक्का हुआ"  PREPARING "सामान तैयार हो रहा है"
  READY_FOR_PICKUP "पिकअप के लिए तैयार"  ASSIGNED "डिलीवरी पार्टनर तय हुआ"
  PICKED_UP "सामान उठा लिया"  OUT_FOR_DELIVERY "रास्ते में है"  DELIVERED "डिलीवर हो गया"
  SCHEDULED "समय तय हुआ"  IN_PROGRESS "काम चल रहा है"  COMPLETED "काम पूरा हुआ"
  CANCELLED "रद्द"  REJECTED "मना कर दिया"  DELIVERY_FAILED "डिलीवरी नहीं हो पाई"
```

### A16 — Order adjustment (taul/stock) — sabzi ki rozana hakikat

```
"1 किलो आलू तौला तो 900 ग्राम निकला" · "टमाटर खत्म हो गया, बाकी भेज रहे हैं"
WHO: orders.adjust permission. Sirf CONFIRMED | PREPARING me. settings.order_adjust_enabled

POST /admin/orders/:no/adjust { items: [{itemId, finalQuantity, remove?, note?}] }
1. TRANSACTION; order FOR UPDATE; state + permission check
2. FOR EACH:
   finalQuantity > quantity → 422 "मात्रा बढ़ा नहीं सकते — नया ऑर्डर करवाएं"
   remove → is_removed=1, final_quantity=0, final_line_total=0
   warna final_line_total = unit_price × finalQuantity
   returned = quantity − finalQuantity
   UPDATE products SET stock_qty = stock_qty + returned,
                       sold_count = sold_count - LEAST(sold_count, returned)
   INSERT inventory_logs {reason:'ADJUSTMENT'}
3. Sab items removed → poora order CANCELLED (A15), adjustment nahi
4. new_items_total = Σ (final_line_total ?? line_total) of non-removed
   ⚠️ Coupon dobara validate — naya total min_order se neeche gaya to discount 0 (customer ko batao)
   ⚠️ Delivery fee KABHI NAHI BADHEGI (chahe free_delivery_above se neeche chala jaye) —
      ye jaanbujh kar customer ke favour me hai
   new_grand = MAX(0, new_items_total + delivery_fee + visiting − discount − wallet_used)
5. UPDATE orders {final_items_total, final_grand_total, adjusted_at/by, adjustment_note}
   UPDATE payments SET amount_final
6. payment_status='PAID' && new_grand < grand_total → diff wapas (gateway partial refund
   ya Wallet.credit). COD → rider bas kam paisa lega.
7. COMMIT → socket + push: "आपके ऑर्डर में बदलाव: टमाटर उपलब्ध नहीं था। नया कुल ₹{n} (पहले ₹{m})"
8. Customer ko 5 min ka cancel window (agar PICKED_UP nahi hua)
⚠️ Rider app, bill, COD collection — sab jagah `final_grand_total ?? grand_total`.
   Ek jagah bhi purana total dikha to rider galat paisa lega.
```

### A17 — Payments

```
Driver interface: IPaymentProvider { create, verify, refund }

--- COD ---
create: kuch nahi. DELIVERED pe PAID (A15 §12).
Admin "COD जमा": ⚠️ rider ke WALLET se debit MAT karna — wo paisa wahan kabhi credit hi nahi hua.
  TRANSACTION: staff_profiles FOR UPDATE; amount > cod_in_hand → 422
    UPDATE cod_in_hand -= amount; INSERT cod_settlements {balance_after, received_by, reference}
  (wallet_transactions 'PAYOUT' sirf tab jab rider ki KAMAI cash me di jaaye)
  Admin alert jab kisi rider ka cod_in_hand > ₹3000 ya 3 din purana ho

--- UPI (HDFC direct, 0% fee) ---  ⚡v3.1 (C44): SIRF Cashfree live hone tak; uske baad naye order ke liye band (verify screen record ke liye rahe)
create: intent = `upi://pay?pa={vpa}&pn={payee}&am={amount}&cu=INR&tn={orderNumber}`
  Mobile → intent button (GPay/PhonePe/Paytm khulta hai)
  Desktop → QR (server-side generate) + VPA copy button
  Screen: amount bada, "भुगतान के बाद UTR नंबर डालें"
claim POST /payments/upi/claim { orderNumber, utr, screenshot? }:
  ownership check · utr 10–22 alnum · duplicate → 409 (unique index)
  payments {status:'AWAITING_VERIFICATION', upi_utr, upi_claimed_at}
  orders.payment_status = 'AWAITING_VERIFICATION'
  notify ADMIN (shopkeeper nahi — usko sirf info)
verify: ⚠️ SIRF `payments.verify` permission (default me ADMIN only)
  Kyun: paisa platform ke HDFC me aata hai — jo dekh hi nahi sakta wo verify na kare
  → PAID + verified_by + audit → notify customer "भुगतान मिल गया ✓"
reject: FAILED + reason → COD me convert ka option ya cancel+refund

--- GATEWAY ⚡v2: CASHFREE (approved) — keys Global Admin panel me encrypted; ON tabhi jab switch + app id + secret + webhook secret teeno set ---
webhook POST /webhooks/payment/:driver:
  1. raw body (parse se PEHLE) → HMAC → timingSafeEqual → fail 400 + security log
  2. INSERT webhook_events (provider, event_id) — duplicate key → already processed, return 200
  3. captured → payments PAID (idempotent) · failed → PAYMENT_FAILED + A15
  4. HAMESHA 200 return karo (warna gateway retry karta rahega)

ADMIN REPORT (roz dekhne layak): "अटके हुए भुगतान" —
  payment_status IN (PENDING, AWAITING_VERIFICATION) AND status IN (DELIVERED, PICKED_UP)
  + saare REFUND_PENDING. Ye page khaali hona chahiye.
```

### A18 — Delivery assignment

```
⚡v2 (owner 2 Oct + C19): DISPATCH = POOL (on-duty rider khud "मैं ले रहा हूँ", row-lock se ek hi jeete) +
   admin/supervisor manual assign fallback. `settings.dispatch_mode` = POOL_AND_MANUAL | MANUAL_ONLY.
   Default seller ka order CONFIRMED par pool me; dusre seller ka READY_FOR_PICKUP par. Alerts/escalation: alerts module.
(v1 mool text:) Phase 1 me ADMIN/SUPERVISOR MANUAL (2 rider pe auto-algorithm likhna waste hai).

POST /admin/orders/:no/assign { riderId }   @RequirePermission('delivery.assign')
1. TRANSACTION
2. ⚠️ Ek order pe ek hi ACTIVE assignment (DB me unique nahi hai — reject ke baad dobara
   assign karna hota hai). Code me check:
   SELECT id FROM delivery_assignments
    WHERE order_id=? AND status IN ('OFFERED','ACCEPTED','PICKED_UP') FOR UPDATE
   mila → 409 "इस ऑर्डर पर पहले से डिलीवरी पार्टनर लगा है"
3. rider: role DELIVERY_BOY, status ACTIVE, staff_profiles.is_available
4. INSERT delivery_assignments {order_id, rider_id, job_type, status:'OFFERED',
     earning: settings.rider_per_delivery,
     delivery_otp: pad(crypto.randomInt(0,9999), 4)}
5. changeStatus(order, ASSIGNED, actor)
6. COMMIT → FCM push rider ko + socket `delivery.assigned`
   ⚠️ OTP sirf `order:{no}` room me (customer), `ops:*` me kabhi nahi

Rider accept → ACCEPTED (2 min me na kare → admin alert)
Rider reject → REJECTED + reason; order wapas READY_FOR_PICKUP; admin alert.
               Purani row history me rehti hai, nayi assign ho sakti hai.
Pickup → PICKED_UP (GATE-PAY-PICKUP lagega)
Deliver → customer se 4-digit OTP → A15 GATE-OTP

⚠️ delivery_otp JAANBUJH KAR plain text hai — customer ko dikhana bhi hai aur compare
   bhi karna hai. Short-lived, per-assignment, delivery ke baad NULL.
   Ye §SECURITY ke "OTP hamesha hash" niyam ka declared exception hai.
   Customer ko OTP dikhta hai: order page pe bada + PICKED_UP hone pe push me.
```

### A19 — Location pipeline (§LIVE_TRACKING.md poora padho)

```
Rider app: watchPosition, har 15 s, SIRF jab assignment ACCEPTED | PICKED_UP
socket.emit('delivery.location', {assignmentId, lat, lng, accuracy, speed, ts})

Server (TrackingGateway):
1. AUTH      socket.data.user maujood? role DELIVERY_BOY?
2. OWNERSHIP ye assignment isi rider ka? active hai? (30 s cache)
3. SANITY    lat 6–38 N, lng 68–98 E · accuracy > 200 m → "kamzor signal" flag
             ts 2 min se purana → discard (purana buffer)
4. THROTTLE  pichle accept se < 10 s → drop
5. DEDUPE    (assignmentId, ts) last 50 — same ts dobara → drop
6. MEMORY    in-process Map me last position       ← "live" ka source yahi hai
7. BROADCAST io.to(`order:{no}`) + io.to('ops:delivery') → 'delivery.location.updated'
8. PERSIST   ⚠️ SIRF in me se koi shart poori ho:
             (a) pichle DB point se > 100 m (settings.tracking_persist_meters)
             (b) pichle DB write ko 60 s ho gaye
             (c) pehla ping ya status change
             → INSERT delivery_locations
             Har 30 s: UPDATE tracking_sessions {last_lat, last_lng, last_ping_at, ping_count}

Bachat: 80 ping (20 min delivery) → 160 writes ki jagah ~48 writes (−70%)

STALE: last_ping_at > 90 s (settings.tracking_stale_seconds) → isStale: true
  ⚠️ UI: marker grey + "आखिरी अपडेट 4 मिनट पहले". PURANI LOCATION KABHI "LIVE" NAHI.
3 min ping nahi → session is_live=0 + customer ko "संपर्क टूट गया" + supervisor alert
120 min (tracking_auto_end_min) baad cron auto-close
```

### A20 — Socket.IO auth + rooms

```
io.use(async (socket, next) => {
  token = socket.handshake.auth?.token        ← query string me NAHI
  !token → next(Error('UNAUTHORIZED'))
  payload = jwt.verify(token)
  user = await users.findActiveById(payload.sub)     ⚠️ DB se — token se nahi
  !user || status != ACTIVE → next(Error('UNAUTHORIZED'))
  socket.data.user = { id, role, perms }
  next()
})

⚠️ CLIENT KABHI ROOM NAHI MAANG SAKTA. Connect ke baad SERVER join karta hai:
  sab           → user:{id}
  CUSTOMER      → order:{no} har active order ka
  DELIVERY_BOY  → delivery:{assignmentId} + order:{no} har active assignment ka
  perms.delivery.track → ops:delivery
  perms.orders.view_all → ops:orders
Naya order/assignment bane → SERVER us user ke socket ko room me daalta hai
  (io.in(`user:${id}`).socketsJoin(`order:${no}`))

⚠️ `socket.on('join', r => socket.join(r))` jaisa code KABHI mat likhna —
   ek line me koi bhi kisi ka bhi order track kar lega.

Client → server: SIRF ek event `delivery.location` (DELIVERY_BOY only, A19 ke checks ke saath)
  Baaki kuch bhi emit ho → ignore + audit warning; 3 baar pe disconnect
Ek user max 3 concurrent socket (4th pe sabse purana disconnect)
Reconnect pe: server `tracking.snapshot` bhejta hai (poora current state)
```

### A21 — Prescriptions

```
UPLOAD POST /prescriptions (multipart):
1. Auth CUSTOMER. RateLimit upload:{user} 10/day. Size <= 5 MB
2. MIME `file-type` se ASLI content dekh kar (extension pe bharosa nahi):
   image/jpeg, image/png, image/webp, application/pdf
3. Image → sharp se RE-ENCODE (EXIF strip, embedded payload nahi bachta)
   PDF → magic bytes + size; inline KABHI serve nahi
4. Filename server-generated UUID. User ka naam path me kabhi nahi
5. Store: {STORAGE_PATH}/private/rx/{userId}/{uuid}.{ext}   ← webroot ke BAAHAR
6. INSERT prescriptions {status:'PENDING_REVIEW'} → notify prescriptions.review wale staff

SERVE GET /files/rx/:token
  token = base64url({rxId, uid, exp}) + '.' + hmac_sha256(payload, APP_SECRET)
  1. hmac timing-safe verify → 403
  2. exp <= 10 min → 403
  3. ⚠️ AUR DOBARA authorization check (token purana ho par access beech me chhin gaya ho)
     Access: owner · ADMIN · `prescriptions.review` permission wala staff. Bas.
  4. Headers: private, no-store, nosniff, Content-Disposition: attachment
  5. audit_logs: prescription.view (kaun, kab, kaunsi)

REVIEW POST /prescriptions/:id/review { decision, note }
  @RequirePermission('prescriptions.review')
  status != PENDING_REVIEW → 409
  APPROVED → expires_at = +30d; order.prescription_status='APPROVED'; notify staff+customer
  REJECTED → order.prescription_status='REJECTED';
             changeStatus(order, CANCELLED, actor, note)   → A15 §11 (refund + restock)
  audit log

RETENTION: cron — settings.rx_retention_days (365) se purani files DELETE,
  row rehti hai `purged_at` ke saath. Privacy page pe likha ho.
```

### A22 — Wallet + Referral

```
Wallet ek append-only ledger hai. `balance` sirf fast read ke liye — sach transactions ka sum hai.
credit/debit(trx, userId, amount, source, ref):
  wallet FOR UPDATE → newBalance → UPDATE + INSERT wallet_transactions {balance_after}
  debit me pehle balance >= amount check
⚠️ Parent transaction ke andar call ho sake — apna BEGIN mat karna (Knex trx pass karo)
Daily cron reconciliation: SUM(ledger) vs balance mismatch → admin URGENT alert
  ⚠️ Chup-chaap fix KABHI mat karna

Referral.check(userId, order):   // DELIVERED/COMPLETED pe
  ⚠️ Ye asli paisa hai — bina guards ke fake account se ₹50 chhapna aasan hai
  1. ref = referrals WHERE referred_id AND reward_issued_at IS NULL → nahi to return
  2. COUNT(delivered orders) != 1 → return          (sirf PEHLE order pe)
  3. order.payment_status != 'PAID' → return        (paisa sach me aaya ho)
  4. (final_grand_total ?? grand_total) < settings.referral_min_order → return
  5. customer.phone_verified = 0 → return
  6. ref.referrer_id == userId → return
     referrer aur referred ka signup_ip ya address same → is_flagged=1, admin approve kare
  7. Aaj ke rewards >= settings.referral_daily_cap → skip + flag
  8. TRANSACTION: Wallet.credit(referrer, amount, 'REFERRAL_REWARD') + reward_issued_at
  9. notify referrer
```

### A23 — Reviews

```
ELIGIBILITY: order.status IN (DELIVERED, COMPLETED) AND order.customer_id = you
  AND delivered_at > NOW() - 30 days
  PRODUCT review sirf us order ke item ka (is_removed=0)
  RIDER review sirf usi rider ka
  DB: UNIQUE (order_id, target_type, target_id) → duplicate impossible → 409
comment 0-1000 chars, HTML strip, link mile → is_flagged=1
Aggregate turant (incremental):
  rating_avg = (rating_avg*rating_count + r) / (rating_count+1); rating_count+1
Nightly `ratings:recompute` cron poora dobara ginta hai (hidden/flagged theek karne ke liye)
⚠️ JSON-LD me aggregateRating TABHI jab rating_count >= 1 aur wahi number page pe dikhe.
   Fake/khaali aggregateRating = Google penalty.
Review request notification: DELIVERED ke 30 min baad, ek hi baar
```

### A24 — Services (booking)

```
SLOTS GET /catalog/services/:slug/slots?date=
  settings.service_open_time..close_time, settings.service_slot_minutes (120) ke slots
  Har slot: kitne technician free hain (staff_profiles.is_available − us slot ki bookings)
  Aaj ka slot jo already nikal gaya → mat dikhao
  capacity 0 → slot disabled ("भरा हुआ")

BOOK: cart item me slot_date + slot_start → order (A14, orderType='SERVICE')
  → service_bookings row (completion_otp ke saath)
  Order status: CONFIRMED → SCHEDULED
ASSIGN: technician (DELIVERY_BOY ya SUPERVISOR) → ASSIGNED → FCM push
START: technician "काम शुरू" → IN_PROGRESS + started_at
       (tracking session bhi start — customer dekh sakta hai ki banda aa raha hai)
QUOTE-BASED kaam (is_quote_based=1): technician final_amount daalta hai
  → customer ko approve karna padta hai (push + in-app) → tabhi COMPLETED
COMPLETE: customer se completion_otp → COMPLETED + completed_at + payment settle
RESCHEDULE: customer/staff, max 2 baar (reschedule_count), 2 ghante pehle tak
```

### A25 — Notifications

```
Notify.send(userId, type, title, body, linkUrl, data, channels[], dedupeKey?)
1. INSERT notifications (dedupe_key unique per user → duplicate chup-chaap skip)  ⚠️ §29
2. PUSH channel → Queue 'push.send'
   Mobile: FCM (device_tokens WHERE is_active) — INVALID_TOKEN/NOT_REGISTERED → is_active=0
   Web: Web Push VAPID (push_subscriptions) — 404/410 → delete row
3. SMS channel → Queue 'sms.send' (driver != null tabhi)
   ⚡v2: SMS sirf OTP/zaroori transactional (DLT template); marketing SMS nahi. Push + in-app pehle. Notification text
        me upar date-time + customer/seller/rider naam (v2 §9); templates hi/en Global Admin se.
Ek hi `INotificationProvider` interface ke peeche FCM aur WebPush dono.

Matrix:
  order.placed        → staff (orders.view_all) PUSH+IN_APP; customer IN_APP
  order.confirmed     → customer PUSH
  order.preparing     → customer IN_APP
  order.ready         → staff (delivery.assign) IN_APP
  delivery.assigned   → rider PUSH; customer PUSH (+ delivery OTP)
  order.picked_up     → customer PUSH "आपका सामान रास्ते में है"
  order.delivered     → customer PUSH  (+30 min baad review request)
  order.cancelled     → customer + staff PUSH
  payment.claimed     → ADMIN PUSH
  payment.verified    → customer PUSH
  rx.pending          → prescriptions.review staff PUSH
  rx.reviewed         → customer PUSH
  service.scheduled   → customer + technician PUSH
  stock.low           → inventory.manage staff, DAILY DIGEST (har item pe nahi)
  cod.high            → ADMIN (rider cod_in_hand > 3000)

Permission maango: pehla order SUCCESS hone ke baad soft-ask
  ("ऑर्डर की जानकारी पाने के लिए सूचनाएं चालू करें" [चालू करें] [बाद में])
  Page load pe KABHI nahi. "बाद में" pe 7 din chup.
```

### A26 — Jobs + cron

```
Queue.push(type, payload, delaySec?, priority?)
Queue.work(maxSec=50):
  claim: UPDATE jobs SET locked_at=NOW(), locked_by=:w
         WHERE done_at IS NULL AND failed_at IS NULL AND run_after<=NOW()
           AND (locked_at IS NULL OR locked_at < NOW() - INTERVAL 5 MINUTE)
         ORDER BY priority, id LIMIT 1
  job = SELECT WHERE locked_by=:w AND locked_at IS NOT NULL AND done_at IS NULL ORDER BY id LIMIT 1
  ok    → done_at, locked_by=NULL, locked_at=NULL
  fail  → attempts+1; >= max → failed_at + admin alert
          warna run_after = NOW() + POW(2, attempts) MINUTE, locked_at=NULL, ⚠️ locked_by=NULL
  ⚠️ locked_by clear na kiya to wahi failed job baar baar uthegi, ek hi run me saare
     retries kha jayegi, backoff kabhi nahi lagega, peeche ke push/SMS bhookhe rahenge

@Cron('*/5 * * * *') dispatcher — har task ka last-run `cron_state` TABLE me
  (⚠️ settings me NAHI — warna har 5 min settings badalti aur cache flush hota)
every run   : queue:work
every run   : orders:auto-cancel
              WHERE status='PENDING_PAYMENT'
                AND placed_at < NOW() - INTERVAL settings.order_auto_cancel_min MINUTE
                AND NOT (requires_prescription=1 AND prescription_status='PENDING_REVIEW')
                AND payment_status <> 'AWAITING_VERIFICATION'
              ⚠️ Rx-pending orders ko yahan se BAHAR rakho — warna har dawai ka order
                 30 min me mar jayega. Unke liye settings.rx_pending_timeout_hours (24)
              ⚠️ AWAITING_VERIFICATION bhi bahar — customer ne paisa bhej diya hai
every 15min : riders:offline-stale (last_ping 30 min nahi → is_available=0)
              tracking:auto-close (120 min purani live sessions)
daily 00:30 : analytics:rollup
daily 01:00 : backup:db (mysqldump --single-transaction | gzip, 14 din rakho)
              ⚡v2: VPS par backup `vps-backup` + Google Drive off-site (P0) karta hai — app ka ye task band/no-op;
              dono ek saath nahi (disk double). activity_logs retention bhi cleanup me (A29).
daily 02:00 : licenses:check (supplier FSSAI expiry — 15 din pehle warning)
daily 02:30 : cleanup (otp 7d, sessions expired 30d, rate_limits 1d, idempotency 1d,
              delivery_locations 7d, search_logs 90d, jobs done 7d, webhook_events 90d,
              carts 7d, prescriptions files > rx_retention_days)
daily 03:00 : sitemap:build
daily 03:30 : ratings:recompute
daily 04:00 : wallet:reconcile (mismatch → URGENT alert, chup-chaap fix nahi)
weekly Mon  : admin digest (orders, GMV, zero-result searches, low stock,
              atke hue payments, rider cod_in_hand)
⚠️ Lock file se overlapping run roko. Cron miss ho jaye to catch-up ho.
```

### A27 — Images

```
Upload: max 8 MB, real mime, dimensions <= 6000px
sharp: EXIF strip → resize → WebP q82
  ⚡v3.1 (C51): product = master 600×600 WebP 15–20 KB (quality auto-tune loop) + thumb 300×300; 1200w zoom NAHI
  product: 200w (grid), 600w (detail), 1200w (zoom)   supplier logo: 120w
  ⚡v2: ek common MASTER image per product (sab sellers), target 10–20 KB WebP, exact size owner tay kare (K1);
       default 1 image, global admin 6 tak allow kare; seller ka YouTube link offer par (A35)
  banner: 1200w + 600w
Filename: {slug}-{random6}-{width}.webp → uploads/products/{yyyy}/{mm}/
  (date folders — ek folder me hazaar files nahi)
DB me url, url_sm, width, height (⚠️ CLS zero ke liye zaroori)
Delete pe file bhi delete (orphan files disk khaate hain)
⚠️ Request time pe KABHI resize nahi
Frontend: next/image ya <img srcset> + width/height + loading="lazy" + decoding="async"
  LCP image: priority / fetchpriority="high"
```

---


---

## Part 2 — v2 algorithms (A28 se aage)

> Har naye phase se pehle us phase ka chhota design note (`docs/design/PN-*.md`: tables, endpoints, screens web+app,
> permissions, tests) likho — phir code. Design note me naya takraav mile to `DECISIONS_AND_CONFLICTS.md` me jodo.

### A28 — Feature flags (✅ P2.2 bana hua)

```
Catalogue: packages/shared-types/src/features.ts (FEATURES) — key, default, label hi/en, platform (web|app|both)
Storage: settings `feature_<key>_enabled` (+ verticals `vertical_<X>_enabled`) — is_public=1
Badalna: SIRF GLOBAL_ADMIN (SettingsService.update → isGlobalOnlySetting → 403 warna)
OFF ka matlab: API 404 · page 404 · nav/menu/footer/home/search/suggest/sitemap/JSON-LD se gayab · app me screen
  register hi nahi · push/notification bhi band. Ek hi helper: server `settings.feature(k)`, web `isFeatureOn`,
  app `useSettings().<flag>`. Copy-paste check kabhi nahi.
App-only flag: jo cheez Play policy se app me band rakhni ho (dawai, doctor) uska alag `<key>_app_enabled`.
Naya feature = pehle flag (default OFF jab tak staging verify na ho), phir code.
```

### A29 — Activity log + audit (✅ P2.3 bana hua)

```
audit_logs    = business badlav, before/after, KABHI delete nahi. Service transaction ke andar likhta hai.
activity_logs = HAR write request (POST/PUT/PATCH/DELETE) kisi ka bhi — middleware, response ke baad,
                fire-and-forget. 401/403 wale bhi. Body scrubbed (OTP/token/password/bank/Aadhaar/PAN drop,
                phone mask, 2 KB cap). Retention settings.activity_log_retention_days (30–730, default 180).
Padhna: activity = SIRF GLOBAL_ADMIN · audit = audit.view. Search: date range (IST), mobile ke last 4+ ank,
  role, action/path, nateeja (2xx/4xx/5xx). Web /admin/audit + app "Records".
Naya feature har badlav (dam, stock, payment, settings, staff, KYC, payout, flag) audit_logs me likhe.
```

### A30 — AreaRules: ilaka → gaon → zone → setting

```
Tables (additive): localities {id, village_id, name, name_hi, lat?, lng?, polygon_geojson?, is_active, sort}
  area_overrides ya nayi nullable columns (villages + localities):
    eta_minutes NULL, min_order DECIMAL NULL, delivery_fee DECIMAL NULL, cod_enabled TINYINT NULL
  Migration: purane villages.min_order/delivery_fee = 0 → NULL (unka matlab "default" tha); >0 → copy.
  addresses: locality_id NULL (additive)

resolve(address | {villageId, localityId}):
  for field in [eta, minOrder, deliveryFee, codEnabled]:
     value = locality[field] ?? village[field] ?? zone(village)[field] ?? settings.default_<field>
  NULL = upar wale se lo · 0 = "kuch nahi" (min order 0 = koi minimum nahi, fee 0 = free)
  eta 1..1440 minute (24 ghante tak); UI me 60+ ko "घंटे" me dikhao
  free_delivery_above (settings) fee ko 0 kar sakta hai — v1 jaisa
Cache: 60 s, kisi bhi gaon/ilaka/zone/setting save par invalidate
Kahan: village picker (har gaon ke saamne samay + ₹min), homepage strip, cart ("₹40 और जोड़ें"),
  quote, POST /orders, order page. Customer ko km kabhi nahi.
Admin: /admin/villages (web) + Villages (app): har row inline edit; "इलाके" sub-list; band karne se pehle
  30-din order wala warning (v1 A8.10). Permission: villages.manage (samay, ilake) + payments.rules (COD, min order).
Tests: priority (ilaka > gaon > zone > setting), NULL vs 0, picker me sahi samay, quote 422 MIN_ORDER_NOT_MET
  + "₹n aur", POST /orders me dobara check, purane order par asar nahi.
```

### A31 — PaymentRules: COD kab, kahan (ek hi helper)

```
cod_blackout_windows table: {id, start_time TIME, end_time TIME, days_mask TINYINT(7 bit, 127=roz),
  is_active, label_hi, label_en, created_by}  — IST (Asia/Kolkata), server ghadi
inWindow(now, w): start<=end → start <= t < end ; start>end (aadhi raat paar) → t >= start OR t < end
  days_mask: aadhi raat paar wale khand ka "din" = jis din khand SHURU hua
evaluate(ctx {user, items, offers, verticals, rules(A30), grandTotal}, nowIST) → paymentOptions[]:
  COD allowed tabhi jab SAB:
    1 settings.cod_enabled
    2 har item/offer cod_enabled (product + seller offer dono)
    3 koi vertical prepaid-only nahi (BUILDING_MATERIAL, BIKE_TAXI, WORKER, PLAN/subscription, DOCTOR)
    4 rules.codEnabled (ilaka/gaon)
    5 koi active blackout window nahi → until = khand ka end (IST)
    6 v1 trust gate (phone_verified / delivered count / cod_unverified_limit)
    7 review account / risk flag (jaise PLAY_REVIEW → sirf COD; flagged user → no COD)
  Pehli fail hone wali shart ki reasonHi/reasonEn wapas (ek hi wajah dikhao)
  UPI allowed: settings.upi_enabled && upi_vpa set · CASHFREE: gateway_enabled && keys set && webhook secret set
Order placement: evaluate DOBARA (7:59 quote, 8:01 order → COD mana, saaf sandesh)
COD-band / prepaid-only me bana order: PENDING_PAYMENT; CONFIRMED sirf payment pakka hone par
  (Cashfree webhook PAID, ya UPI admin verify) — upi_auto_accept_limit = 0 maano (C21)
Admin: Settings → भुगतान → "COD बंद रहने का समय" (+ जोड़ें / on-off / hatao) + "अभी COD: चालू / बंद (रात 10 बजे तक)"
  Permission payments.rules (ADMIN, GLOBAL_ADMIN; supervisor sirf grant se). Har badlav audit.
Tests: 7:59/8:00/9:59/10:00 seema; 22:00–02:00 paar; days_mask; har wajah; quote-vs-order; purana order safe.
```

### A32 — Global Admin control plane (sab kuch panel se)

```
Niyam: jo bhi business/integration value hai wo CODE me hardcode nahi — panel se.
Settings registry (shared-types): key, type (string|int|decimal|bool|json|time|secret|enum), group, label hi/en,
  help hi/en, validate (min/max/regex/enum), is_public, globalOnly, secret, requiresConfirm, platform.
  Admin UI registry se apne aap form banata hai (web + app) — naya setting = registry me ek entry.
Groups: brand (naam, logo, address, support email, social links, footer blocks) · business (UPI VPA, payee,
  store hours, default ETA/min/fee, free delivery above) · payments (COD, UPI, Cashfree keys, windows) ·
  delivery (dispatch mode, slots, rider earning, alerts timing) · catalog (image limits, best-seller weights,
  commission %) · notifications (templates hi/en, push on/off) · integrations (FCM, VAPID, SMTP, TURN,
  map tiles/routing URL, Play/App links) · security (retention, session limits, risk thresholds) · features (A28)
Secrets: encrypted at rest (AES-256-GCM, SETTINGS_ENC_KEY env — APP_SECRET se alag; migration approval se),
  kabhi wapas nahi dikhte (sirf "[set]"), audit me redact.
Env-only (bootstrap): DB_*, JWT_SECRET, JWT_REFRESH_SECRET, APP_SECRET, EDGE_SECRET, SETTINGS_ENC_KEY,
  aur OTP/SMS (owner rule) — panel me sirf status dikhao, badlav nahi.
Text overrides: i18n_overrides {key, lang, text, updated_by} — global admin kisi bhi allowlisted i18n key ka
  text badle; plain text only (HTML nahi), length limit, web + app dono `GET /content/i18n?v=` se lete hain (cache).
"Remove" = archive / hide / soft-delete. Kanooni record (order, payment, invoice, ledger, logs, KYC retention)
  kabhi hard-delete nahi. Har destructive action: confirm dialog + reason + audit.
Har panel screen: list (search, filter, pagination), add, edit, disable/enable, archive, history (audit) —
  web aur app dono me same, permission se render.
```

### A33 — Default seller "Fatanpur Bazaar" + seller offers (P3)

```
Tables (additive): sellers {id, user_id NULL, name, name_hi, slug, is_default, status, lat, lng, address,
  commission_pct, cod_enabled, rating_avg, rating_count, avg_pack_min, ...}
  seller_offers {id, product_id, variant_id NULL, seller_id, price, stock_qty, cod_enabled, buy_enabled,
  video_url NULL, status PENDING|APPROVED|REJECTED|REMOVED, reason, approved_by, pinned}
Migration (LIVE DATA — approval + backup + dry-run ginti + rollback script):
  1 INSERT sellers (is_default=1, "Fatanpur Bazaar"/"फतनपुर बाज़ार", store center, commission 0)
  2 har product → seller_offers (default seller, price = products.price, stock = products.stock_qty,
    cod = product ka, status APPROVED)
  3 products.price/stock_qty abhi rahenge (compatibility); naya code offer se padhega; ek release tak dono sync
Default seller: delete/disable nahi; login nahi; GLOBAL_ADMIN + ADMIN seller panel se chalate
Naya product → default seller (admin dusra chun sake). Suppliers = andar ki jaankari (C07).
Order item snapshot me seller_id, offer_id, seller_name.
Inventory ab offer-level: stock decrement/restore `seller_offers` par (decrementUnsigned niyam wahi).
```

### A34 — Auto best seller + admin pin

```
eligible = offers WHERE status=APPROVED AND buy_enabled AND stock>0 (PRODUCT) AND seller ACTIVE
score = w_stock·stockScore + w_speed·(1 − norm(avg_pack_min)) + w_price·(1 − norm(price)) + w_rating·norm(rating)
        − w_bad·norm(complaints_30d)          (weights settings se, default 0.2/0.25/0.35/0.2/0.3)
pinned offer (admin) hamesha jeetta hai jab tak eligible ho
Card par: best offer ka price + "{dukaan} से" · "दूसरे विक्रेता (n)" sheet: price, dukaan, rating (customer chahe to)
Cache 60 s; offer/stock/rating badalne par invalidate. One-tap Add to Cart = best offer.
Stock khatam → agla best offer suggest; price badla to customer ki "haan" ke bina cart nahi badlega.
```

### A35 — Seller offer approval + listing edit

```
Seller offer submit → PENDING → admin (catalog.review) APPROVE | REJECT(reason, seller ko dikhe) → REMOVE(reason) kabhi bhi
Admin offer polish kar sake (video link, labels) — seller ka PRICE kabhi nahi (server reject)
Naya product chahiye → seller request → admin master product banaye (common image, naam hi/en, category, synonyms)
YouTube: sirf youtube.com/youtu.be URL, privacy-enhanced embed (youtube-nocookie), click par hi load
```

### A36 — Variants / pack size

```
product_variants {id, product_id, label_hi, label_en, unit, unit_value, sort, is_active}
Offer per variant (price, stock). Card par default/sabse sasta variant; "विकल्प" sheet me baaki.
Cart/order item variant_id + snapshot label.
C307 — mool pack ka naam: products.pack_label_hi/en. Har pack: naam/kism, matra, unit, daam, stock alag-alag.
  assertDistinctPack(product, me): usi dikhne wali matra (unitLabel) ka doosra chalu pack ho to
    mere paas naam nahi (mool pack ko chhoot, jab doosre ka naam ho) → 422 "alag naam dein"
    naam (hi ya en, chhote-bade akshar barabar) kisi aur ka → 422
  pack banane, badalne, wapas chalu karne aur product ki matra badalne par chalta hai
  Likhawat har jagah packUnit = "naam · matra" (naam me matra pehle se ho to sirf naam): cart, order, bill, dukaan, rider, badi list
```

### A37 — Shop-wise shopping + multi-seller cart + ek payment

```
/dukan/{slug} page: dukaan ke saare APPROVED offers (listing builder wahi A9, seller filter)
Footer ke upar dukan patti: right→left auto, hover/tap par ruke, prefers-reduced-motion par static, cart bar/
  bottom nav ke upar, kuch na chhupe, lazy load (home budget)
Cart me kai sellers. Checkout = EK payment, EK order_group:
  order_groups {id, group_number, customer_id, payment totals}
  har seller ka alag order (orders.group_id, seller_id) — apna status, apna rider/pickup, apna COD amount
  Delivery fee: group par ek baar (AreaRules); split algorithm design note me (owner confirm)
Refund/cancel per seller order; group payment ka hisaab ledger me
⚠️ P3 design note me owner se confirm: kai dukaan = kai rider trip ya ek rider kai pickup
```

### A38 — Delivery slots

```
delivery_slots {id, label_hi, label_en, kind INSTANT|WINDOW, min_minutes, max_minutes, start_time?, end_time?,
  is_default, is_active, requires_admin}
Default "30–60 मिनट" selected. 2/4/6 ghante. Admin edit/disable.
Gaon ka min samay (A30) se pehle wala slot us gaon ko dikhe hi nahi.
Non-default slot ka order admin queue me (requires_admin). Store band (C22) → agla khula slot.
```

### A39 — Weekly / monthly plan (subscription)

```
plans {id, customer_id, address_id, start_date, end_date, slot_id, status ACTIVE|PAUSED|DONE|CANCELLED,
  total_paid, price_locked_at}
plan_items {plan_id, product_id/offer_id, variant_id, date, qty, unit_price_locked}
Banana: items + har date ki qty + slot → total → POORA PAISA ek baar (online; COD nahi — A31 prepaid-only)
Har din cron (subah) us din ke plan_items se order banao (order_group, source=PLAN, paid from plan balance)
Saaman na ho → customer se poochho (push + in-app): milta-julta item haan/na; "na" ya jawab nahi (cutoff) →
  us din ka paisa wallet me
Pause/skip (cutoff ke pehle), calendar view, admin ko "aaj ki plan deliveries" list
Customer ka pehle diya paisa = ledger (plan_ledger) + saaf T&C; cancel → bacha paisa wallet/refund
```

### A40 — Chat, helpdesk, WebRTC call

```
⚡v3.1 (C45): ab A57 customer-care model — ORDER kind sirf rider↔customer CALL (active order); baaki sab HELPDESK thread
conversations {id, kind HELPDESK|ORDER|SELLER, order_id?, status, created_by}
participants {conversation_id, user_id, role} · messages {id, conversation_id, sender_id, body, attachment?, created_at}
Access: SIRF participants (+ admin with support.view). Socket room `conv:{id}` — SERVER join karata hai (A20 niyam)
Rate limit per user; abuse report; attachments = A21 jaisa (real mime, re-encode, private, signed URL)
Phone number kabhi message me auto-detect karke mask (customer ↔ rider)
Call: WebRTC, signalling Socket.IO (`call.offer/answer/ice` sirf conv participants), TURN (coturn, apna)
  short-lived HMAC credentials (TTL 10 min); call log (kaun, kab, kitni der) — audio record NAHI
Helpdesk email: domain mailbox SMTP (panel se), ticket number
```

### A41 — Seller / rider / worker onboarding, KYC, payout, escalation

```
partner_applications (✅ P2.1) → KYC fields per role:
  SELLER: GST?, FSSAI (food ho to), shop registration, address proof, bijli bill, bank, PAN, Aadhaar (sirf last 4
    dikhe), MAP PIN (khud drag-confirm, India bounds, accuracy)
  RIDER: licence, RC, vehicle, address proof, bank · WORKER: photo, kaam, rate (din/aadha/ghanta), bank
KYC files: private storage, signed URL + dobara authz, retention policy; bank details encrypted (alag key)
Approve → role milta hai (application khud role nahi deta)
Seller order: notify → packing → "पिकअप के लिए तैयार" → pool. 20 min (setting) jawab nahi → escalation
  (admin chat/call ya dusre seller ko reassign — offer swap, customer price wahi rahe ya customer ki haan)
Commission: seller_ledger {order_id, gross, commission_pct, commission, net, status} — % admin se (default 10, default seller 0)
⚡v3.1 (C60): Payout MANUAL — admin bank se 24–48 h me (seller, worker, delivery boy, rider); partner_ledger se "bhejna baaki";
  24 h reminder, 48 h alert; "भेज दिया" {amount, paid_at, utr/reference, paid_by} → ledger entry + audit + partner notify + statement
```

### A42 — Returns / damage

```
Delivery ke waqt: customer khol ke dekhe → rider app "वापस किया" (item-wise) → order adjust (A16 niyam), refund
Delivery ke baad window (settings, default 3 min) → "शिकायत करें": photo zaroori (A21 upload niyam), reason
  → admin queue → refund (wallet/gateway partial) ya replacement order. Policy text admin se editable.
Abuse guard: per customer complaint rate, admin flag
```

### A43 — Refer & earn traceable funnel

```
referral_events {code, event LINK_OPEN|INSTALL|SIGNUP|FIRST_ORDER|DELIVERED|REWARDED|FLAGGED, user_id?, ip_hash, ua_hash, at}
Link: /r/{code} (web) + Play install referrer (app). Dashboard: har step ki ginti, conversion, flagged.
Reward sirf A22 ke saare guards ke baad. Feature flag `referral`.
⚡v3.1 (C56): reward default ₹10 (settings.referral_reward), trigger = referred ka pehla DELIVERED + PAID order; wallet me credit, kisi bhi order me use
```

### A44 — "आपके लिए" smart shelf (in-house, paid AI nahi)

```
Signals: purchase interval per product (median days between orders), last bought, frequency, co-purchase
  (same order pairs), mausam/tyohar calendar (admin editable), stock>0, vertical ON
score = due_soon (interval se) + co_purchase + seasonal boost − recently_bought
Nightly cron per active customer top 12 → cache table; home par categories se PEHLE (login + data ho to)
Privacy: sirf apna data, koi third party nahi
```

**Bana (P11a, C166) — `domain/shelf.ts`:**
```
din = order ka IST din · gap = median(alag dino ke beech) · ratio = (aaj − aakhri) / gap
ratio < 0.8, ya ek hi baar liya aur 7 din se kam → abhi ghar me hai → kisi bhi raaste se nahi
0.8 ≤ ratio ≤ 3 → DUE   = 4 + min(baar,6)×0.25 − |ratio−1|×0.5
warna           → OFTEN = 1 + min(baar,6)×0.25 − min(din,180)/360
WITH   = 1 + min(customers,20)×0.05   (90 din, ≥ 3 alag customer, jo usne nahi liya)
SEASON = +2 (pehle se list me) ya 1.75 (akela) — admin ki chalu tareekh
raat 03:20: har customer ke top 24 → user_shelf · page: stock + 2 din ke order dobara dekh kar shelf_items (6)
```

### A45 — Voice shopping + hands-free + guidance

```
Device ka free speech-to-text (Android SpeechRecognizer / Web Speech API) — server par audio NAHI jaata
Parser (server, deterministic): tokens → quantity (ek/do/paanch/aadha/sawa, kilo/gram/packet/darjan) +
  item match (name, name_hi, synonyms, transliteration, fuzzy) → [{offer, qty, confidence}]
Confirm screen HAMESHA (galat samjha to sudhar). COD order bolkar "हाँ" se; COD band ho to voice online
  payment par le jaaye. TTS guidance device ka.
Boliyan: jitna device recognizer samjhe (seema) — synonyms admin se badhte rahein
```

**Bana (P11b, C167) — `domain/list-parser.ts`:** 1000 akshar / 40 line tak. Line → saamaan ke tukde → matra + naap + naam.
SURE = ek saaf jeet; ASK = kai barabar, stock khatam, ya maang se bahut bada pack; NONE = nahi mila. Milte-julte naam (fuzzy) sirf 5+ akshar par.
Pack: exact → gunak (2 kilo = 2 × 1 kilo) → paas wala (`approx`). Jaanch screen ke niyam `shared-types/list-cart.ts` me (web + app ek hi).

**Bana (P11c, C168) — `shared-types/voice-guide.ts` (web + app ek hi):** `askYesNo` = bolo → POORA bol chuke tab suno → YES / NO / UNSURE (ek baar dobara).
`hearYesNo`: NO ka ek bhi shabd → NO; YES tabhi jab har shabd jawab ka ho (≤6). `paySentence`: wallet ka hissa hamesha bola jaata hai.
`checkoutStep`: ADDRESS → AREA → WAIT → HERE → PRESCRIPTION → READY, har kadam ka ek vaakya.
Order par `expected {total, wallet}` ≠ transaction wala quote, ya COD nahi → 422, kuch nahi banta.

### A46 — Photo-to-cart

```
On-device OCR (ML Kit text recognition, Devanagari) → wahi parser (A45) → suggestion cart → "कृपया जाँच कर आगे बढ़ें"
Confidence kam → "admin se madad" → photo private upload (A21) → helpdesk chat me admin cart bana ke bheje
```

**Bana (P11e, C170) — `shared-types/photo-list.ts`, `ReaderModule.kt`, `modules/shopping/list-photos.*`:**
App: photo → phone par hi padhai (ML Kit Devanagari, Play services se) → `joinRows()` (ek unchai ke tukde ek line, baayen se daayen; "1." hata; 40 line / 1000 akshar) →
list ke dabbe me → grahak sudhaare → wahi A45 ki jaanch → cart. Phone na padh paaye (NONE) ya hissa abhi download ho raha ho (WAIT) → photo customer care ko.
Website par padhai nahi: hamesha customer care. `list_photos`: NEW → READY (text) / CLOSED (wajah). Ek grahak ki max 3 NEW, din me 10. `list_photo_minutes` (30) baad ek alert.
`list_photo_days` (30) baad ya account band hone ki raat photo + text delete.

### A47 — Shaadi/puja bulk order

```
bulk_requests {customer, items text/parsed, matched[], unmatched[], est_total, status, assigned_to}
Customer: bolkar/type → total + jo system me nahi uski list → "6 घंटे में संपर्क" (setting)
Rider auto-assign NAHI; admin/supervisor chat + call se final price, payment link, delivery date manage
```

**Bana (P11d, C169) — `domain/bulk.ts`, `modules/bulk`:** NEW → CONTACTED → QUOTED → PAID → DONE; CANCELLED kisi bhi khuli haalat se.
Kul = Σ(ginti × daam) + delivery − chhoot, integer paise; 0 ya usse kam, ya column se bada → mana. Bhugtan: `version` = grahak ki screen wala, warna 409.
captured(): sahi version + poori rakam → PAID (zyada wapas); baaki sab → poora wallet me; ek payment id ek hi baar (`external_payments_seen`).
Sweep 5 min: NEW > `bulk_contact_hours` → escalation `BULK_CONTACT`; delivery se 1 din pehle; tareekh nikal gayi. Har alert ek baar.

**Badla (P11f, C171, owner 24 Dec):** poora pehle nahi — **advance pehle, baaki poora delivery par.** `advanceOf()` = kul × `bulk_advance_percent` (30), poore rupaye me upar, ₹1…kul; staff har daam me alag advance likh sake.
Advance aaya → status PAID (panel me "Accepted"); `due = final_total − amount_paid`. Bhugtan me `part: ADVANCE | BALANCE` zaroori (do baar dabane se baaki paisa nahi katta). Online reference: advance `BK-…-<v>`, baaki `BK-…-<v>B`.
Baaki: wallet / online / haath se darj (`payments.verify`). **due > 0 → "Delivered" 422.** Delivery se ek din pehle grahak ko baaki rakam ki soochna. Cancel → jo aaya wahi poora wallet me.

### A48 — Doctor consultation (P9, P6 ke baad)

```
Role DOCTOR (self-apply → admin verify: NMC/State Medical Council reg no + ID)
doctor_profiles, doctor_slots, consultations {patient, doctor, slot, problem_text, reports[], status, fee, paid}
Flow: patient slot chune → consent (Telemedicine Practice Guidelines 2020) → prepaid → video call (A40) →
  doctor prescription upload (private, signed URL) → patient ko dikhe; records retention
Flags: `doctor` (web) + `doctor_app` (app alag — Play objection par sirf app band)
```

### A49 — Worker booking

```
Worker profile (A41) · booking: kaam, din/aadha din/ghanta, date, address → prepaid (A31)
Worker accept → aaye → completion OTP (A24 jaisa) → payout (worker ledger)
Worker na aaye / mana → POORA refund (auto, wallet ya gateway)
Registration sirf Worker category page se
```

### A50 — Bike & taxi (P10 — legal check ke baad)

```
fare = base + per_km (₹8 default, panel) × route_km (self-host routing; road na mile → straight-line + saaf label)
Baithne se PEHLE poora prepaid. Rider = DELIVERY_BOY (parcel + ride). Ride OTP (pickup par). Live tracking A19.
Registration sirf Bike & Taxi category page se. Flag default OFF.
```

### A51 — Insaan + AI hacker se suraksha (defense in depth)

```
Auth: OTP config wahi; JWT 15 min + refresh rotation + reuse detection (A4); har request DB se role/status (A5)
Edge (Nginx, approval se): request size, slow-loris timeouts, per-IP connection limit, bad bot UA block,
  security headers, TLS modern only
App rate limits (SECURITY_AUDIT §5) + naye: chat, call signalling, upload, search, voice parse, partner apply,
  complaint, referral link — har ek ka bucket
AI/automated attacker: tez scripted traffic (high rate, enumeration of IDs, sequential order numbers, scraping),
  prompt/HTML injection in free text (chat, reviews, notes, i18n overrides) → plain text + sanitize + length cap;
  IDOR test har endpoint par; order/coupon/referral abuse scoring → flag + admin alert (auto-ban nahi, false positive)
Secrets: kabhi frontend bundle me nahi; panel secrets encrypted; logs me redact (A29 scrub)
Uploads: real mime + re-encode + private + signed URL + dobara authz (A21)
Payments: webhook HMAC + idempotent; client ka paid/price kabhi nahi maana
Monitoring: 401/403/429 spike, naye admin login, setting change, payout change → global admin alert
Har phase ke end: OWASP Top 10 + API Top 10 self-pentest (IDOR, auth bypass, mass assignment, injection, SSRF,
  upload, rate limit, business logic) → asli result TEST_REPORT me. "100% unhackable" ka vaada NAHI.
```


---

## Part 3 — v3.1 algorithms (10 Dec 2026)

### A52 — Location system (MASTER §11 ka algorithm)

```
Tables (additive): location_fixes {id, user_id, role, lat DECIMAL(10,7), lng DECIMAL(10,7), accuracy_m, captured_at,
  platform WEB|ANDROID|IOS, source DEVICE_GPS, ip_hash}
  addresses (+ additive cols): pin_source MAP_PIN|MANUAL|CUSTOMER_CONFIRMED, pin_confirmed_at, pin_confirmed_by, device_fix_id
  seller pickup pin: sellers.lat/lng + same confirm cols
  approach_points {id, owner_type ADDRESS|SELLER, owner_id, lat, lng, source AUTO_CANDIDATE|RIDER|ADMIN,
    status UNVERIFIED|VERIFIED|REJECTED, verified_by, verified_at, note}
  order_location_snapshots {order_id, pin_lat, pin_lng, pin_source, pin_confirmed_at, address_text, village_id,
    locality_id, approach_point_id NULL, seller_pickup_lat/lng}  — INSERT ek baar, UPDATE sirf audited destination-change flow
Client acquire: web watchPosition(highAccuracy, maximumAge 0, timeout setting) / Android Fused current location —
  N readings (setting, default 3, ya timeout) → sabse taaza + kam accuracy wala; stale (> setting s) drop
  accuracy > settings.gps_accuracy_threshold_m (500) → IGNORE (sujhav bhi nahi) → map gaon/ilaka ke center par
Pin: user drag → "यही सही जगह है" → POST pin {lat,lng,source, deviceFixId?}
Server validate(pt): finite + range → India bbox (sasta) → India boundary geometry (repo me versioned GeoJSON, K7) →
  service check: village active → allow (bahar zone ho to admin flag 'PIN_OUTSIDE_ZONE', A8 niyam 1);
  unlisted village → sirf allow_unlisted_gps_orders ON par
  DEVICE_GPS: accuracy + captured_at zaroori
  manual pin par GPS accuracy kabhi copy nahi
GeoJSON validate (zones, boundary): [lng,lat]; Point; Polygon/MultiPolygon har ring >=4, first==last, exterior+interior,
  self-intersection (open-source lib), India ke andar; galat → 422 + kaunsi ring/position galat; auto-fix nahi
Precision: DB DECIMAL(10,7); API string/number as-stored; client kabhi toFixed se coordinate nahi banata;
  rider ke dono map + admin + customer map ek hi API field padhein (test: deep-equal)
Routing (P5): IRoutingProvider → OSRM (UP extract ya service-area + buffer extract, RAM pehle naapo)
  no route → {kind:'STRAIGHT_LINE', label hi/en, straightKm} — jhootha route kabhi nahi
  approach candidate: nearest routable road points (motorcycle profile) → UNVERIFIED → rider/admin verify
Order snapshot: placement transaction me INSERT; address edit purane order ko nahi chhoota;
  active order destination change: customer confirm + audit; ASSIGNED ke baad sirf admin + customer confirm
Rider live GPS: A19 + India check; zone ke bahar reject NAHI (sirf flag); mock-location/jump flag
Tests: MASTER §11.15 ki poori list
```

### A53 — Category-wise COD + store hours (PaymentRules + AreaRules extension)

```
categories (+ additive): cod_enabled TINYINT NULL (NULL = vertical/global se), open_time TIME NULL, close_time TIME NULL,
  days_mask NULL, slot_set_id NULL
⚡ (C61) products/offers (+ additive) bhi: cod_enabled NULL, open_time NULL, close_time NULL, days_mask NULL, eta_minutes NULL
resolve(item, field): offer → product → category → vertical → global (NULL = upar se)
Delivery samay dikhana = MAX(AreaRules eta (A30), item eta); cart me sabse lamba item ka samay
Band item: card/page par "अभी दुकान बंद है — {open_time} बजे खुलेगी" (cart allowed; order agle khule slot ke liye)
COD shart (A31) me: har item ki category COD (NULL = upar se). Ek bhi category COD off → COD disabled + wajah
  "भवन सामग्री पर कैश ऑन डिलीवरी नहीं"
Store hours: item ki category band (IST, server) → us item ke liye agla khula slot; cart me mixed → checkout batata hai
  kaunsa item kab aayega (ya alag order group me split — design note me tay)
```

### A54 — Category slot sets (building material 8 h / 24 h)

```
slot_sets {id, name} · delivery_slots (A38) + slot_set_id
Building material default set: "8 घंटे में" (fee = settings.bm_fast_fee, panel) · "24 घंटे में" (fee = settings.bm_slow_fee, default 0 — K6)
Category ka slot_set → checkout par sirf wahi slots; gaon ka min samay (A30) se chhota slot nahi
Building material: COD nahi (vertical prepaid-only, A31)
Category page par: "दुकान/सामान जोड़ें" (seller apply, category pre-filled) + seller ho to "सामान लिस्ट करें"
```

### A55 — Seller order ring alert

```
Naya order (seller ka) → alerts module (rider wala) → seller ke devices: urgent channel, ringtone, on-screen card
  [पैक करना शुरू करें] — accept = PREPARING; settings: ring repeat, expiry, escalation (default 20 min → admin/customer care)
Seller ACCEPT ke baad "पिकअप के लिए तैयार" → READY_FOR_PICKUP → pool (A18 ⚡v2)
Web seller panel: sound + browser notification (permission soft-ask)
```

### A56 — Cashfree: saare online option

```
IPaymentProvider (Cashfree): createOrder(amount, orderGroup, allowedMethods[]) — allowedMethods = settings
  (upi, qr, card, netbanking, wallet, paylater) ∩ PaymentRules
Webhook: raw body HMAC → webhook_events dedupe → PAID / FAILED → order CONFIRMED / PAYMENT_FAILED (A15)
Return URL par sirf "status jaanch raha hai" — PAID kabhi client se nahi; poll + webhook
Refund full/partial (A16, A42), reconciliation cron (Cashfree settlement vs payments) → mismatch alert
UPI direct cutover: settings.upi_direct_enabled → Cashfree verified live hone par owner OFF kare (audit)
```

### A57 — Customer care hub (chat + call)

```
support_threads {id, user_id, user_role, status OPEN|PENDING|CLOSED, last_message_at, unread_for_care, assigned_to}
  — ek user ki ek khuli thread (order ref messages me)
List: ORDER BY last_message_at DESC; filter role/status/assigned; search naam/order number
Allowed: user → care (chat + call) · care → koi bhi · rider → active order customer (call only, number hidden,
  order DELIVERED/CANCELLED par turant band) · baaki seedha nahi (server enforce)
Call: WebRTC + TURN short-lived creds; max duration settings (support 300 s, doctor 600 s) → server end + client timer;
  bandwidth cap; log {from, to, kind, started, ended, seconds, ended_by} — recording nahi
Rate limit + abuse report + plain-text sanitize; attachments A21 niyam
```

### A59 — Rate boards (P9a, C152)

```
rate_boards {slug, feature_key} — kheti/kheti_rates · mandi/mandi_rates · sona-chandi/jewellery_rates (flag default OFF)
rate_items {board, name hi/en, unit hi/en, rate DECIMAL(12,2), rate_date, note, sort, is_active}
rate_history {item, rate, rate_date, changed_by} — append-only
Save (rates.manage = ADMIN + SUPERVISOR): PUT /admin/rates/:board/rates [{itemId, rate}] → transaction, FOR UPDATE;
  item board ka na ho → 404 (poora save ruk jaata); rate same aur aaj ka hi → skip; warna item update + history insert;
  ek audit 'rates.update' {before, after} sirf jab kuch badla
Public: GET /rates (sirf chalu board + aakhri tareekh) · GET /rates/:slug (flag off → 404; active item, trend = pichhle
  14 din me har din ka aakhri bhav, max 7 point)
Hatana = is_active 0 (public se gayab, admin me "Hidden"); kabhi delete nahi
```

### A60 — Shop self-listing (P9b-1, C153; A35 ke upar)

```
GET  /seller/catalog?q=&categoryId= → item_type PRODUCT only, name/name_hi/search_text LIKE (escaped), max 24, + packs + this shop's offers
POST /seller/offers {productId, variantId?, price>0, stockQty, codEnabled?, buyEnabled?} → seller = login ka shop (ARCHIVED nahi)
  → SellersAdminService.addOffer (PENDING; default seller / service / duplicate refuse) → products.manage walon ko alert
PATCH /seller/offers/:id → apna offer na ho → 404; stock/COD/buy turant; price badla aur APPROVED tha → PENDING (re-approval)
POST /seller/product-requests {name, pack, price, stockQty, categoryId?, note?} → NEW (ek dukaan ke max 50 NEW)
Admin: GET /admin/product-requests (products.view) · POST …/:id/done {productId?} | reject {reason!} (products.manage) → ek hi baar
Offer approve/reject/remove aur request done/reject → dukaan ke user ko notification (link /seller?tab=items)
Apply: categorySlug (sirf SELLER; anjaan slug chup-chaap chhoda) → partner_applications.category_id → admin list me categoryHi
```

### A61 — School / coaching listings (P9b-2, C154)

```
flag schools OFF → GET /listings, /listings/:slug, /listings/mine, POST /listings = 404 (admin endpoints khule)
POST /listings (login) {kind SCHOOL|COACHING, name 3–150, villageId? (active), villageText, address, classes, medium?, feesText?, timings?, about?}
  → koi field phone jaisa (/(\+?91)?[6-9]\d{9}/ spaces/dash ke saath) → 422; user ke 3 PENDING → 422; rate 10/din
  → slug = slugify(name + gaon) (khaali ho to -2, -3 …) → PENDING → content.manage walon ko alert
Admin: approve (PENDING|REJECTED|ARCHIVED) · reject (PENDING, wajah!) · archive (wajah!) → audit + bhejne wale ko notification
Public list: APPROVED, ?kind, ?villageId, naam se, 24/page · detail: review fields nahi
Pooछताछ: /mera/help?msg=<sawaal> (web) / Help {prefill} (app) — sirf box me likha, bhejna user ka kaam
```

### A62 — Escalation record (P9c-1, C155)

```
open(kind, ref{type,id,label}, cause, waitingSince) → INSERT IGNORE (unique kind+ref_id+open_slot=1) → ek khula row per intezaar
  wait_sec = abhi − waitingSince  (ORDER_RIDER: ready_at ?? confirmed_at ?? placed_at · SELLER_PACK: task created_at)
resolve(kind, refId, how, by?, at?) → open_slot NULL, resolved_at, resolution, resolve_sec = at − opened_at
Dohrana (C281, sirf TIMEOUT): intezaar = abhi − max(confirmed, ready, starts_at); ≥ alert_escalation_stop_hours (6) → chup · "intezaam kar raha hoon" ke alert_escalation_ack_quiet_min (30) tak chup. Board par order bana rehta hai
Hook: AlertsService.escalate (bheja gaya to) → open ORDER_RIDER · AlertsService.resolve → CLAIMED/ASSIGNED
      SellerService.escalate → open SELLER_PACK NOT_STARTED · SellerService.act → STARTED
Sweep (har minute, 200 tak): ORDER_RIDER — cancel → CANCELLED, active assignment → ASSIGNED (uska samay), delivered → DELIVERED
  SELLER_PACK — task CANCELLED / NEW nahi → STARTED · WORKER_ACCEPT (P9c-2) — NEW nahi → ACCEPTED/REFUNDED
Stats(days 7–90): IST din × kind ginti, har kind total/open/avg wait/avg resolve, kind×cause ginti
Galti → sirf log (business action kabhi nahi rukta)
```

### A63 — Worker booking flow (P9c-2, C156; A49 ka asli roop)

```
category.worker_booking=1 (sirf SERVICE) → quote: us item par codEnabled=false → COD 422; wallet/online se PAID
order SCHEDULED (after-hook) → workers = role WORKER ∧ ACTIVE ∧ worker_profiles.is_available=1 ∧ worker_skills ∋ category
  → har ek ko push (kind worker_offer, ghanti) + socket 'worker.offer'
offers(worker) = SCHEDULED ∧ worker item ∧ category ∈ skills ∧ koi active assignment nahi
accept: tx { order FOR UPDATE; status≠SCHEDULED ya assignment hai → 409; skill nahi → 404
  earning = jobValue × (1 − worker_commission_pct/100)  (jobValue = final_items_total ?? items_total + visiting_charge; pct default 0)
  INSERT delivery_assignments(job SERVICE_VISIT, ACCEPTED, rider_id=worker); service_bookings.technician_id=worker;
  status → ASSIGNED (SYSTEM_ACTOR) }  → grahak ko "worker.assigned"
start: sirf apna job → IN_PROGRESS · complete(otp): before-hook OTP jaanch → COMPLETED → after-hook kamai wallet (RIDER_EARNING, "काम की कमाई")
give-back(reason ≥3): sirf ASSIGNED, apna → assignment CANCELLED, technician NULL, status SCHEDULED, phir se offer + admin alert + escalation (WORKER_GAVE_BACK)
cron workers:escalate (har minute): SCHEDULED ∧ worker item ∧ assignment nahi ∧ paid_at/confirmed + worker_accept_minutes < abhi ∧ worker_escalated_at NULL
  → worker_escalated_at=abhi; alert delivery.assign; escalation WORKER_ACCEPT NOT_ACCEPTED (ASSIGNED/cancel par band)
Auto-refund NAHI — admin assign (WORKER bhi) ya cancel (cancel = jaisa ab, prepaid wapas)
payout dues: DELIVERY_BOY ∪ WORKER wallet balance > 0
```

### A64 — Doctor judna aur fees (P9d-1, C157; A48 ka pehla hissa)

```
Darwaza: category.doctor_booking=1 (SERVICE) ∧ feature doctor ∧ feature partner_apply → "डॉक्टर के रूप में जुड़ें"
  (app: + doctor_app) → /mera/partner?role=DOCTOR
apply(DOCTOR): feature doctor OFF → 404; doctor{regNo, council, qualification, speciality, experienceYears?, fee} zaroori (400)
  fee > doctor_fee_max (panel, 2000) → 422; columns partner_applications.doctor_*
approve(DOCTOR): actor = global admin ∨ permissions ∋ doctors.verify, warna 403 (partners.review akela nahi)
  tx { users.role=DOCTOR; doctor_profiles(upsert: naam, degree, specialty, reg_no, council, fee, listed=1, available=0,
       verified_by/at); doctor_fee_history(old NULL → fee, by doctor, 'registration'); sessions revoke; audit }
doctor PUT /doctor/me {fee?, about?, languages?, available?, reason?}: fee ≤ max; about/languages me phone jaisa text → 422;
  fee badli to tx { history(old→new, DOCTOR, reason) + audit doctor.fee }; same fee = kuch nahi
admin PUT /admin/doctors/:id {fee?, listed?, name/degree/specialty?, reason (≥3, zaroori)} (doctors.verify):
  history(old→new, ADMIN) + audit doctor.admin_edit + doctor ko notification (fee badli to)
public GET /doctors, /doctors/:id: feature doctor ON ∧ listed ∧ verified ∧ role DOCTOR ∧ ACTIVE; phone kabhi nahi
commission = doctor_commission_pct (0 default) — P9d-2 me booking par lagega
```

### A65 — Doctor consultation booking (P9d-2, C158)

```
slots: doctor POST {date ∈ [aaj, aaj+14], from, to} → har doctor_slot_minutes ka slot (beete samay chhod), max 48, duplicate ignore
open slots (public): doctor listed ∧ verified ∧ available ∧ DOCTOR ∧ ACTIVE; slot OPEN; shuru > abhi + 10 min
book: feature doctor; consent=true (400 warna); khud ko nahi; ONLINE ho to gateway ready (warna 422)
  tx { doctor row (listed/verified/available); slot FOR UPDATE: OPEN warna 409; shuru > abhi+10min
       fee = profile.fee; share = fee − percentOf(fee, doctor_commission_pct [0..50]); no = DC-YYYYMMDD-NNNN
       WALLET (ya fee 0): wallet.debit(fee, ORDER_PAYMENT, no) → CONFIRMED, slot BOOKED
       ONLINE: PENDING_PAYMENT, slot HELD }
  CONFIRMED → doctor + mareez notification (sirf number + samay; takleef nahi)
captured(no, gid, paise) [Cashfree webhook / reconcile]: same gid dobara → kuch nahi
  PENDING_PAYMENT ∧ paise ≥ fee → CONFIRMED, slot BOOKED (zyada aaya → farq wallet)
  warna (der se / kam) → paisa wallet me (ORDER_REFUND), PENDING ho to CANCELLED + slot khula
patient cancel: PENDING → CANCELLED (slot khula) · CONFIRMED ∧ shuru − abhi ≥ consult_cancel_hours → CANCELLED + poora paisa wallet + slot OPEN
doctor complete: apna ∧ CONFIRMED ∧ shuru ≤ abhi → COMPLETED + wallet.credit(share, RIDER_EARNING, no) + audit
doctor cancel (wajah) / admin cancel (wajah, doctors.verify): CONFIRMED → CANCELLED + poora paisa wallet + slot CANCELLED + audit
cron consults:sweep (har minute): PENDING_PAYMENT purana > consult_pay_minutes → EXPIRED + slot khula
  CONFIRMED ∧ slot_end + consult_overdue_hours < abhi ∧ alert nahi gaya → overdue_alert_at + notification doctors.verify (ek baar)
payout dues: DELIVERY_BOY ∪ WORKER ∪ DOCTOR wallet balance > 0
```

### A66 — Parāmarsh video call + parchi (P9d-3, C159)

```
room(no) [mareez ∨ us parāmarsh ka DOCTOR, warna 404]: open = status CONFIRMED ∧ abhi ∈ [shuru − join_before, ant + join_after]
call(no): feature doctor; party; open warna 422 (pehle: "HH:MM बजे से", baad: samay nikal gaya)
  doosra online (socket/presence) warna 409 OFFLINE
  conversation INSERT IGNORE (kind CONSULT, ukey C:<id>, user=mareez, partner=doctor, consultation_id)
  CallService.startConsult → ring {video:true, maxSec = clamp(doctor_call_max_seconds, 60..1800)} → answer → server MAX par kaate
  /chats/:id/call CONSULT ke liye 404 (us raaste ke niyam alag)
clients: offer/ICE jo peer banne se pehle aaye → queue; caller ka offer camera chalu hone ke baad (offerLater)
writeRx(no) [sirf us parāmarsh ka DOCTOR]: status ∈ {CONFIRMED, COMPLETED} ∧ shuru ≤ abhi warna 422
  COMPLETED ∧ completed_at + rx_edit_hours < abhi → 422 (band)
  noRestrictedDrugs = true (zaroori, 400) · kisi field me phone jaisa → 422 · ≤ 15 dawa
  upsert consult_prescriptions (doctor ka naam/degree/reg/council us din ka snapshot), version++ ; audit (sirf ginti)
  pehli baar → mareez ko notification (dawa/bimari nahi)
readRx(no): sirf mareez ∨ wahi doctor (admin bhi 404) · admin list me sirf hasRx
```

### A67 — Dusre bazaar ka link (P9e, C160)

```
link(settings) = null jab switch other_bazaar OFF ∨ url ≠ https://<host.with.dot>[path] (user@, space, http, javascript: → null)
web /dusra-bazaar: link ? 307 → link.url : 404 (noindex, robots Disallow, sitemap nahi) · patti me link sirf jab link ≠ null
app Home: link ? chip → Linking.openURL(link.url)
url sirf GLOBAL_ADMIN badle (settings registry globalOnly, pattern ^(|https://\S+)$)
```

### A68 — Sawari gaadi taiyar hai? + kanooni jaanch (P10a, C162)

```
need(kind) = settings ride_docs_<kind> (comma list, sirf jaane-pehchane kaagaz)
ready(v) = v.status = APPROVED ∧ ∀k ∈ need(v.kind): ∃ doc(kind=k, ACCEPTED, expires_on IS NULL ∨ expires_on ≥ aaj IST)
missing(v) = need ke woh k jinka aisa doc nahi · expiringSoon = taiyar kaagaz jinki tareekh ≤ aaj + ride_doc_warn_days
add vehicle: role DELIVERY_BOY ∧ flag rides warna 404 · reg_no = upper, space/-/. hata kar, Indian format ya BH · unique · ≤ 3 gaadi · seats bike 1 / auto ≤ 6 / taxi ≤ 8
add doc: apni gaadi warna 404 · INSURANCE/LICENCE/PERMIT/FITNESS/PUC → expires_on zaroori ∧ ≥ aaj · ≤ 5 MB, photo/PDF (bytes se), photo re-encode · ≤ 20 per gaadi
review: rides.verify · reject/remove = wajah ≥ 3 akshar (rider ko dikhti) · audit
file: signed token (10 min, viewer id) → rider khud ∨ rides.verify ∨ owner · attachment, no-store · audit
feature_rides_enabled 0→1: ride_legal_checks me valid_until ≥ aaj wala row ho warna 422 (enable guard)
legal check add: sirf GLOBAL_ADMIN · checked_on ≤ aaj · valid_until ≥ aaj aur ≥ checked_on
cron 09:05 roz: ACCEPTED kaagaz jinki tareekh kal se aaj+warn ke beech → rider ko (warn / khatam, dedupe) + reviewers ko ek · legal record warn ke andar → owner
```

### A69 — Sawari: kiraya, booking, rider, cancel, escalation (P10b, C163)

```
quote(kind, pickup, drop): flag rides ∧ ride_<kind>_enabled ∧ rate > 0 warna 422 · dono point India (A52) · pickup serviceable (A8 check: gaon ya zone)
  r = route(pickup, drop) · seedhi < 200 m → 422
  distanceM = r.ROAD ? roadM : round(straightM × clamp(ride_detour_factor, 1, 3)) · > ride_max_km × 1000 → 422
  fare_paise = max(min_fare, ceil(distanceM × rate_paise / 1000 / 100) × 100) · ridersOnline = readyRiders(kind).length
book: quote dobara · quotedFare ≠ fare → 409 (naya kiraya) · ridersOnline = 0 → 409 · customer ki khuli sawari → 409
  pickup pin = decidePin (GPS_CONFIRMED / MAP_PIN, fix id) · share = fare − percentOf(fare, clamp(ride_commission_pct, 0, 50))
  RD-YYYYMMDD-NNNN · otp = 4 ank (crypto) · WALLET → debit + SEARCHING (+ offer) · ONLINE → PENDING_PAYMENT (Cashfree RD-)
captured: PENDING_PAYMENT ∧ got ≥ fare → SEARCHING (+ zyada wapas) + offer · warna sab wallet me wapas (dupe payment id ignore)
offer: readyRiders(kind) − (ACCEPTED/ARRIVED/STARTED wale riders) → push ring + socket ride.offer
accept (rider): FOR UPDATE · SEARCHING warna 409 · duty on · us tarah ki gaadi taiyar · khud khaali → ACCEPTED (rider, gaadi) · escalation resolve
arrived: ACCEPTED → ARRIVED · start(otp): ACCEPTED/ARRIVED ∧ otp == ride_otp warna 422 (rate limit 10/10 min) → STARTED
complete: STARTED → COMPLETED + credit(rider, share, RIDER_EARNING)
giveBack (rider, wajah): ACCEPTED/ARRIVED → SEARCHING (rider hata, searching_since = abhi, escalation dobara ho sakta) + offer
cancel (customer): PENDING_PAYMENT → CANCELLED · SEARCHING → poora wapas · ACCEPTED/ARRIVED → fee = min(ride_cancel_fee, paid) rider ko, baaki wapas · STARTED+ → 409
admin: assign(rider taiyar ∧ khaali ∧ SEARCHING) · cancel(wajah) → poora wapas · list (rides.verify)
sweep (har minute): PENDING_PAYMENT > ride_pay_minutes → EXPIRED · SEARCHING > ride_accept_minutes ∧ escalated_at NULL → escalated_at, escalation RIDE open, rides.verify ko alert, ek baar aur ghanti
customer view: otp sirf SEARCHING/ACCEPTED/ARRIVED · rider sirf lene ke baad · cancelFeeNow · rider view: customer naam sirf apni sawari me
```

### A70 — Sawari: live jagah, chat, SOS (P10c, C164)

```
location(rider, no, {lat,lng,accuracy,ts}): DELIVERY_BOY ∧ us sawari ka rider warna 404 · status ∉ {ACCEPTED, ARRIVED, STARTED} → {accepted:false, NOT_ACTIVE}
  India ke bahar → drop · evaluatePing(per-ride state, A19 config) → drop (TOO_OLD / DUPLICATE / THROTTLED)
  accept → rides.last_lat/lng/accuracy/at (exact) · persist → ride_locations · socket ride.location → customer
customer view riderAt = sirf ACTIVE ∧ last_at ≠ NULL · stale = abhi − last_at > tracking_stale_seconds
khatam / cancel / give-back → state hata (give-back par last_* bhi NULL)
chat: POST /chats/ride/:no → feature support_chat ∧ rides · sawari ACTIVE ∧ (customer ∨ wahi rider) warna 404
  ukey RD:<rideId>:<riderId> · isActive = sawari ACTIVE ∧ rider_id == partner · call = voice_call ∧ active ∧ online
sos(u, no, {note?, lat?, lng?}): customer ∨ rider warna 404 · status ∈ ACTIVE ∪ {SEARCHING} warna 409
  ride_sos row (jagah sirf India me ho to) · audit · alert support.manage + rides.verify (push) · ops socket ride.sos
sos list/handle: isGlobalAdmin ∨ rides.verify ∨ support.manage · handle: note ≥ 3 · pehle se handled → 409
```

### A71 — Bahari bhugtan ek hi baar + slot ki ginti (C165)

```
firstSeen(ref, paymentId): INSERT IGNORE external_payments_seen(paymentId) → 1 = pehli baar · 0 = wahi dobara → kuch nahi · id NULL → true
captured(ref, id, got): row FOR UPDATE · row.gateway_payment_id == id → ruk · ¬firstSeen → ruk
  pehle se paid → wallet += got (poora) ; row waisi hi · got ≥ rakam → amount_paid = rakam, wallet += got − rakam · got < rakam → poora wapas + CANCELLED
book(sawari): users row FOR UPDATE → khuli sawari? → 409 · accept: staff_profiles FOR UPDATE → chalti sawari? → 409
slot(product, din): worker category → pool = ACTIVE workers jinke paas hunar (own ∪ parent category) ; warna technicians
  bhare = us pool ki bookings, order ∉ {CANCELLED, REJECTED, PAYMENT_FAILED} · jagah = max(1, pool) − bhare
worker accept: worker_profiles FOR UPDATE · uska ACTIVE kaam jiska samay takraaye → 409
```

### A72 — Kaun sa naksha: Google pehle, apna baad me (C253–C257)

```
mapswitch.take(project, sku): seema = min(sab project ki seema), kabhi 90% / 2000 se upar nahi
  mahina[sku] ≥ 90% × 70,000 → sab band, mahine ke ant tak · din[sku] ≥ seema → sab band, din ke ant tak (din, mahina = California)
  band hai → {ok:false} · warna ginti += 1 (pehle), phir {ok:true}
  ghadi peeche jaaye → purana din hi · seva beech mahine shuru → beete din = istemal ho chuke
naksha(): map_mode ≠ AUTO → OSM · teeno key nahi → OSM · switch chup → OSM · warna jo switch kahe
rasta(a, b, screen): screen Google par nahi → Valhalla / seedhi rekha
  take(routes) → Google(DRIVE, TRAFFIC_UNAWARE; sirf doori, samay, rekha)
  429 → sab band aaj · 400/401/403 → yeh project 30 min · 5xx/chup → ek baar phir, dobara chup → 5 min · khaali jawab → seedhi rekha
kiraya: quote → {doori, dono bindu, 10 min} par hamare dastakhat · book(parchi) → wahi doori → wahi kiraya
  Google se napa ho to table me doori = seedhi × detour (≈), Google ka number kabhi nahi
live(kaam, kaun): grahak | us kaam ka rider, warna 404 · rider → rasta ka agla bindu (pickup, phir drop)
  phone: rider ka bindu rekha par utaro → bachi doori, minute = kul samay × bachi / kul
  naya sawaal ⇔ naya kadam ∨ naya naksha ∨ (rekha se > 150 m ∧ pichhle se ≥ 90 s) ∨ (rasta nahi mila ∧ ≥ 5 min)
```

### A58 — Platform upgrade P2.0 (Node 26 · Next 16 · RN 0.88 · Socket.IO 4.8.x)

```
1 Baseline: saare test + build + harness + bundle size + home gzip + API p95 naapo (purane versions par)
2 Node 26: engines, Docker base image, CI; native deps (sharp, argon2/bcrypt, mysql2) rebuild + test
3 Next 16: middleware.ts → proxy.ts (Node runtime; lib/edge.ts ke edge-only niyam dobara jaancho), async cookies/headers/params,
  next lint → eslint CLI, revalidateTag 2-arg, images defaults, build output se JS size ki jagah apna naap script
4 RN 0.88 (New Arch only): react-native-geolocation-service → New-Arch-compatible open-source library (Fused provider);
  OrderAlertModule/OrderAlertPackage/FbMessagingService → TurboModule/compat jaanch; react-native-config, keychain,
  firebase, screens, svg versions; targetSdk 36, 16 KB pages dobara verify (objdump + zipalign)
5 Socket.IO server + clients 4.8.x latest patch (npm se version pakka)
6 Poora regression + harness + Playwright + APK build + owner emulator test + staging; rollback = purana image tag
```

### A73 — Phone kab aur kaise bajta hai (C258–C262)

```
bhejo(kind): kind ∈ {pool, incoming_order, seller_order, worker_offer, ride_offer, call, call_end} → sirf data, HIGH · warna notification + data
call shuru → turant push {callId, ringSec, declineKey}, ttl = ringSec · uthi / kati / samay khatam → call_end push
phone par (PhoneAlerts.kt): app saamne khuli → native chup, app khud bajati hai
  warna: wahi tag pehle se dikh raha → kuch nahi · channel ki ghanti baar-baar (INSISTENT) + full screen intent, ringSec tak
  samay khatam (order) → chup entry list me rehti hai
kholna: note me is install ka raaz nahi → anjaan app, chhod do
  SHOW (Android ne khud khola) → card, ghanti jaari · OPEN → uska panna · ACCEPT → claim · ANSWER → call pakki hote hi uthao (45 s tak)
app judi par peeche: socket se order / call → wahi native entry (push se pehle ya baad, ek hi baar bajta hai)
jaanch(kaun, kya): pehle Google se "sirf dekho" (validate_only) → kya kami hai turant · sab theek → 8 s baad asli
```

### A73b — Kitni ghanti, aage ki sawari, kaun kisse baat kare (C299–C301)

```
ginti(kaam) = ring_times_<kaam> || ring_times (4) · antar = us kaam ka intezaar ÷ ginti
sweep (30 s): beeta ≥ k×antar ∧ request_rings me k < ginti → phir ghanti, sirf unhe jinhone "vyast" nahi kaha · intezaar poora → admin (A62)
order: apne har minute · beeta ≥ pool_outside_minutes (2) ya apna koi free nahi → bahar wale bhi · alert_escalation_sec (240) → admin
sawari: ride_ring_delivery_times (2) × gap (2 min) → ride_ring_only_times (2) × gap (1 min) → admin
"vyast hoon" → job_declines(kaam, ref, user): suchi se hata, dobara nahi bajta · us group me koi na bacha → agla group abhi
aage ki sawari: abhi + 30 min ≤ starts_at ≤ abhi + ride_days_ahead din, warna 422 · rider/grahak ki doosri sawari 60 min ke andar → 409
  lead (30 min) se pehle: location nahi li jaati, rider doosra kaam le sakta hai · lead par dono ko yaad · 10 min der → rider + admin
baat(service, shreniyan, vyakti): LISTING → CATEGORY (apni, phir upar wali) → ALL → shuru ka niyam; kai shreni wale order me jitna kisi ek me khula
  chat/call ∈ BOTH | CUSTOMER | PARTNER | OFF · jise likha gaya wo jawab de sakta hai · server har message aur call par phir dekhta hai
  watch ALWAYS → customer care ki list me, aur dono ko likha dikhta hai ki team dekh sakti hai · handler_id → usi staff ke naam
```

### A74 — Notice board: kaun daale, kab dikhe, kab jaaye (C273–C278)
```
daalna(kind, kaun): switch band → 404 · SCHEME/JOB aur (admin nahi, manzoor nahi) → 403
  likha hua: number (Hindi ank bhi) ya bahar ka link → rok · linkUrl/admitUrl/resultUrl → https aur board_link_hosts me ho
  KHAD/LAND, admin nahi → aaj ke `board.create_khad|land` (audit) ≥ board_posts_per_day → rok
  LAND → fix = location_fixes[id, isi ka]; 15 min se purani ya accuracy > board_land_accuracy_m → rok; lat/lng wahi, bina badle
  LAWYER → ek aadmi ek, ek number ek; status = PENDING · baaki = LIVE
dikhna: status LIVE · likhne wala ACTIVE · expires_on khaali ya aaj ke baad
jaana(expires_on): KHAD = bana + 30 · LAND = kabhi nahi (setting 0) · SCHEME = aakhri din + 1
  JOB = parinam + 30 · parinam na ho: sabse baad ki tareekh + 365 (sarkari) / + 30 (private)
  har ghante `board:expire` row, vote, shikayat aur photo saath hatata hai
galat hai(kaun): ek aadmi ek baar · ginti ≥ board_report_limit → PENDING, admin ko khabar
  admin "theek hai" → LIVE, ginti 0; jo keh chuke unki dobara nahi ginti
vakil badle to (admin nahi) → phir PENDING · yojana/naukri wale ka haq gaya to badal bhi nahi sakta
zameen ki chat: ukey LN:{zameen}:{kharidar} · zameen LIVE rahe tab tak · 10 minute wali ghadi nahi
photo: 15 quality me se sabse achhi jo 20 KB me aaye, aadha-aadha karke dhoondhi (4 baar)
```
