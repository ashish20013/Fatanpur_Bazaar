# ENGINEERING — kaun sa feature kahan hai, aur kyun

> Naye developer ke liye map. Har v2 phase ke saath badhta hai. Detail ke liye code ke comments padho —
> wahan "kyun" likha hai. Spec: Project instructions (v2) + `docs/V1` documents.

## Monorepo ek nazar me

| Jagah | Kya |
|---|---|
| `apps/api` | NestJS 11 API. `src/modules/<feature>/` — controller (patla) → service (logic) → SQL (Knex) |
| `apps/web` | Next.js 15. Public pages `src/app/(public)`, login ke baad `src/app/(app)` (mera / admin / supervisor / delivery) |
| `apps/mobile` | React Native 0.81 — ek app, role se navigation (`src/navigation/RoleNavigator.tsx`) |
| `packages/shared-types` | Enums, order state machine, feature list — teeno apps yahin se import karte hain |
| `tools/app-web-harness` | App ki asli screens browser me (react-native-web + Playwright) — bina APK test |
| `infra/vps` | VPS par owner ke chalane wale scripts |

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
- `TEST_LOGIN_PHONES` / `TEST_LOGIN_OTP` / `TEST_LOGIN_UNTIL` (`apps/api/src/config/env.ts`). API boot hi mana kar
  deta hai agar koi `ALLOWED_ORIGINS` staging/localhost nahi — live par chal hi nahi sakta.
