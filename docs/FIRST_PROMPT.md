# Naye Cowork session ka pehla prompt (copy-paste)

> Ise **Fatanpur Bazaar project ke andar naya task** khol kar paste karein, jab Project Instructions aur Description
> update ho chuke hon (`SETUP_PASTE_GUIDE.md`). Session ko apne computer se link karein aur folder
> `D:\Fatanpur Bazaar\Website` connect rakhein.

---

```
Project Instructions ab v3 hain (MASTER_INSTRUCTIONS). Expert lead engineer ki tarah kaam shuru karo:

1. PADHO (is kram me, poora): Project Instructions · project docs ALGORITHMS_V2.md aur DECISIONS_AND_CONFLICTS.md ·
   mere PC repo "D:\Fatanpur Bazaar\Website\fatanpur-bazaar" (branch v2-p2) ki CLAUDE.md, docs/DEV_LOG.md,
   docs/ENGINEERING.md, ASSUMPTIONS.md.

2. SYNC: apne sandbox me repo ko mere PC repo ke v2-p2 se milao (PC hi sach hai). Sandbox me MariaDB chalao aur
   baseline chalao: api lint + unit + integration, web tsc + lint + build, mobile tsc, shared-types build.
   Jo fail ho wo pehle batao — chhupao mat.

3. STATUS (10 line se kam): kaunsa phase kahan hai (staging / PC repo / push baaki), kya owner-action baaki hai
   (jaise P2.3 push + staging deploy, Gmail App Password, 5 purane test order).

4. FAISLE: DECISIONS_AND_CONFLICTS.md ke saare faisle pakke hain (10 Dec) — dobara mat poochho. Sirf koi NAYA takraav mile
   tab register me naya C-number likh kar mujhse poochho.

5. PLAN: pehle P2.0 Platform upgrade (Node 26, Next.js 16, React Native 0.88, Socket.IO 4.8.x — ALGORITHMS_V2 A58) ka
   design note `docs/design/P2.0.md` banao (kya badlega, kaunsi library badlegi, risk, rollback, tests, APK + emulator test)
   aur mujhe 5 line me batao. Meri "haan" ke baad P2.0 → P2.4 → P2.5 → P2.6 bina ruke banao.

Har slice ke ant me: saare test asli chalao · web 360 + 1280 px aur app harness se khud dekho · docs/DEV_LOG.md entry ·
ENGINEERING.md + ADMIN-GUIDE-HINDI.md update · PC repo me commit (git am) + `git push origin v2-pN` (sirf feature branch) ·
mujhe vps-build/vps-deploy ke exact command do aur kya badlega/rollback likho. Staging par deploy ke baad test numbers se har role ka flow khud test karo.
Production ya live data ko mere "haan" ke bina kabhi mat chhoona. Kahin takraav dikhe to register me likh kar poochho.
```

---

## Har agle din / naye session ke liye chhota prompt

```
docs/DEV_LOG.md ki sabse upar wali entry se aage badho. Pehle PC repo se sandbox sync + baseline test,
phir 3 line status, phir agla slice. Niyam wahi: Project Instructions.
```

## Kisi ek feature ke liye prompt ka dhancha

```
Feature: <naam> (phase PN). Kya chahiye: <2–5 line, owner ki bhasha me>.
Pehle docs/design/PN-<naam>.md banao (API, DB additive migration, web screens, app screens, Global Admin control,
permissions, tests, risk) aur 5 line me batao. Meri haan ke baad banao — Definition of Done (§15) poora karke hi "done".
```
