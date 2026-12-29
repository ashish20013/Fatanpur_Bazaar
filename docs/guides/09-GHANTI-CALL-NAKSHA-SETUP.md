# घंटी, कॉल और Google नक्शा: पूरा सेटअप, एक-एक लाइन

> हर हिस्से के अंत में लिखा है कि सही हुआ तो क्या दिखेगा। वह न दिखे तो आगे न बढ़ें।
> चाबी, पासवर्ड, OTP सिर्फ़ पैनल में डालें। चैट या WhatsApp में कभी नहीं।

## क. सर्वर (5 मिनट)

SSH से सर्वर में जाएँ (जैसे deploy के लिए जाते हैं), फिर एक-एक करके:

1. `bash /srv/fbstaging/src/infra/shared/georoute/georoute.sh switch`
   सही हुआ तो: `map switcher chalu ✓`
2. `/srv/georoute/bin/georoute.sh attach fbstaging`
   सही हुआ तो: `API → mapswitch: 200`
3. `/srv/georoute/bin/georoute.sh status`

## ख. Firebase: बंद ऐप को जगाने वाली चाबी (5 मिनट)

1. https://console.firebase.google.com खोलें, अपना project **fatanpur** खोलें।
2. ऊपर बाएँ ⚙ → **Project settings** → ऊपर **Service accounts**।
3. **Generate new private key** → **Generate key**। एक `.json` फ़ाइल डाउनलोड होगी।
4. वह फ़ाइल Notepad में खोलें, Ctrl+A, Ctrl+C।
5. https://staging.fatanpurbazaar.com/admin/settings → **Integrations** → **Firebase (app push) — service account JSON** में चिपकाएँ → सहेजें।
6. Settings → **System** में **Push notifications** चालू हो (पहले से चालू रहता है)।
7. डाउनलोड की हुई फ़ाइल PC से मिटा दें।

## ग. कॉल सर्वर की चाबी (2 मिनट)

1. सर्वर पर: `sudo cat /srv/callrelay/tenants/fbstaging.secret`
2. जो लाइन छपे उसे कॉपी करके Settings → **Integrations** → **Call relay (TURN) secret** में डालें → सहेजें।
3. **Test the call relay** दबाएँ। सही का संदेश आना चाहिए।
4. **Features**: *Customer care chat* और *In-app voice call* दोनों चालू हों।

## घ. वेबसाइट की सूचना (2 मिनट, ज़रूरी नहीं)

1. सर्वर पर: `cd /srv/fbstaging && docker compose exec api node dist/cli.js vapid`
2. दो चाबियाँ छपेंगी। Settings → Integrations में **Web Push — public key** और **private key** में डालें → सहेजें।
3. Chrome में वेबसाइट → सूचनाएं → **सूचना चालू करें** → Allow → **जाँच करें**।

## ङ. ऐप और फ़ोन

1. पुराना ऐप हटाएँ (uninstall), नया APK डालें। पहली बार खोलते ही लॉगिन करें।
2. राइडर, दुकान, मिस्त्री, डॉक्टर या स्टाफ़ से लॉगिन करेंगे तो फ़ोन पूछेगा “सूचनाएँ भेजने दें?” → **Allow**। (ग्राहक से यह पहले ऑर्डर पर पूछा जाता है।)
3. **प्रोफ़ाइल / मेनू → सूचना और घंटी की जाँच** खोलें। हर लाल या पीली लाइन के आगे **ठीक करें** दबाएँ, स्विच चालू करें, वापस आएँ।
4. Android 14 या नया: **लॉक स्क्रीन पर पूरा दिखना** ज़रूर चालू करें।
5. Xiaomi, Redmi, Poco, Vivo, Oppo, Realme: **ऐप की सेटिंग खोलें** → Autostart चालू, “Show on Lock screen” चालू, Battery → No restrictions।
6. फ़ोन साइलेंट पर न हो। साइलेंट फ़ोन पर घंटी नहीं, सिर्फ़ कंपन होगा।

**जाँच, इसी क्रम में**

| दबाएँ | फिर | क्या होना चाहिए | न हो तो |
|---|---|---|---|
| 1. सिर्फ़ यह फ़ोन → ऑर्डर की घंटी | तुरंत लॉक करें | 6 सेकंड में घंटी, लॉक स्क्रीन पर कार्ड | फ़ोन की सेटिंग: ऊपर की लाइनें |
| 1. सिर्फ़ यह फ़ोन → कॉल की घंटी | तुरंत लॉक करें | कॉल जैसी घंटी, उठाएँ/काटें | “कॉल” की आवाज़, फ़ुल स्क्रीन |
| 2. इंटरनेट से → ऑर्डर की घंटी | ऐप को recent से हटा दें | 8 सेकंड में घंटी | जो संदेश दिखे वही वजह है |
| 2. इंटरनेट से → कॉल की घंटी | ऐप को recent से हटा दें | वही | वही |

## च. असली ऑर्डर और असली कॉल (दो फ़ोन)

`bash /srv/fbstaging/src/infra/vps/fb-staging-testlogin.sh` से 14 टेस्ट नंबर मिलते हैं।

1. फ़ोन 1: राइडर, ड्यूटी चालू, फ़ोन लॉक। फ़ोन 2: ग्राहक, एक ऑर्डर करें। फ़ोन 1 बजे, **मैं ले रहा हूँ** दबाएँ (फ़ोन लॉक खोलने को कह सकता है)।
2. फ़ोन 2 से ऑर्डर खोलकर राइडर को कॉल करें। फ़ोन 1 लॉक रखें। घंटी बजे, **Answer** दबाएँ, बात करें।
3. फ़ोन 1 का Wi-Fi बंद करके मोबाइल डेटा पर वही दोबारा। यही जाँच बताती है कि कॉल सर्वर काम कर रहा है।
4. फ़ोन 1 बजते समय फ़ोन 2 से काट दें। फ़ोन 1 तुरंत चुप होना चाहिए।

## छ. Google नक्शा (20 मिनट)

1. https://console.cloud.google.com → ऊपर project का नाम → **New project** → नाम `fatanpur-maps` → Create → उसे चुनें।
2. ☰ → **Billing** → billing खाता जोड़ें (देश India, कार्ड लगेगा)।
3. ☰ → **APIs & Services → Library**। एक-एक करके खोजें और **Enable** करें: **Maps JavaScript API**, **Maps SDK for Android**, **Routes API**। और कोई नहीं।
4. ☰ → **APIs & Services → Credentials → + Create credentials → API key**, तीन बार। हर key पर क्लिक करके:

| Key का नाम | Application restrictions | API restrictions |
|---|---|---|
| `web` | **Websites** → `https://fatanpurbazaar.com/*` और `https://staging.fatanpurbazaar.com/*` | सिर्फ़ Maps JavaScript API |
| `android` | **Android apps** → package `com.fatanpurbazaar.app`, SHA-1 (नीचे) | सिर्फ़ Maps SDK for Android |
| `server` | **IP addresses** → सर्वर का IP (`curl -4 -s ifconfig.me` से) | सिर्फ़ Routes API |

   SHA-1, जितने भी हों सब जोड़ें: जिस चाबी से APK बना उसका (PC पर `keytool -list -v -keystore fatanpur-release.keystore`), और Play वाला (Play Console → Test and release → App integrity → App signing key certificate)।
5. ☰ → **Google Maps Platform → Quotas**। API चुनें **Maps JavaScript API** → *Map loads per day* → Edit → 2,000। फिर **Routes API** → *Compute Routes requests per day* → 2,000।
6. ☰ → **Billing → Budgets & alerts → Create budget** → ₹1। यह रोकता नहीं, सिर्फ़ ईमेल भेजता है।
7. staging पैनल → **System → Maps** → तीनों key अपने-अपने खाने में → सहेजें → **Test the server key** दबाएँ।
8. सही हुआ तो ऊपर **Google** लिखा दिखेगा और नीचे असली Google नक्शा। महीने के बीच में शुरू करने पर बीते दिन इस्तेमाल हुए माने जाते हैं, इसलिए पहले महीने Google जल्दी रुक सकता है। यह ख़राबी नहीं है।
9. ऐप में Google नक्शा नए APK से आता है: key भरने के बाद APK दोबारा बनाना होता है।
