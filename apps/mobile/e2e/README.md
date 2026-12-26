# App ki jaanch bina haath ke (Android emulator + Maestro)

Owner faisla (11 Dec 2026, C67): APK bana kar haath se test nahi. Isliye do parat:

1. **Har badlav par (1–2 min, sandbox):** `tools/app-web-harness` — app ki asli screens browser me (react-native-web).
   JS, screen, API, flow ki galti yahin pakdi jaati hai.
2. **Native/release jaanch (≈20–30 min, GitHub Actions, free):** `.github/workflows/mobile-e2e.yml` — asli release APK,
   Android 13 emulator, `flows/*.yaml` (Maestro), notification channels, crash log. `v2-*` branch par app badle to apne-aap.
   Purane APK ke upar install (login bana rahe) jaanch: commit message me `[upgrade-test]`.

Nateeja: Actions → run → **Summary** (✅/❌ table) + artifact `mobile-e2e` (screenshots, log; OTP/number hata kar).

Test number: staging ke `infra/vps/fb-staging-testlogin.sh` wale (6000000004 → "ग्राहक के रूप में", 6000000003 rider).
Sirf ek baar owner: GitHub → Settings → Secrets and variables → Actions → `FB_TEST_OTP` = staging ka test OTP
(VPS: `grep '^TEST_LOGIN_OTP=' /srv/fbstaging/app.env | cut -d= -f2`). Repo public hai — OTP kabhi file/chat me nahi.
`GOOGLE_SERVICES_JSON` optional.

Kya emulator nahi pakad sakta (field test, P2.5/P12): asli GPS ki accuracy gaon me, asli network/3G, Play Services ke bina phone,
lock-screen full-screen alert ki Android 14+ permission (asli phone ki setting).
