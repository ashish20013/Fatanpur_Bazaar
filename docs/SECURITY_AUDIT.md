# SECURITY_AUDIT.md
**Fatanpur Bazaar** · v3.0 · **Design-stage audit** (code likhne ke baad dobara chalega)
Instruction §21, §22, §23, §28, §30, §31, §32

> Status legend: ✅ design me tay · 🔨 code me implement hona hai · ⚠️ risk jo maanna padega · 🚨 blocker

---

## 0. Executive summary

| Area | Status |
|---|---|
| Role escalation (public registration) | ✅ 4 layers of defence, 11 attack cases test me |
| Authentication (OTP + JWT) | ✅ design tay, 🔨 implement |
| Authorization (RBAC + ownership) | ✅ matrix tay, 🔨 guards |
| Injection (SQL/XSS) | ✅ parameterised + React escaping |
| Payment integrity | ✅ server-side only; ⚠️ UPI manual verification ka risk maanna hoga |
| File upload (prescriptions) | ✅ private + signed URL + re-encode |
| Socket authorization | ✅ server-side rooms only |
| Secrets | ✅ env only, ⚠️ FCM service account file ka handling dhyan se |
| Audit logging | ✅ har dangerous action |
| Error handling | ✅ envelope + no stack traces |

**Koi 🚨 blocker nahi hai.** Do ⚠️ risks hain jo business decision hain (§9).

---

## 1. Role escalation — sabse zyada dhyan wala area (§4, §23, §35)

Poora detail `ROLE_PERMISSION_MATRIX.md` §0 me. Yahan audit ka nazariya:

| Layer | Kya rokta hai | Verify |
|---|---|---|
| 1. DB `DEFAULT 'CUSTOMER'` | INSERT me role na ho to CUSTOMER | ✅ MariaDB pe test kiya |
| 2. DTO whitelist | `role` field payload se kat jaata hai | 🔨 `ValidationPipe({whitelist:true})` |
| 3. Service hard-code | `role: Role.CUSTOMER` literal, spread mana | 🔨 code review checklist |
| 4. Alag admin route | `staff.create` permission + audit | 🔨 |

**Aur do defence jo maine add ki hain:**
5. **`settings.allow_admin_creation` default OFF** — ADMIN hone ke baad bhi naya ADMIN banane ke liye ek aur switch on karna padta hai. Ek galat click se poora control chala jaana mushkil ho jaata hai.
6. **Aakhri ADMIN lock** — system me kam se kam ek ACTIVE admin hona chahiye; aakhri ko disable/downgrade nahi kar sakte (khud ko lock out karne se bachav).

⚠️ **Code review ka permanent rule:** `auth.service.ts` me kabhi `...dto` spread na ho user
banate waqt. Ye ek line poori security tod deti hai. CI me ek grep check bhi lag sakta hai.

---

## 2. Authentication

| Cheez | Design |
|---|---|
| Method | Phone + OTP (password kahin nahi) |
| OTP generation | `crypto.randomInt(100000, 999999)` — ⚠️ `Math.random()` kabhi nahi |
| OTP storage | `bcrypt`/`argon2` hash. **Plain OTP kabhi DB me, log me, ya response me nahi** |
| OTP expiry | 5 min (`otp_ttl_seconds`) |
| Max attempts | 3 galat → OTP consume ho jaata hai, naya maangna padta hai |
| Resend cooldown | 60 s |
| Rate limits | phone: 3/15min · IP: 10/15min · verify: 5/15min |
| Enumeration | "OTP bhej diya" hamesha same response — chahe number registered ho ya na ho. Timing bhi constant (dummy hash compare) |
| Access token | JWT, **15 min**, `{sub, role, jti}` |
| Refresh token | 32 random bytes, **DB me sirf sha256 hash**, 30 din, **rotating** |
| Refresh reuse | Purana refresh dobara aaya → **poori chain revoke** + admin alert (token theft ka signal) |
| Role source | ⚠️ **Har request pe DB se** (30 s cache). Token ka role sirf hint hai |
| Logout | Session revoke (server-side) — sirf client se token hatana kaafi nahi |
| Staff login | Account pehle se hona chahiye. Anjaan number pe staff account **kabhi nahi banta** |
| Token storage (web) | Refresh: **httpOnly + Secure + SameSite=Lax cookie**. Access: memory. **localStorage me kabhi nahi** |
| Token storage (mobile) | `react-native-keychain` (Keychain / EncryptedSharedPreferences). AsyncStorage me nahi |

⚠️ **SMS driver abhi `null` hai** (DLT registration pending). Iska matlab launch se pehle
ek provider chahiye — warna login hi nahi hoga. Ye §9 me risk R2 hai.

---

## 3. Authorization (§7, §22)

- **Har** protected endpoint pe guard. Frontend route hiding ko security nahi maana gaya.
- Do alag layer: **permission** ("is tarah ki cheez") + **ownership** ("ye wali cheez").
- Ownership guard resource ko fetch karke controller me inject karta hai — controller dobara
  fetch nahi karta (TOCTOU race se bachav).
- ⚠️ **Dusre ka resource maangne pe `404` dena hai, `403` nahi** — warna attacker ko pata chal
  jaata hai ki wo ID exist karti hai (enumeration).
- `req.body.customerId` / `req.query.userId` / `req.params.riderId` pe **kabhi bharosa nahi**.

Test coverage: `ROLE_PERMISSION_MATRIX.md` §9 (17 test cases).

---

## 4. Injection & input

| Vector | Bachav |
|---|---|
| SQL injection | Knex/mysql2 parameterised binding. Raw SQL me bhi `?` binding. **String concat se query kabhi nahi.** Dynamic `ORDER BY`/`LIMIT` sirf allowlist se |
| XSS (web) | React default escaping. `dangerouslySetInnerHTML` sirf admin-authored content pe, aur wahan bhi sanitizer (allowlist: p, b, i, ul, ol, li, a[href], h2-h4, br) |
| XSS (stored) | Product naam, review comment, address — sab escape hokar render hote hain |
| CSRF | JWT `Authorization` header me (cookie-based auth nahi) → CSRF surface nahi. Refresh cookie `SameSite=Lax` + refresh endpoint pe origin check |
| Mass assignment | Zod schema + `whitelist: true` — unknown fields gir jaate hain |
| Prototype pollution | `JSON.parse` reviver nahi, `Object.assign` user input pe nahi |
| Path traversal | Upload filenames server-generated (UUID), user ka naam kabhi path me nahi |
| SSRF | Koi user-supplied URL fetch nahi hoti |
| Command injection | `exec`/`spawn` user input ke saath kahin nahi (mysqldump ke args hard-coded) |
| ReDoS | Regex simple aur bounded; input length limits pehle |

---

## 5. API hardening (§21)

```ts
app.use(helmet({ contentSecurityPolicy: {...}, hsts: { maxAge: 31536000 } }));
app.use(json({ limit: '1mb' }));                 // upload route pe alag 8 MB
app.enableCors({ origin: env.ALLOWED_ORIGINS.split(','), credentials: true });
// ⚠️ origin: true / '*' kabhi nahi — allowlist hi
app.useGlobalPipes(new ZodValidationPipe({ whitelist: true }));
app.useGlobalFilters(new AllExceptionsFilter());
app.useGlobalInterceptors(new TransformInterceptor(), new AuditInterceptor());
```

**Rate limits (DB-backed, Redis nahi):**
| Bucket | Limit |
|---|---|
| `otp:send:{phone}` | 3 / 15 min |
| `otp:send:ip:{ip}` | 10 / 15 min |
| `otp:verify:{phone}` | 5 / 15 min |
| `login:ip:{ip}` | 20 / 15 min |
| `order:place:{user}` | 6 / 60 min |
| `api:{ip}` | 300 / 5 min |
| `search:{ip}` | 120 / 5 min |
| `upload:{user}` | 10 / day |
| `contact:{ip}` | 3 / 60 min |
| `socket:connect:{user}` | 3 concurrent |

**Security headers** (web + api dono):
`Strict-Transport-Security` · `X-Content-Type-Options: nosniff` · `X-Frame-Options: DENY` ·
`Referrer-Policy: strict-origin-when-cross-origin` ·
`Permissions-Policy: geolocation=(self), camera=(), microphone=()` · CSP (`script-src 'self'`)

---

## 6. File uploads — prescriptions (§28)

Ye **health data** hai. Sabse sakht handling:

```
1. Size ≤ 5 MB (route-level limit, global 1 MB se alag)
2. MIME `file-type` library se ASLI content dekh kar — extension pe bharosa nahi
   Allowed: image/jpeg, image/png, image/webp, application/pdf
3. Image ho to sharp se RE-ENCODE (EXIF strip, koi embedded payload nahi bachta)
4. PDF ho to magic bytes + size check; inline kabhi serve nahi, hamesha attachment
5. Filename server-generated UUID. User ka naam/extension path me kabhi nahi
6. Storage: storage/private/rx/{userId}/{uuid}.{ext}  ← webroot ke BAAHAR
7. Serve: GET /files/rx/:token
     token = base64url({rxId, uid, exp}) + '.' + hmac_sha256(payload, APP_SECRET)
     - hmac verify (timing-safe)
     - exp ≤ 10 min
     - ⚠️ AUR uske baad DOBARA authorization check (token purana ho sakta hai par
       user ka access beech me chhin gaya ho)
     - Headers: private, no-store, nosniff, Content-Disposition: attachment
8. Access: owner · ADMIN · `prescriptions.review` permission wala staff. Bas.
   ⚠️ "koi bhi staff" nahi.
9. Har view audit_logs me (kaun, kab, kaunsi rx)
10. Retention: `rx_retention_days` (365) ke baad file delete, row `purged_at` ke saath rehti hai
11. Virus scanning: shared hosting pe ClamAV nahi chal sakta.
    ⚠️ Iski jagah: re-encode (jo 95% payloads maar deta hai) + PDF ko kabhi inline na dena
    + executable extensions block. VPS pe jaane pe ClamAV add karna. → RISK R3
```

Baaki uploads (product images, ID proof): product images public, ID proof private + admin-only.
`uploads/` folder me PHP/JS execution server config se blocked.

---

## 7. Payments (§30)

| Rule | Implementation |
|---|---|
| Client ka `payment_success=true` | **Kabhi trust nahi.** Server hi status set karta hai |
| Amount | Hamesha server calculate karta hai (`/orders/quote`). Client ka amount discard |
| COD | Delivery OTP verify hone pe hi PAID |
| **UPI (HDFC direct)** | Customer intent/QR se bhejta hai → UTR daalta hai → `AWAITING_VERIFICATION` → **ADMIN** bank/UPI app me dekh kar verify karta hai → PAID |
| UTR duplicate | `payments.upi_utr` UNIQUE — ek UTR do order pe nahi lag sakta |
| UPI verify kaun | **Sirf ADMIN** (`payments.verify`). SUPERVISOR ko default me nahi |
| Prepaid gate | `prepaid_required_before_pickup` — non-COD order PAID hue bina PICKED_UP nahi ho sakta |
| Gateway (future) | Webhook + HMAC signature (timing-safe) + `webhook_events` table se idempotency + hamesha 200 return |
| Duplicate order | `order_idempotency` (INSERT-first, unique key) |
| Payment success par order fail | Order transaction pehle commit hota hai, payment intent uske baad. Agar payment aaya aur order nahi bana → `webhook_events` me orphan row + admin alert queue |
| Refund | Sirf `payments.refund` permission + audit. Default: wallet credit (instant, dispute-free) |

⚠️ **UPI manual verification ek asli risk hai** — §9 R1.

---

## 8. Audit logging (§31)

Ye actions **hamesha** log hote hain (`audit_logs`, before/after JSON ke saath):
```
staff.create · staff.disable · staff.enable · staff.role_change · permissions.change
product.price_change · product.create/delete · inventory.adjust
order.status_change (manual) · order.cancel · order.adjust
payment.verify · payment.reject · refund.initiate
delivery.assign · delivery.reassign · cod.settle
settings.change · prescription.view · prescription.review
user.disable · login.staff · login.failed (5+ attempts)
system.bootstrap (pehla admin)
```
- `audit_logs` **kabhi delete nahi** hoti (cleanup cron isko chhoota nahi).
- Log me kabhi nahi: OTP, token, password hash, poora phone (masked: `9876XXXX10`), prescription content.
- Admin panel me searchable viewer (`audit.view` permission).

---

## 9. Risks jo maanne padenge

| ID | Risk | Impact | Mitigation |
|---|---|---|---|
| **R1** | **UPI manual verification** — koi galat/farzi UTR daal kar order aage badha sakta hai jab tak admin check na kare | Medium | `upi_auto_accept_limit` (₹500) se upar ka order admin verify ke bina CONFIRMED nahi hota · UTR unique · pickup se pehle PAID mandatory · admin ke liye roz "atke hue payments" report. **Asli fix: payment gateway** — jab volume badhe |
| **R2** | **SMS/DLT abhi nahi hai** → OTP deliver nahi hoga → login band | 🚨 launch blocker | DLT registration **abhi shuru karo** (1–2 hafte). Tab tak: staff ke liye admin manually OTP bypass nahi kar sakta — isliye ye launch se pehle solve karna hi hai |
| **R3** | **Virus scanning nahi** (shared hosting pe ClamAV possible nahi) | Low | Re-encode + PDF inline block + extension allowlist. VPS pe ClamAV |
| **R4** | **Do apps ek plan pe** — ek app ka bug (memory leak) dusre ko gira sakta hai | Medium | `--max-old-space-size=384` per process · alag DB user/password · UptimeRobot dono pe |
| **R5** | **Hostinger pe WebSocket verify nahi hua** | Medium | Polling fallback code me. Launch se pehle test (`HOSTING_CAPACITY.md` §6) |
| **R6** | **Firebase service account JSON** server pe rakhni padegi | Medium | File webroot ke bahar, `chmod 600`, git me kabhi nahi (`.gitignore` + pre-commit hook). Rotate karne ka rasta documented |
| **R7** | Shared hosting pe **doosre tenants** | Low | Hostinger ka isolation. Sensitive data DB me, aur DB password strong + app-specific user |

---

## 10. Secrets — kya kahan

| Secret | Kahan | Frontend me? |
|---|---|---|
| `DB_PASSWORD` | server env | ❌ kabhi nahi |
| `JWT_SECRET` (≥32 bytes random) | server env | ❌ |
| `JWT_REFRESH_SECRET` (alag) | server env | ❌ |
| `APP_SECRET` (file token HMAC) | server env | ❌ |
| `SMS_API_KEY` | server env | ❌ |
| `FIREBASE_SERVICE_ACCOUNT` (JSON path) | server file, chmod 600 | ❌ |
| FCM **client** config (apiKey, projectId) | mobile app bundle | ✅ ye public hai, theek hai |
| `UPI_VPA` | DB settings | ✅ customer ko dikhana hi hai |
| Map API key (Google, C253) | panel: server key encrypted, wapas nahi dikhti; website aur Android key **restricted** (domain / package + SHA-1) | website aur Android key haan, sirf restricted; server key kabhi nahi |

**Boot pe env validation** — koi secret missing ya default value ho to app **start hi na ho**
(chup-chaap default se chalne se accha hai saaf fail hona).

---

## 11. Error handling (§32)

```ts
// AllExceptionsFilter
// Customer ko:
{ ok: false, error: { code: 'ORDER_STOCK_OUT', message: 'आलू का स्टॉक खत्म हो गया' } }
// Unknown error pe:
{ ok: false, error: { code: 'INTERNAL', message: 'कुछ गड़बड़ हो गई। दोबारा कोशिश करें।',
                      ref: 'a3f9c1' } }   ← ref se log me dhoondh sakte ho
// Log me: poora stack, request id, user id, route, sanitized body
```
- Stack trace, SQL error, file path — **kabhi response me nahi**
- `NODE_ENV=production` me Nest ka detailed error output off
- 4xx `warn` level pe, 5xx `error` level pe + admin alert (5 min me 10 se zyada 5xx)

---

## 12. Pre-launch security checklist

```
[ ] JWT_SECRET / REFRESH_SECRET / APP_SECRET — 32+ random bytes, dono apps ke ALAG
[ ] DB user sirf apne DB pe (GRANT ALL ON fatanpur_db.* — global nahi), alag password
[ ] .env git me nahi (.gitignore + pre-commit grep hook)
[ ] Firebase JSON webroot ke bahar, chmod 600
[ ] CORS allowlist me sirf apne domain (no '*')
[ ] Helmet + HSTS + CSP on, headers curl se verify
[ ] Rate limits chalu — OTP pe khud test karke dekha
[ ] Sab 17 RBAC test pass (ROLE_PERMISSION_MATRIX §9)
[ ] Prescription URL bina token / expired token se 403
[ ] uploads/ me PHP/JS execution blocked (server config)
[ ] Error response me stack trace nahi (prod build pe curl karke dekha)
[ ] Pehla admin CLI se bana, SETUP_TOKEN uske baad hataya
[ ] settings.allow_admin_creation = OFF
[ ] Backup chal raha hai AUR ek restore test ho chuka hai
[ ] UptimeRobot dono apps pe
[ ] WebSocket transport test ho chuka (§R5)
[ ] SMS provider live (R2) — warna launch nahi
```

---

## 13. Code likhne ke baad ka audit (ye document tab update hoga)

Abhi ye **design audit** hai. Code aane ke baad ye check hone hain:
- `npm audit` — koi high/critical dependency nahi
- Har guard ka test (bypass ki koshish ke saath)
- Ek round manual pentest: role escalation, IDOR, socket room jump, upload bypass
- Secrets ke liye `git log -p | grep -iE "secret|password|key"` scan
- Production build me source maps public na hon

## 14. 29 Dec 2026 — owner ki 13 suraksha line ke baad kya hai

| Kya | Haal |
|---|---|
| Admin/staff ka doosra taala (TOTP, kaagaz wale code) | bana, C268; chalu owner karega |
| Script injection | naam me tag server par mana (C265); CSP nonce, `unsafe-inline` script me nahi (C266) |
| Packages | api, web, app: `npm audit` 0. Har hafte GitHub par dobara |
| Log | phone, token, key likhne se pehle kaate jaate hain (`scrubText`) |
| Ijaazat ke 45 switch | har ek panel ki asli request se band/khula jaancha: `permission-switches.spec.ts` |
| Band kiya aadmi | agli request par hi bahar; OTP se wapas nahi (`people.spec.ts`) |
| Chalti site par jaanch | `tools/site-check.mjs`: kuch nahi mila (sandbox). OWASP ZAP GitHub par |

**Nahi hua:** WAF aur HTTP/3 (server ka kaam, alag plan aur approval) · server ke khule port aur database ki pahunch dekhna (read-only command owner chalayega) · bahar ke kisi visheshagya ka pentest. Style me `unsafe-inline` baaki hai.

## 15. 31 Dec 2026 — app Play par jaane se pehle poori jaanch

| Kya | Nateeja |
|---|---|
| Har raasta (route) bina login, galat role se, bina ijaazat (`security-sweep.spec.ts`) | bina login 401, galat role 403; khule raaston ki list wahi jo tay hai |
| Ajnabi ki jaanch (`apps/api/test/tools/strangers.ts`): naya customer, rider, seller, worker, doctor; doosron ke asli order, sawari, dawa, parcha, kaagaz, chat ke number | 162 raaste, 54,336 sawaal, server galti 0. Kisi aur ki koi jaankari nahi khuli |
| Usme mila | rider kisi bhi order par "mana" likh sakta tha: band (C303) |
| Naye raaste (C299–C301) | niyam sirf Global Admin, ek vyakti ka `partners.review`; button server ke har message aur call par dobara jaanche jaate hain |
| Login | OTP 3 galat ke baad band, number aur IP par had, staff ka doosra taala, purana session dobara chale to poori kadi band: `auth`, `mfa`, `rbac`, `roles` |
| Code me khoj | jodi hui SQL sirf tay shabdon se · HTML server par saaf hoti hai · bahar ki call tay pate par hi · login ke baad ka link sirf apni site ka |
| Packages | `ws` ki 2 kamzori (server aur app) band; `npm audit` 0 |

**Nahi hua:** bahar ke visheshagya ka pentest, live server par hamla-jaanch (live par koi likhne wali jaanch nahi ki), asli phone.

## 16. 31 Dec 2026 — email se login (C305)

| Hamla | Bachaav, aur kahan jaancha (`mail-login.spec.ts`) |
|---|---|
| Code ka andaaza | 5 koshish, compare se pehle gini jaati hai (ek saath 7 bheji: sab band), 10 min, ek baar (ML-03) |
| Kaun grahak hai, yeh poochna | bhejne ka jawab hamesha ek jaisa (ML-03) |
| Doosre ka email ya number apne khaate me | usi par aaya code zaroori, code usi user aur usi kaam ka; profile form se login wali email nahi badalti (ML-03, ML-06) |
| Hamara `contact@` mailbox padh kar panel me ghusna | staff ko doosra taala zaroori; taala abhi laga na ho to bhi mana, warna padhne wala khud laga leta (ML-07) |
| Admin kisi bade khaate me apni email jode | ijaazat ka tick, staff ke khaate sirf malik, audit aur us aadmi ko soochna (ML-08) |
| Hataya hua aadmi doosre darwaze se | number aur email dono band; naye email khaate me wahi number pate par ho to order nahi (ML-09) |
| Mail server badal kar code apne paas mangana | `smtp_*` sirf malik (ML-01) |
| Mailbox ki had khatam karna | din ki had, IP ki had, malik ko ek khabar (ML-10) |
| Email me header ghusana | pata sakht niyam se, `\r\n` mana (ML-03) |

**Dhyan:** Zoho ke mailbox par do-charan wala login aur mazboot password zaroori hai; wahan "Sent" me code dikhte hain.

## 17. 1 Jan 2027 — final jaanch: suraksha, login (authentication), ijaazat (authorization)

31 Dec subah 4 baje ke baad ka saara badlaav dobara padha gaya, phir poori jaanch chali.

**Jo mila aur theek hua**

| Kitna gambhir | Kya | Ab |
|---|---|---|
| Madhyam | Email hatane ya badalne ke baad bhi us email se khula login chalta rehta | purane login turant band; khud badalne wale ka apna login bana rehta hai (ML-02, ML-08) |
| Madhyam | Request me aadha emoji ho to activity record likha hi nahi jaata: hamla karne wala nishaan chhupa sakta tha. Lambe sandesh me emoji kat jaane par notification bhi chhoot sakta tha | darwaze par saaf, aur record/notification/queue likhte samay bhi (`common/utils/json.ts`, ACT-09, `json.spec.ts`) |
| Kam | Ek mailbox par din bhar code bhejte rehna, ya ek jagah se poori dukaan ki din ki had khatam karna | ek pate par din me 12, ek IP se din me 100 (ML-12) |
| Kam | Admin jab kisi ki email jodta, activity record me poori email rehti | `r***@…` jaisi dhaki hui (ML-12) |
| Kam | "Email jaanch" button atak sakta tha jab mail server jawab na de | 6 se 9 second me saaf wajah |

**Jo chala**

| Kya | Nateeja |
|---|---|
| Har raasta bina login, galat role, bina ijaazat (`security-sweep`) | sab band; khule raaston ki list wahi jo tay hai |
| Ajnabi (`strangers.ts`): 5 tarah ke naye log, doosron ke asli number | 162 raaste, 52,072 sawaal, server galti 0, kisi ki jaankari nahi khuli |
| `rbac`, `roles`, `permission-switches`, `mfa`, `auth`, `mail-login`, `attack` | sab pass |
| Chalti site par `site-check.mjs` | kuch nahi mila |
| `npm audit` (server, website, app) | 0 |

**Nahi hua:** bahar ke visheshagya ka pentest · live server par hamla-jaanch · asli phone. "100% surakshit" koi nahi keh sakta.
