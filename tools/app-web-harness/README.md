# App-in-browser test harness (bina APK)

Android app ki **asli screens** (apps/mobile/src) ko react-native-web se browser me chalata hai, taaki har
badlav sandbox me test ho sake — **na APK, na emulator, kam samay, kam token** (owner faisla 8 Dec 2026).
Asli APK + emulator test sirf Play release / bade milestone se pehle.

Kya mock hai (mocks/): keychain (memory), react-native-config (staging URL), FCM messaging (push nahi),
geolocation (Fatanpur ke paas fixed point), Android-only APIs (PermissionsAndroid, ToastAndroid, BackHandler).
Baaki sab — screens, navigation, API calls, i18n — app ka apna code hai.

```bash
cd tools/app-web-harness
npm install                     # sirf pehli baar
npx vite build && npx vite preview --port 5174 --strictPort &
export PW_MODULE=$(npm root -g)/playwright        # machine ka Playwright (browsers pehle se)
node smoke.cjs <screenshot-folder>                # home screen 360 px
FB_TEST_OTP=<staging test code> FB_PHONE=6000000006 node flow-partner.cjs <folder>
```

- `FB_TEST_OTP` = staging ka test code (`/srv/fbstaging/app.env`, TEST_LOGIN_OTP). **Kabhi commit mat karna.**
- Browser CORS ko harness khud sambhalta hai (lib.cjs): API call bina Origin header ke jaati hai — jaise phone se.
- Ek number par 15 min me 3 OTP aur 60 s cooldown — tests ko isi hisaab se chalayein.
- Kya ye NAHI pakadta: native crash, push notification, asli GPS, camera/file picker, Android back button,
  font rendering. Unke liye release se pehle APK + emulator.
