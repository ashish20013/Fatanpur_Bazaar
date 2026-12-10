# Fatanpur Bazaar — developer notes (har AI/insaan developer ke liye pehla page)

Platform LIVE hai. Kaam shuru karne se pehle padho, isi kram me:
1. `docs/MASTER_INSTRUCTIONS.md` — saare niyam (yahi Claude Project Instructions me bhi hai)
2. `docs/DECISIONS_AND_CONFLICTS.md` — har takraav ka faisla (naya mile to yahin jodo)
3. `docs/ALGORITHMS_V2.md` — har business logic line-by-line
4. `docs/DEV_LOG.md` — aakhri kya hua, kya baaki hai (sabse naya upar)
5. `docs/ENGINEERING.md` — kaun sa feature/code kahan aur kyun

Sabse zaroori niyam (poore MASTER_INSTRUCTIONS §1 me):
- Production / staging / live data / VPS ko owner approval ke bina kabhi nahi chhoona. Deploy kabhi `seed` nahi.
- Migration sirf additive; DB badlav se pehle backup. OTP config jaisa hai waisa.
- Website + Android app saath; ek backend; har value Global Admin panel se (hardcode nahi).
- Code/comment/UI/data/commit me kisi AI ka naam nahi. Secret/OTP/password kabhi print ya commit nahi.
- "Done" sirf asli test output par. Har session ke ant me `docs/DEV_LOG.md` me entry.

Chalane ke command (sandbox):
- DB: `(setsid mysqld_safe > /tmp/mysqld.log 2>&1 &)` — test DB `fb_test` (user fb)
- API: `cd apps/api && npm run lint && npm run test:unit && npm run test:int`
- Web: `cd apps/web && npm run lint && npx next build` (lint = eslint CLI + tsc)
- App: `cd apps/mobile && npx tsc --noEmit` · screens: `tools/app-web-harness/README.md`
- Shared types: `cd packages/shared-types && npm run build`
