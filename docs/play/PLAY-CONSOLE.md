# Play Console — kya bharna hai (24 Dec 2026)

Jawab code aur bani hui release bundle se nikaale gaye hain. Google ke page: target API (answer/11926878), foreground service + full-screen (13392821), Data safety (10787469), health (14738291), location (17033915). Console me sawaal ke shabd thode alag ho sakte hain.

## 0. Pehle ye kram

1. Staging, phir live backend update (nahi to privacy, khaata band aur naye feature live nahi honge).
2. `/privacy` par nayi neeti: Admin → Blog, pages & FAQ → Pages → privacy → **Body HTML** me `privacy-policy.html` ka poora text. Purani copy pehle kahin rakh lo.
3. Panel → Features me pehli release ke liye **OFF**: Doctor (Android app), Medicines (Android app), Rides (Android app).
   Settings me `share_phone_rider_customer` bhi **OFF** rahe: listing me likha hai ki dukaan/rider ko grahak ka number nahi dikhta.
4. Review login server ke `.env` me (`docs/PLAY-REVIEW-ACCESS.md`). Us doc ka number/code sirf namoona hai aur repo public hai: **apna alag number aur code rakho**. `PLAY_REVIEW_UNTIL` ki tareekh aage ki ho.
5. Bundle banao, Internal testing par daalo, apne 2–3 phone par chalao, tab Production.

## 1. Bundle

| Cheez | Haal |
|---|---|
| Package | `com.fatanpurbazaar.app`, version 2.2 (13). Play par pehle se 13 ya zyada ho to `versionCode` badhao |
| Target API 36 | ✅ (31 Aug 2026 se zaroori) |
| 16 KB page | ✅ arm64 ki 16/16 library |
| Permission | niche ki list; background location, photo library, contacts, SMS **nahi** (login code ke liye phone khud ek message ka sawaal poochta hai, uski permission nahi lagti) |

PC par: `cd apps\mobile\android` → `.\gradlew bundleRelease` → `app\build\outputs\bundle\release\app-release.aab`. Release keystore aur asli `google-services.json` owner ke PC par hain. Upload ke baad Play Console → App integrity ka **SHA-256** panel ke Settings → `android_cert_sha256` me daalo, tabhi website ke link seedhe app me khulenge.

## 2. App content

| Sawaal | Jawab |
|---|---|
| Ads | Nahi |
| App access | Restricted → review login ka text (`npm run play-review` chhaapta hai) |
| Content rating | Shopping app. Hinsa, sex, jua, nasha: nahi. Log aapas me baat karte hain (rider / customer care chat): **haan**. Jagah doosre ko dikhti hai (chalu order me rider–grahak): **haan**. Digital khareed: nahi |
| Target audience | 18+ sujhav hai (khareedari aur paisa) — faisla owner ka |
| News / Government / COVID | Nahi |
| Financial features | Loan, invest, bank: nahi. Order ka bhugtan alag baat hai |
| Health apps form | **Har app ko bharna hai.** Doctor aur dawai app me OFF hain to "no health features". ON karne se **pehle** form badlo: Healthcare services and management, aur dawai ke liye Medication |
| Data deletion URL | `https://api.fatanpurbazaar.com/v1/khata-band` |

## 3. Declaration

**Foreground service — Location.** Use case: background location updates, user-initiated (navigation / delivery tracking).
```
Delivery partners only. When a partner starts a delivery, the app shares his live location with that customer and the shop until the delivery ends. It starts only when he taps "डिलीवरी शुरू करें" (start delivery), shows a permanent notification and stops at delivery. If the service is deferred or stopped, the customer sees an old position and cannot tell when the order will arrive.
```
Video (30–60 s, YouTube unlisted): rider login → order → "डिलीवरी शुरू करें" → notification → grahak ke phone par chalta nishaan → "डिलीवरी पूरी करें" → notification band. Test order par banao.

**Full-screen intent.** App ka mukhya kaam call ya alarm: **Nahi**. Google apne aap permission nahi dega; app bina uske heads-up notification dikhata hai, ghanti tab bhi bajti hai. Play se daale app me partner ko "सूचना और घंटी" panne se yeh ijaazat haath se deni hogi (Android 14+).
```
Used only for delivery partners and shops who are on duty, to show a new order that must be accepted within minutes. The user can allow it in system settings; without it the app shows a normal heads-up notification.
```

**Precise location** (naya form; niyam 27 Jan 2027 se).
```
Precise location is needed to put the delivery pin on the right house: villages here have no house numbers, and an approximate area of 1–3 km covers several villages. Delivery partners need continuous precise location during an active delivery, which a one-time location button cannot give. Customers can refuse and place the pin by hand.
```

## 4. Data safety

Encrypted in transit: **Haan** · Delete ka rasta: **Haan** · Sab data "Collected"; "Shared": **Nahi** (rider/dukaan ko order poora karne ke liye, SMS, Cashfree, Google = service provider ya grahak ka khud ka kaam).

| Data type | Collected | Zaroori? | Kyun |
|---|---|---|---|
| Approximate + precise location | Haan | Optional | App functionality |
| Name, phone, address, user ID | Haan | Required | App functionality, account management |
| Email | Haan | Optional | Account management |
| Other info (aadhaar ke aakhri 4 ank, GST) | Haan | Optional (sirf aavedan) | App functionality, fraud prevention |
| Payment info (partner ka bank khaata; wallet ka paisa bank me maangne par grahak ka khaata/UPI ID; UTR) | Haan | Optional | App functionality |
| Purchase history | Haan | Required | App functionality |
| Health info | **Nahi**, jab tak doctor/dawai app me OFF | — | ON karne se pehle badlo |
| Other in-app messages (chat) | Haan | Optional | App functionality |
| Photos | Haan | Optional | App functionality |
| Files and docs (KYC PDF) | Haan | Optional | App functionality |
| Audio / video | **Nahi**: call record nahi hoti, bolna phone khud shabd me badalta hai | — | — |
| App interactions, in-app search history | Haan | Required | App functionality, fraud prevention, analytics |
| Diagnostics (Google ML Kit; naksha Google ka ho (C253) to Maps SDK bhi: naksha khiskana, IP, crash) | Haan | Required | Analytics |
| Device or other IDs (FCM token, device ID) | Haan | Required | App functionality, fraud prevention |

## 5. Permission — kaun si kyun

| Permission | Kyun |
|---|---|
| Fine / coarse location | pata ka pin, rider tracking (sirf app chalte / delivery ke dauraan) |
| Foreground service + location | rider ki delivery |
| Notifications, vibrate, wake lock, full-screen intent | order ki soochna, rider/dukaan ki ghanti |
| Camera | list / shikayat / kaagaz ki photo, doctor video |
| Microphone, audio settings | app ke andar call, bolkar list |
| Biometric / fingerprint | login ki chaabi phone ke taale me rakhne wali library se; app fingerprint nahi maangti |
| Install referrer | refer & earn |

## 6. Owner ke haath ka
- [ ] Privacy page badalna · [ ] 3 app switch OFF · [ ] review login · [ ] bundle · [ ] screenshot · [ ] rider video · [ ] SHA-256 · [ ] internal testing
