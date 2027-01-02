# Kaunsi file kahan paste karni hai — step by step

> Ek baar karna hai. ~10 minute. Iske baad har naya Cowork session apne aap naye niyam se chalega.

## Ek nazar me

| File | Kahan jaati hai | Kaun karega |
|---|---|---|
| `MASTER_INSTRUCTIONS.md` | claude.ai → Project **Fatanpur Bazaar** → **Instructions** box (poora text, purana hata kar) | **Aap** |
| `PROJECT_DESCRIPTION.md` | Usi project ka **Description** box (purana bada v1 BUILD prompt hata kar) | **Aap** |
| `ALGORITHMS_V2.md`, `DECISIONS_AND_CONFLICTS.md` | Project knowledge (docs) | ✅ Claude ne daal diya (`claude/` folder) |
| `MASTER_INSTRUCTIONS.md` copy | Project knowledge `claude/MASTER_INSTRUCTIONS.md` | ✅ Claude ne daal diya (reference) |
| Saari files + `CLAUDE.md` + `DEV_LOG.md` | PC repo `D:\Fatanpur Bazaar\Website\fatanpur-bazaar` (branch `v2-p2`) | ✅ Claude ne commit kiya → **aap push** |
| `FIRST_PROMPT.md` ka text | **Naye Cowork task** ka pehla message | **Aap** |

---

## Step 1 — Instructions box

1. claude.ai (ya desktop app) → **Projects** → **Fatanpur Bazaar** kholein.
2. Project settings me **Instructions** (custom instructions) → **Edit**.
3. Andar ka **poora purana text select karke delete** karein.
4. `docs/MASTER_INSTRUCTIONS.md` ka **poora text** copy karke paste karein → **Save**.
   - Shuru me `# Fatanpur Bazaar — MASTER INSTRUCTIONS (v3, 8 Dec 2026)` aur ant me `## 19. KHULE SAWAAL` dikhe = poora gaya.

## Step 2 — Description box

1. Usi project me **Description** → Edit.
2. Purana lamba v1 BUILD prompt (A1–A27 wala) **hata dein** — ghabrayein nahi, wo repo me `docs/BUILD_PROMPT.md` me surakshit hai
   aur uske saare algorithms `ALGORITHMS_V2.md` me (v2 badlav ke saath) hain.
3. `docs/PROJECT_DESCRIPTION.md` ka chhota text paste → Save.

**Kyun:** Description aur Instructions dono har message ke saath Claude ko jaate hain. Purana v1 prompt naye niyamon se 40+
jagah takraata tha (Docker mana, MRP dikhao, phone number dikhao, admin sab kuch…). Ek hi sach rahega to galti nahi hogi,
aur har message sasta + tez hoga.

## Step 3 — Repo push (PC par, PowerShell)

```powershell
cd "D:\Fatanpur Bazaar\Website\fatanpur-bazaar"
git log --oneline -3          # sabse upar "docs: master instructions v3 …" aur "P2.3 records …" dikhne chahiye
git push origin v2-p2
```

## Step 4 — Naya Cowork task

1. Claude desktop app → Project **Fatanpur Bazaar** → **naya task**.
2. Apna computer link rakhein, folder **`D:\Fatanpur Bazaar\Website`** connect karein.
3. `docs/FIRST_PROMPT.md` ka pehla code-block wala text paste karke bhejein.
4. Claude pehle sab padhega, sandbox sync + test karega, status dega, phir 🟡 faisle ek baar me poochhega, phir P2.4 ka plan.

## Kya NAHI karna

- Purana `PROJECT_INSTRUCTIONS_V2` text kahin wapas paste mat karein — wo ab MASTER_INSTRUCTIONS me mila hua hai.
- Instructions box me password, OTP, API key **kabhi** mat likhein — wo sirf server `.env` ya Global Admin panel me.
- Ek hi session me do alag kaam mat maangiye jo dono production chhoote hon — ek approval = ek kaam.

## Baad me niyam badalna ho to

Chat me bata dein ("ab se X"). Claude `DECISIONS_AND_CONFLICTS.md` me naya faisla likhega, `MASTER_INSTRUCTIONS.md` update
karega aur aapko naya text dega — wahi Instructions box me dobara paste karna hoga (Claude khud wo box nahi badal sakta).
