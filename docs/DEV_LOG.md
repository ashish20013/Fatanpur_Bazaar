# DEV_LOG — Fatanpur Bazaar development diary

> **Kya hai:** Claude (Cowork) is project par kya kar raha hai, kyun, kaise — har session ki entry, **sabse naya upar**.
> Owner (aur koi naya developer) yahin se jaan sake ki kab kya bana, kahan hai, kya test hua, kya baaki hai.
> **Niyam:** har session/phase ke ant me nayi entry (format `MASTER_INSTRUCTIONS.md` §16). Purani entry kabhi edit nahi —
> galti ho to nayi entry me sudhaar likho. Password/OTP/secret yahan kabhi nahi.
> 8 Dec 2026 se pehle ki entries project docs + `ASSUMPTIONS.md` + chat history se bhari gayi hain (backfill).

```
## YYYY-MM-DD HH:MM IST — <phase/slice> — <ek line ka nateeja>
Kya maanga gaya: …            Kya kiya: … (kyun — faisla/takraav ka C-number)
Files: path (+/−)             DB: migration NNN (additive?, backup?)
Test: unit x/x · int x/x · web · app harness · staging — asli number
Kahan hai: sandbox commit <sha> · PC repo <sha> · pushed? · staging tag? · live?
Owner ko karna hai: …         Baaki / agla kadam: …
```

---

## 2027-01-02 20:56 IST — Dukaan khud saaman daale, photo aur video har listing par, login ke baad wahi jagah, email se purana khaata (C311–C317); app 2.5 (16)
Kya maanga gaya: owner 2 Jan 19:11 (video ke saath): login ke baad usi screen par; dukaan hamari shreni me hi saaman daale, photo aur YouTube link ke saath, manzoor dukaan "hamari dukaanen" me apne aap; medical bhi; Buy dabane par sab card ke andar khulta hai; profile me likhi email se login par naya khaata ban gaya; dukaan block karna, kisi ka bhi saaman badalna/hatana; ant me poori jaanch.
Kya mila (jad): (1) neeche ke card der se bante hain aur browser unke andar khula dabba wahin kaid kar deta hai. (2) Purane profile ki email jaanchi hui nahi thi, login sirf jaanchi hui email dekhta hai. (3) Dukaan ka naya saaman sirf "anurodh" banta tha jo kahin nahi dikhta, aur patti me wahi dukaan aati thi jiska saaman chalu ho. (4) App login ke baad poora stack hata kar home khol deti thi; website ke menu wale login link me wapsi ka pata hi nahi tha.
Kya kiya: C311 se C317 (faisle register me). Naya: dukaan ka form (shreni, naam, daam, stock, photo, video), manzoori ek saath, YouTube link har listing par aur uski jaanch ka tab, `/catalog/partners`, Global Admin ke liye dawai/jaanch/kaam par "Edit or delete", dukaan ke hisaab se saaman ki list, Block / Start again.
Files: api catalog, seller, feedback, directory (naya), auth, medical, care, work, partners; shared listing-words (naya), api, settings-registry; web ItemForm, ListedEdit, MailConfirmStep (naye), Sheet, LoginForm, PhotoPick, CardPhoto, SellersAdmin, ProductOffers, ShopStrip, dukan page; app wahi sab + navigation/afterLogin; harness 2 naye flow, 7 purane flow naye raaste ke hisaab se.
DB: migration 094 — products.listed_by_seller_id, listed_at; product_images.offer_id; service_photos ke do naye vishay; service_videos table; do setting (sab additive). Backup deploy script leti hai.
Test: unit 234/234 · shared 135/135 · integration 461 me 459 pehli baar me, baaki do test naye niyam ke hisaab se theek karke pass (alag se chalaye) · web E2E 32/32 · website par poora safar: dukaan 17/17, medical 11/11, email 5/5, login wapsi 8/8, Buy 360 aur 1280 · app flow 40 se zyada, sab pass · home JS 159.8 KB (had 160).
Nahi jaancha: asli phone; asli Zoho se email (sandbox me apna mail server); YouTube ka asli video chalna.
Owner ko karna hai: staging, live, phir app 2.5 (16). Jo saaman pehle "anurodh" me bheja tha use naye form se dobara daalna hai. Email wala faltu khaata: email se login karke apne number ka code dalte hi purana khaata khulega.

## 2027-01-02 18:18 IST — App: har screen neeche kheench kar taaza hoti hai (C310); app 2.4 (15)
Kya maanga gaya: owner 2 Jan: app refresh kaise hota hai; phir "ha", baaki screens par bhi jod do.
Kya kiya: C310. Ek hook `usePull` aur `AdminScreen` me `onRefresh`. Panel ke saare page, rider ki kamai/itihas/order/naksha, dukaan ki jaanch aur dawai desk, kaam wale ki booking, customer ke saaman, category, khoj, dukaan, cart, order, wallet, profile, plan, refer, booking wagairah. Kheenchne par panel ki setting aur badle hue shabd bhi dobara aate hain (pehle shabd sirf app band karke kholne par). Net na ho to khula page waisa hi rehta hai.
Jahan kheenchna jaan-boojh kar nahi: form (checkout, pata, booking, aavedan, login) aur chat (chat khud taaza rehti hai). Alerts page par bina save kiya badlav ho, ya Sellers page par koi saaman khula ho, to kheenchna so jaata hai.
Files: app hooks/usePull.tsx (naya), AdminKit, 90 ke kareeb screen, store/lang, store/settings, build.gradle; harness flow-pull.cjs (naya), react-native.ts, entry.tsx, flow-sellers.cjs (purana shabd "PENDING" dhoondhta tha). DB, API, website: kuch nahi.
Test: tsc 0; flow-pull: panel 54/54, rider 3/3, customer 17/17 (naya daam kheenchne par aaya, net band par page bacha). Purane flow: deal, med, care, plans, bulk, settings, texts, shelf, records, categories-admin, rider-maps, sellers, packs-customer pass.
Nahi jaancha: asli phone par ungli se kheenchna (harness me kheenchna nakli hai); dukaan, kaam wale aur doctor ke apne login se alag se.
Owner ko karna hai: app 2.4 (15) banate waqt `git pull`.

## 2027-01-02 17:14 IST — Chat ke box me keyboard ab tikta hai (C309); Play review login ki script; owner ke text; app 2.3 (14)
Kya maanga gaya: owner 2 Jan: Play review wala login theek karo; kuch phone par chat me likhne jao to keyboard aate hi chala jaata hai (video diya); PC par haath se badle text bhi lo; phir website aur app ke command.
Kya kiya: C309. Keyboard khulne par page chhota hota hai (viewport ki setting), aur ek niyam 430 px se chhote page par customer care ka poora dabba chhupa deta tha. Likhne ki jagah gayab, isliye keyboard band. Ab sirf band button chhupta hai, khula dabba nahi; jagah kam ho to samay aur note ki line hat kar jagah baatcheet ko milti hai. App me yeh niyam hai hi nahi.
`infra/vps/play-review.sh`: dekho / chalao / chalao naya-code. Tareekh nikal gayi ho to aage badhata hai, khata tayyar karta hai, asli login karke dekhta hai; API na uthe to purani setting wapas.
Owner ke text: footer "All Rights Reserved · Developed by", app me "Developed by", login wali line (website); unka pehla commit a9d1db6 (category ke naam ki matra, photo wali line, app ki login line) bhi yahin hai.
Files: web globals.css, e2e/smoke.spec.ts, Footer.tsx, ns/foot.ts, ns/support.ts; app site.ts, siteEn.ts, build.gradle; api i18n-keys.ts; infra/vps/play-review.sh. DB: nahi.
Test: sudhaar se pehle 360x640 aur 320x568 par galti dohrai gayi (dabba gayab), baad me charon size par likhna chala, login ke saath bhi; web E2E 28/28; unit 234/234; shared 135/135; script ke chaar raaste nakli folder me.
Nahi jaancha: asli phone; live par review login (server par script batayegi).
Owner ko karna hai: PC par `git stash` aur `git pull`, staging, live, play-review.sh, phir app build.

## 2027-01-01 18:52 IST — Har pack ka apna naam, matra, daam, stock (C307); "email se login" button ke do switch (C308)
Kya maanga gaya: owner 1 Jan 18:19: do pack jod saku aur har ek ka naam, kism, daam, matra alag badle, poore project me, jaise Blinkit; Global Admin me email login button dikhana/hatana aur adrishya rakhna, dono alag switch.
Kya kiya: C307. Ek hi matra ke do pack naam alag hone par judte hain; mool pack bhi Packs khaane se hi badalta hai (naam, matra, daam, stock; daam aur stock ki apni ijaazat). Naam cart, order, bill, dukaan, rider, badi list aur dukaan ke saaman ki manzoori list me dikhta hai. C308. Do setting, website aur app dono. Panel me saaman badalte hi website par turant (pehle 1 minute aur ek purana page).
Files: api catalog (variants-admin, pack-names naya, product-mapper, offers, catalog, sellers-admin, admin-catalog, controller), cart, orders-query, seller, delivery, bulk, shopping; shared offers.ts, features.ts, settings-registry.ts; web ProductRulesPanel, ProductOffers, SellersAdmin, PackPicker, BuySheet, pack-words, LoginForm, lib/api, api/bff; app AdminSellers, Product, PackSheet, usePackLines, Phone, store/settings.
DB: migration 093 — products.pack_label_hi/en, do setting (additive). Backup deploy script leti hai.
Test: unit 234/234 · integration 451 me 449 pass; 2 dawai wale test tareekh ki wajah se gire (1 Jan ko mahine ka ant theek 30 din door), test theek kiya, us file ke 10/10 pass · shared 135/135 · web E2E 26/26 · website par pack aur login button ka safar 15/15 · app flow packs 11, packs-customer 11, login-button 8, sab pass.
Nahi jaancha: asli phone.
Owner ko karna hai: staging build/deploy, phir live, phir app.

## 2027-01-01 02:28 IST — Email/number jodna sirf Profile me (C306), panel ka switch turant, final suraksha jaanch
Kya maanga gaya: owner 1 Jan 01:36: login ke waqt number/email jodne ka page kabhi nahi, sirf Profile me marzi se; "email se login" button nahi dikha; 31 Dec subah 4 baje ke baad ka kaam dobara jaancho; ant me suraksha, login aur ijaazat ka audit; phir staging, live, app.
Kya kiya: C306. Login ke baad wala page website aur app dono se hataya; Profile me sabke liye "लॉगिन किससे". Button na dikhne ki wajah: website settings ki copy 5 minute aur ek purana page rakhti thi; ab panel me save hote hi copy hatti hai.
Dobara padhne par mila aur theek hua (SECURITY_AUDIT §17): email hatne/badalne par us khaate ke login band; ek mailbox aur ek IP ki din ki had; activity record me email dhaki; email jaanch ka button nahi atakta; aadhe emoji wali request ka record aur notification ab nahi chhootta (`common/utils/json.ts`).
Files: api auth (auth.service, contact, mail-code, token, controller), mail, activity, audit, jobs/queue, notifications, common/utils/json.ts, main.ts; shared api.ts, contact-words.ts; web LoginForm, ContactAdd, ProfileForm, FeaturesAdmin, lib/data, lib/api, api/bff; app ContactAdd, Otp, RootNavigator, CustomerTabs, BagBar, store/auth (AskContact hataya).
DB: 092 me `contact_asked_at` ab nahi banta. Staging par woh column pehle se hai: khaali, kahin istemal nahi, nuksan nahi. Live par 092 abhi chali nahi.
Test: unit 234/234 · integration 449/449 · shared 135/135 · web E2E 26/26 · website par email ka safar 12/12 · app flow mail 8, otp 12, people 12, talk 22, ring 24, sab pass · ajnabi jaanch 52,072 sawaal, server galti 0 · site-check saaf · `npm audit` 0.
Nahi jaancha: asli phone, Gmail me pahunchna, bahar ka pentest. DKIM abhi DNS me nahi hai.
Chhua nahi (owner ka faisla): online bhugtaan ki ek koshish fail ho to order khatam.
Owner ko karna hai: staging build/deploy aur jaanch, phir live, phir app 2.2 (13). Live ke baad privacy policy panel se badli jaayegi (owner ki haan mil chuki).

## 2026-12-31 23:56 IST — Email se bhi login, ek hi khaata (C305); OTP ka apne aap bharna Android par saabit
Kya maanga gaya: owner 31 Dec 23:20: OTP auto fill poora karo; login page par chhota "email se login"; number aur email ek hi khaate me; jo kami ho woh ek baar poochho; admin khaate me email jod sake; mail `contact@` se (Zoho).
Kya kiya: C305. Website aur app dono. Panel: Settings → email jaanch ka button; Features → Email se login; People → email jodna. Emulator ki jaanch me "cut" wali galti jaanch ki apni thi (keyboard ka sujhav bhi wahi ank dikhata hai), theek ki. SMS aur copy, dono raaste emulator ki photo me bhare hue dikhe.
Wapas liya: Razorpay jodne ka sandbox kaam (owner: message galti se paste hua tha). Kabhi push nahi hua tha; code, table, chaabi sab hata diye.
Mila, chhua nahi: online bhugtaan ki ek koshish fail ya band ho jaaye to order wahin khatam ho jaata hai, "phir se bhugtaan" nahi chalta. Owner se poochna hai.
Files: api modules/mail, auth (mail-code, contact), people, payments, orders; shared email.ts, contact-words.ts; web LoginForm, ContactAdd, ProfileForm, PeopleAdmin, MailTest; app ContactAdd, AskContact, Phone, Otp, AdminPeople, AdminSettings. Naya package: nodemailer (MIT-0), `npm audit` 0.
DB: 092 — users.login_email, login_email_at, contact_asked_at, table mail_otps (additive). Backup deploy script leti hai.
Test: unit 232/232 · integration 447/447 · shared 135/135 · web E2E 26/26 · website par email ka poora safar 13/13 · app flow 8/8 · asli SMTP (TLS, login) sandbox ke mail server par.
Nahi jaancha: Zoho ka asli login, Gmail me pahunchna, asli phone.
Owner ko karna hai: panel me server `smtppro.zoho.in`, DKIM, staging, email jaanch, phir live.

## 2026-12-31 20:59 IST — OTP apne aap bharta hai (website aur app)
Kya maanga gaya: owner 31 Dec 20:48: OTP website aur app me auto fill ho.
Kya kiya: C304. App me ek chhota native hissa (Google ki free library), WhatsApp ke liye copy kiya code. Website par paste button. versionCode 13 (2.2).
DB: kuch nahi. OTP provider, template, had: jaisa tha waisa.
Test: shared 130/130 · app aur website flow `flow-otp` 12/12 · Kotlin compile. Emulator par asli SMS ki jaanch commit par aati hai.
Nahi jaancha: asli phone par MiniMoth ka SMS aur WhatsApp.
Owner ko karna hai: staging, live, phir PC par bundle.

## 2026-12-31 20:10 IST — 4 ghanti phir admin, aage ki sawari, chat/call ka panel, bada icon, poori jaanch
Kya maanga gaya: owner 31 Dec 06:42 ki 5 baatein: delivery boy + rider pehle, phir bahar wala rider; har kaam me 4 ghanti (panel se), phir admin; seedhi chat aur call, control Global Admin ke paas; icon ki likhawat badi; version; chaabi `D:\fb` me; poori jaanch aur suraksha jaanch.
Kya kiya: C299–C303. Website aur app dono. Panel: Team → Kaun kisse baat kare; Settings → Order aur Rides. App 2.2 (12). `ws` ki 2 kamzori band.
Files: rings.service, talk.service/controller, rides, med-trips, delivery, alerts, chat; shared talk.ts, when.ts; web TalkButtons, TalkAdmin, RideBook; app AdminTalk, RideBook, Rides; tools/play-art; apps/api/test/tools/strangers.ts.
DB: 091 — request_rings, job_declines, talk_rules, rides.starts_at (additive). Backup deploy script leti hai.
Test: TEST_REPORT 31 Dec, SECURITY_AUDIT §15.
Chaabi: `D:\fb` aur purane folder ki file ek jaisi, dono bundle ka SHA-256 ek. Purana folder nahi chhua.
Nahi jaancha: asli phone. Live/staging: abhi nahi.
Owner ko karna hai: staging, phir live, phir PC par bundle, phir Play.

## 2026-12-31 05:36 IST — Emulator ki photo se do chhoti baatein: chat dabbe ka upari kinara, partner ke EN me Hindi line
Kya maanga gaya: usi kaam ki jaanch (fbc870e, emulator run: sab 11 jaanch pass, 3-button bar ke saath).
Kya kiya: keyboard khulne par customer care ka dabba ghadi ki patti ko thoda chhoota tha (`maxHeight` ki jagah `flexShrink`). Partner ne EN chuna ho to "soochna aur ghanti ki jaanch" bhi English me.
DB: kuch nahi. Test: app flow work 17, help 15, ring 23, rider-lang 6, notify 6 pass.
Owner ko karna hai: server (staging, live), phir PC par bundle, phir Play.

## 2026-12-31 05:20 IST — Owner ke 5 phone photo: kati likhawat, OTP page chhota, keyboard ke peeche ka button, soochna ek press me
Kya maanga gaya: owner 31 Dec 04:43 — photo me jo galat hai theek karo; order ki soochna har customer par chalu, zaroori anumati ek press me, baaki menu me on/off.
Kya kiya: Khoj, chat aur "Buy" bottom button wali teen photo purane app ki thi (C294–C296 me theek). Naya: button/row ki tay unchai hatayi (bade font par likhawat nahi kategi), aakhri akela card poori chaudai nahi leta, OTP page se naam hata aur referral ek link ke peeche (C297), number aur OTP page par keyboard khulne par button upar (emulator me button keyboard ke peeche tha), soochna ka naya tareeka (C298). npm audit ki 2 kamzori band.
DB: koi migration nahi. Naye account ka naam pehle pate se bharta hai, sirf jab naam khaali ho.
Test: unit 232/232 · integration 425/425 · website E2E 26/26 · app flow work 17, header 20, help 15, ring 23, call 12, people 12, join 18, seller-apply 9, notify 6, refer 6, invite 7, settings 7 pass · home JS 159.9 KB.
Nahi jaancha: asli phone. Phone ka apna "Allow" sawaal browser me nahi dikhta, sirf uski pukaar jaanchi gayi.
Owner ko karna hai: server (staging, live), phir PC par bundle, phir Play.

## 2026-12-31 03:15 IST — Ek number par kai kaam, raat ki shanti, naya icon, chhota chat dabba, header me khoj, bottom button
Kya maanga gaya: owner 31 Dec 02:09 ki 7 baatein, phir naya bundle.
Kya kiya: C292–C296. Website aur app dono me Roles menu (Global Admin), "kaam badlein", login par kaam ka chunav. Raat ka samay panel se. App ka naam Fatanpur Bazaar, icon par poora naam (tools/play-art/make.cjs). App ki khoj header me hi khulti hai. versionCode 11 (2.1).
DB: 090 — nayi table user_roles + settings ki 3 pankti (additive). Backup deploy script leti hai.
Test: shared 122/122 · unit 232/232 · integration 423 me 421, bache 2 purane niyam ke test the, badal kar dono pass · website E2E 26/26 · app flow work 16, header 20, help 15, ring 23, call 12, roles, people, join, seller-apply pass · home JS 159.9 KB.
Nahi jaancha: asli phone. Emulator (3-button) ka nateeja commit par aata hai. Live/staging: abhi nahi.
Owner ko karna hai: pehle server (staging, live), phir PC par bundle, phir Play.

## 2026-12-31 01:10 IST — Play bundle owner ke PC par bana aur jaancha; atke order ki safai har 5 minute par fail hoti thi
Kya maanga gaya: owner 31 Dec 01:00: build ho gaya, jaancho; aage sirf `D:\fb`.
Kya kiya: C291. Bundle ki jaanch: wahi release keystore, version 10 (2.0), target 36, 16 KB theek, live API, Google key lagi. Phone par download lagbhag 18 MB (arm64).
Live log se: escalations:sweep `delivery_assignments.assigned_at` padhta tha, jo column hai hi nahi. Jab bhi koi order rider ke intezaar me escalate ho, safai ruk jaati thi. Ab accepted_at / offered_at.
Live par pehla poora Cashfree bhugtan: PAID aur Confirmed (owner ne kiya, panel me dekha).
DB: koi migration nahi.
Test: naya test bina fix ke wahi live wali galti, fix ke saath pass. integration 414. Baaki: ye fix live par agle deploy me.

## 2026-12-30 23:42 IST — "फिर से भुगतान करें" har baar fail hota tha
Kya maanga gaya: owner 30 Dec: online bhugtan theek karo.
Kya kiya: C290. Live log me asli wajah: Cashfree ek order number dobara nahi leta. Ab wahi purana page khulta hai. Page na khule to website aur app pehle poochhte hain ki paisa mil to nahi gaya.
DB: koi migration nahi.
Test: naya test bina fix ke live wali hi galti se fail, fix ke saath pass. unit 232 · integration 413 · home JS 159.9 KB. Play bundle sandbox me bana: target 36, 16 KB 16/16, live API. Nahi jaancha: asli Cashfree par dobara bhugtan (live deploy ke baad).

## 2026-12-30 23:18 IST — Live Cashfree theek; raasta/call/Google/sawari ek script; Play build ki taiyari
Kya maanga gaya: owner 30 Dec 22:55 aur 23:14: Cashfree nahi chal raha, baaki seva jodni hain, app Play par bhejna hai (build owner khud karega).
Kya kiya: live panel me Cashfree API version 2026-09-01 se 2025-01-01 (owner ke kehne par, unke browser se), phir panel ki jaanch: Cashfree ne key maan li. C289.
georoute.sh attach aur vps-ram.sh ek hi override file par takrate the: ab dono saath chalte hain. Naya live-jodo.sh (sab jodna, wapas) aur live-jaanch.sh (sirf padhna). versionCode 10.
DB: koi migration nahi.
Test: shared 119/119. live-jodo ka rehearsal Docker me: pehli baar, dobara, wapas, anjaan file. Nahi jaancha: live par script, asli bhugtan, Play upload.

## 2026-12-30 18:01 IST — Panel par OTP ka haal sahi; live jaanch aur sawari ki script
Kya maanga gaya: owner 30 Dec 17:56: sawari chalu, panel ki jaanch, kaun si chaabi kahan.
Kya kiya: C288. Integrations card OTP ka haal `OTP_DRIVER` se padhta tha jo kahin set nahi hota, isliye hamesha OFF dikhta. Ab login wala hi `SMS_DRIVER`. OTP ki setting nahi badli.
Files: admin.controller.ts, control-plane.spec.ts. DB: koi migration nahi.
Test: control-plane 7/7. Script live wali image me chali (sandbox DB). Nahi jaancha: live panel.
Owner ko karna hai: script chalana, chaabiyan bharna.

## 2026-12-30 15:58 IST — Live deploy aur feature kholne ki script, dono ka rehearsal
Kya maanga gaya: owner 30 Dec 15:42: vakil, sawari chalu; medical wale sirf website par; referral ₹10.
Kya kiya: C286, C287. Deploy script me category ke naam code me likhe the, live par alag hain: ab live se padhti hai. Feature script panel wali hi jaanch aur audit se likhti hai.
Test (sandbox, Docker): deploy, wapas, feature khulna, legal check ke bina sawari ka mana hona. App me chaaron medical band, website par khule.
DB: koi migration nahi. Nahi jaancha: live. Owner ko karna hai: legal check bharna, dono script chalana.

## 2026-12-30 14:39 IST — Desktop card wapas; "ऑर्डर कैसे करें" ke neeche teen video; live deploy ki taiyari
Kya maanga gaya: owner 30 Dec 14:25: card pehle jaisa, teen YouTube video panel se, aur sab theek ho to live.
Kya kiya: C284, C285. Settings me 10 nayi pankti, website aur app ka player, server par video ki tasveer ki chhoti copy.
DB: 089 — sirf settings ki 10 pankti (INSERT IGNORE).
Test: shared 119 · unit 232 · integration 412 · E2E 26 · app flow how-videos, settings pass. Home JS 159.9 KB, HTML 30.8 KB.
Nahi jaancha: asli YouTube ka chalna (sandbox se YouTube band hai), app me asli phone par player.
Owner ko karna hai: staging deploy, ek asli link daal kar website aur naye APK me chalana.

## 2026-12-30 04:53 IST — Suraksha script, RAM, bhoole order ki ghanti; purane se naye version ka rehearsal
Kya maanga gaya: owner 30 Dec 02:48: ek jagah se saare project ke liye ModSecurity, RAM kam, website aur app ka poora audit; live deploy tabhi jab main kahun.
Kya kiya: C279–C283. `infra/vps/` me vps-waf, vps-ram, vps-ssh (nayi) aur vps-monitor (website me anjaan program ki jaanch). Package ke chhed ki jaanch ab roz. Bina rider wale order ki ghanti ki seema (panel se do setting).
Live: owner ne `hotfix-live` (f16e4e8: sirf Next.js 15.5.31, React 19.1.10) khud lagaya, 200 mila. Naye version par baaki kaam `v2-p2` me.
Rehearsal (sandbox, asli Docker aur `vps-deploy`): live ka code + har haal ka order → naya version. 70 migration, 19 second. User, product, price, stock, pata, order, rider ka cash, login: sab barabar. Purani app jaisi request naye API par chali. Wapas purane version par bhi order lage.
DB: koi nayi migration nahi. Do setting tab banti hain jab owner badle.
Test: unit 232 · integration 408 · E2E 26 (ModSecurity ke peeche se) · app ki 19 kahaniyan ModSecurity ke peeche se. npm audit 0. Poora: TEST_REPORT.
Nahi jaancha: asli server par charon script, asli phone, staging.
Owner ko karna hai: SERVER-SURAKSHA.md ka kram; do purane order band karna; staging deploy; phone par APK.

## 2026-12-30 02:02 IST — Desktop card chhota; khaad-godam, yojana, naukri, vakil, khet-zameen
Kya maanga gaya: owner 29 Dec 23:54, chhe kaam manzoor: desktop card, aur paanch nayi category.
Kya kiya: C272–C278, A74. Card: naam aur daam ek line me, neeche kharidein, dukan ka naam product ke panne par. Paancho category ek hi "notice board" par: website, app, admin panel, Hindi aur English, har ek ka alag switch, shuru me sab band. Paanch tasveer khud banayi.
DB: 088 — chaar nayi table, kuch ENUM me naye shabd, ek ijaazat `board.manage`, setting, paanch category. Sirf jodta hai.
Test: shared 116 · unit 232 · integration 407 · E2E 26 · website aur app ki kahaniyan pass. Poora: TEST_REPORT.
Sudhaar: SERVER-SURAKSHA.md me HTTP/3 wali baat galat thi, theek ki.
Nahi jaancha: asli khet me asli phone, staging. Kahan hai: v2-p2. Staging, live, VPS me maine kuch nahi badla.
Owner ko karna hai: staging deploy, naya APK, Features me paancho switch, vakil wali category live par kholne se pehle likhit salah.
Khula: category patti me desktop par matra kati dikhti hai (card ke alava kuch na chhoone ko kaha tha); ModSecurity ya Cloudflare; `nginx -V` ka nateeja.

## 2026-12-29 21:22 IST — Suraksha, kisi ko bhi band/hatana, saaf dikhawat, soochna ki pasand
Kya maanga gaya: owner ki lambi list (cart patti, copyright, suraksha, system, design, SEO, admin control) aur 18:20 ka "step by step implement karo"; saath me "global admin aur admin kisi bhi grahak ya staff ko kabhi bhi band, block, delete kar sake".
Kya kiya: C264–C271. Teeno patti ka kram. LICENSE aur doosron ke licence ki suchi, malik Ashish Yadav. Naam me tag mana, CSP nonce, log se phone/key saaf. Band / hatana / number rokna (server, website, app). Staff ka doosra taala. 45 ijaazat ke har switch ki jaanch. Database ruke to catalog ki aakhri copy, adhoore webhook dobara. Dikhawat website aur app: ek list, ek icon, gradient aur emoji nahi, code ki jagah shabd. Soochna ki pasand. Chhoote breadcrumb, `llms.txt`, keyboard khulne par patti hatna. GitHub par har hafte suraksha jaanch.
Sudhaar: 24 Dec se release APK khulte hi band hoti thi (R8 + WorkManager), 17:45 wali APK bhi; ab emulator par khulti hai. Ijaazat 40 se zyada save nahi hoti thi. Maps ka "key did not work" tab bhi aata tha jab Google se poocha hi nahi gaya.
DB: 085, 086, 087 — teeno sirf naya jodte hain. Khaali database par poori 087 migration chal kar dekhi.
Test: shared 108 · unit 232 · integration 396 · E2E 26 · site-check saaf · GitHub: build, suraksha (ZAP 0 fail), asli Android 13 emulator sab pass. App ki kahaniyan: TEST_REPORT.
Nahi jaancha: asli phone, staging. Kahan hai: v2-p2. Staging, live, VPS me maine kuch nahi badla.
Owner ko karna hai: staging deploy, naya APK, apna doosra taala. Baaki: `docs/design/SERVER-SURAKSHA.md` par faisla.

## 2026-12-29 15:26 IST — Ghanti: lock screen, doosri app ke upar aur band app par bhi; call bhi bajti hai
Kya maanga gaya: lock screen aur home screen par soochna, call ki ghanti, poora setup ek-ek line me ("abhi tak mai kar nahi paya hu"), saath me naksha ke bache kadam.
Kya nikla: galti setup ki nahi, code ki thi. App ne Android 13+ ki ijaazat kabhi maangi hi nahi (isliye phone server par darj hi nahi hota tha); ghanti wala push `notification` ke saath jaata tha to hamara code chalta hi nahi tha; call ka native hissa tha hi nahi; button ke extras koi padhta nahi tha; logout ke baad bhi purane aadmi ki soochna aati; website me service worker nahi tha.
Kya kiya: C258–C263, A73. Server data-only push, call ka turant push aur "chup ho jao" push, lock screen se "kaatein", khud ki jaanch. App `PhoneAlerts.kt`, poori screen wali call, kaam ka bajne wala card, "सूचना और घंटी" panna (har role), ijaazat sahi samay par. Website `sw.js` + chalu karne ka card. Web push ka pata ab sirf asli push seva ka hi liya jaata hai.
Files: api `notifications/*`, `chat/call.*`, `delivery.service.ts`; app `PhoneAlerts.kt`, `FbMessagingService.kt`, `OrderAlertModule.kt`, `store/alerts.tsx`, `callClient.ts`, `fcm.ts`, `phoneAlerts.ts`, `RingSetup.tsx`, `CallOverlay.tsx`; web `sw.js`, `webPush.ts`, `PushCard.tsx`; harness `flow-ring.cjs`. DB: kuch nahi.
Test: unit 224 · integration 380 · E2E 26 · website push 8/8 · app ghanti 22/22 + purani kahaniyan · APK bana. Poora: TEST_REPORT.
Nahi jaancha: asli phone ki awaaz, asli Firebase, staging. Kahan hai: v2-p2. Staging/live/VPS me maine kuch nahi badla.
Owner ko karna hai: `docs/guides/09-GHANTI-CALL-NAKSHA-SETUP.md`, ka se chha tak. Purana app hata kar naya APK.

## 2026-12-29 08:23 IST — Naksha: Google pehle (muft hisse tak), apna OpenStreetMap baad me; rasta aur minute live
Kya maanga gaya: Google Maps pehla, par bill kabhi nahi; 90% muft hissa hote hi sab kuch apne aap doosre setup par, dono ek saath kabhi nahi; ek hi setup saare project ke liye; key Global Admin panel se; Rapido/Zomato jaisi safai. Permission mili "ok ab karo", sirf sandbox + `v2-p2`.
Kya kiya: C253–C257, A72. (1) `mapswitch`: georoute ke andar chhota container jo saare project ki ek ginti rakhta hai. (2) API: panel ki key, Google ka rasta, har screen ko ek hi jawab, 80% aur badalne par maalik ko khabar, roz OSM ki jaanch. (3) Website aur app: Google ka naksha + satellite, khuli screen apne aap badalti hai, rider ka rasta, bache minute aur km. (4) Maalik ka **Maps** panna dono me. (5) Android key APK banate samay panel se.
Raaste me mila aur theek kiya: naya order rakhte hi rider ke lene par grahak ka naksha 20 second baad aata tha, ab turant.
Files: `infra/shared/georoute/*`, api `modules/maps`, `location/maps.service.ts`, `routing.service.ts`, `rides.service.ts`; shared `map-mode.ts`, `map-admin-words.ts`; web `lib/map-mode.ts`, `google-map.ts`, `live-road.ts`, `components/map/*`, `admin/MapsAdmin.tsx`; app `store/mapMode.ts`, `hooks/useLiveRoad.ts`, `useGlide.ts`, `AdminMaps.tsx`, `build.gradle`.
DB: migration 084 (sirf 7 nayi setting, kuch hataya nahi). Bina key ke sab kuch pehle jaisa: OSM.
Test: ginti 12/12 · shared 105 · unit 224 · integration 379 · E2E 26 · website ki kahani Google ki asli library ke saath · app do phone, dono naksho par · 14 login · APK bana. Poora: TEST_REPORT.
Nahi jaancha: asli key, asli Google rasta, asli phone, gaon ki sadak, staging. Kahan hai: v2-p2. VPS/staging/live me kuch nahi badla.
Owner ko karna hai: guides/01 "नक्शा" (georoute.sh switch, Google Cloud, teen key, quota, naya APK); Google se likhit sawaal, live se pehle.

## 2026-12-29 04:53 IST — Product card 30% chhota, website aur app
Kya maanga gaya: poore project me product card ki unchai 30% kam.
Kya kiya: C252. Website 360 px par 200 → 139, computer par 283 → 193, category 324 → 217. App 320 px par 204 → 145, category 250 → 176. Photo ke neeche 9 px ki faltu jagah bhi hati. Category panne ke upar ke button ("आटा-दाल") do line me kat rahe the, theek.
Files: `product.tsx`, `globals.css`, `CategoryView.tsx`, app `ProductTile.tsx`, `Skeleton.tsx`. Hataya: app `ProductCard.tsx` (kahin use nahi tha). DB: kuch nahi.
Test: website 6 chaudai (320 se 1600), kuch kata nahi, khisakta nahi; E2E 26/26; home JS 159.9 KB. App: 3 chaudai, shops 8, shelf 7, header 14 pass. Teen tarah ki photo, lamba naam, English aur cart me saamaan ke saath dekha.
Nahi jaancha: asli phone, staging. Kahan hai: v2-p2. Staging/live: owner.

## 2026-12-29 04:14 IST — Owner ki 29 Dec wali list, tukda 4: Android me Google naksha, har role ka test login, admin menu
Kya maanga gaya: Android par free wala Google naksha; har role ka pakka number aur OTP; mere side se kya baaki hai.
Kya kiya: C249 (Google Maps SDK, sirf naksha; chaabi na ho to OSM), C250 (staging par 14 khate, ek OTP, `test-accounts` command), C251 (admin jo maalik nahi hai use sirf apni anumati wala menu). Settings ek baar na aaye to app dobara maangta hai: pehle kamzor network par poori baar purane default par chalta tha. Play review ka OTP aur ek phone number docs/example se hataya (repo public hai).
Owner setup ki soochi: `guides/01-GLOBAL-ADMIN.md`.
Files: `components/map/GoogleMap.tsx`, `ZoomButtons.tsx`, `seeds/test-accounts.ts`, `fb-staging-testlogin.sh`, `flow-google.cjs`, `flow-roles.cjs`. Naya package: `react-native-maps` 1.29.11.
DB: migration 083 (ek setting). Additive.
Test: shared 101/101 · unit 224/224 · integration 370/370 · website E2E 26/26 · API raaste 1017, galat 0. Website par 14 role apne panel ke har panne par; manager teen haalat me (kuch nahi / roz ki / sab), 0 galat. App: 13 role, maalik ke 47 aur manager ke 26 panne khule; Google naksha 11/11 aur live flow Google ke saath pass. Release APK (arm64, 39 MB) bana, 16 KB jaanch theek.
Nahi jaancha: Google ka naksha asli phone par (sandbox me na emulator chalta hai na asli chaabi), staging, live.
npm audit: api/web/shared 0. App me `react-native-svg` ke andar `css-select` ki 4 chetavni; wo hissa (SVG ka CSS) hum use nahi karte aur upar se theek version abhi nahi aaya.
Kahan hai: v2-p2. Staging/live: owner.

## 2026-12-29 02:55 IST — Owner ki 29 Dec wali list, tukda 2 aur 3: bahar wala rider, dawai hamara rider laaye, naksha bina click aur live
Kya maanga gaya: order hamara rider na uthaye to bahar wale ko; dawai hamara delivery boy laaye; pata apne aap, jagah badalne ka ek option; bada naksha, ungli se; rider har grahak ko live dikhe; sab role se naksha jaancho.
Kya kiya: C244, C245, C246, C247, C248. Jaanch me mila aur theek hua: website wala rider apni jagah bhejta hi nahi tha; do order me doosre grahak ko rider nahi dikhta tha; sawari me Google Maps kholte hi jagah rukti thi; battery bachana kabhi chala hi nahi (0.15 aur 15 ka farak); app aur website par order ka koi naksha tha hi nahi, sirf ank; sthir laptop/phone par GPS 15 second leta tha (ab 4); dukaandar/doctor ko apne kharide order ki live khabar nahi milti thi; rider panne par poori ho chuki booking chalti sawari ke upar thi.
Files: naye `modules/rider-position`, `medical/med-trips.service.ts`, `shared-types/map-view.ts`, `components/map/*` (web, app), `flow-live.cjs`. Hataye: `PinPreview`, `RouteMap`, `map-tiles`, `mapTiles`.
DB: migration 082 (`orders.pool_since/outside_at`, `med_orders.by_rider/ready_at` + READY, naya table `med_trips`, 3 setting). Additive.
Test: shared 100/100 · unit 224/224 · integration 368/368 (baad me ek aur, location 12/12) · website E2E 26/26 · API raaste 1020, galat 0 · home JS 159.9 KB. Browser me asli chalta GPS: pata, checkout, order, sawari, dawai — grahak aur rider ke naksha par ank bilkul ek. App: live, location, ride-book, ride-rider, med, deal, voice, call, amount, escalations, rider-lang pass; work me ek jaanch sandbox ke purane data se ruki.
Nahi jaancha: asli phone, asli gaon me sadak par, staging.
Kahan hai: v2-p2. Staging/live: owner.

## 2026-12-29 01:10 IST — Owner ki 29 Dec wali list, tukda 1: call ka naya niyam, sehat wali category ke alag switch
Kya maanga gaya: care ko koi call na laga sake, sirf maang sake; medical/lab/hospital/video doctor ko website aur app se alag-alag poori tarah hataane ka control.
Kya kiya: C240, C241, C242, C243. Jaanch me mila: app band ho to call lagti hi nahi thi; purani dawai aur "डॉक्टर"/"बॉडी चेकअप" category app me chhupti nahi thi.
DB: migration 081 (`conversations.call_asked_at`, 3 setting, `categories.app_switch`). Additive.
Test: call, chat, features, feature-categories, medical, care, hospital, doctors specs pass; do browser ke beech asli awaaz (7 halaat: ghadi galat, do tab, page badalna, network tootna, mic na hona, 9 s bina raaste); app se sehat hatane ki poori jaanch.
Nahi jaancha: asli phone par band app ki ghanti (FCM chahiye), mobile network par TURN.
Kahan hai: v2-p2. Staging/live: owner.

## 2026-12-28 02:10 IST — Owner ki 27 Dec wali list, tukda 4: har role ka asli rasta, polish, 360 degree audit
Kya maanga gaya: khud har role se register karke poora workflow, website aur app polish, sab tarah ka audit aur security audit.
Kya kiya: C237 rider/dukaan ke kaagaz, C238 band dukaan ka samay, C239 har saman ka review. Baaki sab test me mila aur theek hua:
1. Product ka review koi de hi nahi sakta tha (star sirf order par lagte the). Ab har saman aur rider alag.
2. Raat ka order: checkout "subah 7 tak", order page "30 minute baaki". Ab dono ek sach samay. App me band dukaan ki khabar thi hi nahi.
3. Rider sawari wale tile se aaye to chup-chaap "sirf sawari" ban jaata tha aur 48 order dikhte the jo le nahi sakta. Ab poocha jaata hai; admin badal sakta hai.
4. Rider bina kisi kaagaz ke manzoor ho jaata tha; admin ko uske kaagaz dikhte bhi nahi the. App me admin kisi ke kaagaz nahi dekh sakta tha.
5. Manzoor hue saathi ka naam khaali ("—") rehta tha.
6. Doosri dukaan ke daam ke saath "Sharma Kirana se" likha aata tha.
7. Rider ko nahi dikhta tha ki saman kahan se uthana hai; uska apna order 48 intezaar wale order ke neeche tha.
8. Jo pehle se saathi hai use registration par bina wajah khaate me bhej diya jaata tha (app poora form bharwa leta tha).
9. Admin 10 minute me 40 se zyada panne khole to offline dikhne lagta tha.
10. Chhoti: "5.000 kg", "12:45 subah", "377 minute me", Hindi panne par English tareekh/shabd, form ki galti button se door, payout "24–48 h", namoona phone number, do `<main>`, 4 panne bina heading.
DB: migration 079 (2 setting) aur 080 (`orders.starts_at`). Additive, do baar chalane par bhi theek. Deploy se pehle backup.
Test: TEST_REPORT "Tukda 4". shared 95 · unit 224 · int 363 · E2E 26.
Nahi jaancha: asli Cashfree, staging, asli phone, TURN asli network par.
Khula: khoj ka panna 24 nateeje tak hi deta hai (upar "sab dekhen" wali list poori aati hai). Home JS 159.9/160: agla naya kaam home par lazy hi jodna hoga.
Kahan hai: v2-p2. Staging/live: owner.

## 2026-12-28 00:28 IST — Owner ki 27 Dec wali list, tukda 3: har seva par photo aur review, library
Kya maanga gaya: seva ki har list me ek fix naap ki photo ka option, aur har seva ke andar uske review (jaise product me).
Kya kiya: C234 photo, C235 review, C236 library. Website, app aur admin ka "Photos and reviews" panna teeno. Saath me app me mili 4 purani galtiyan theek (neeche).
DB: migration 078 (2 naye table, `listings.kind` me LIBRARY). Additive. Deploy se pehle backup.
Test: shared 95/95 · unit 224/224 · int 359/359 (naye FB-01…03) · website E2E 26/26 · website kahani (photo → admin → list → review → school ka review admin ke baad) PASS · app kahani (admin, karigar, grahak) PASS · app flows: doctor 12, work 22, schools 6, ride-book 15, ride-vehicles 12, deal 17, header 14, worker 11, seller 14, med 31, care 32, hospital 33 · API raaste 1001 me 0 galat · home JS 159.8 KB, HTML 29.
Suraksha: grahak, karigar aur rider se `/admin` ke 4 panne, `/supervisor` aur admin API ke 4 raaste try kiye: sab band.
App me mila, theek kiya: (1) customer care ka gol nishaan andar ke pannon par thaile ke "aage badhen" button ke upar aa jaata tha · (2) 116 me se 62 chitra adhoore bante the (app sirf ek tarah ki aakriti banata tha) · (3) bina photo wale saman par rangeen chitra ki jagah khaali tokri · (4) category ke panne par "sasta pehle" wali patti aadhi kati dikhti thi.
Galti: app test ke 3 run (27 Dec 23:33–23:37) sandbox ki jagah staging API par chale gaye. Admin test number par OTP maanga gaya; login nahi hua, data nahi badla. Test chalane wali script ab sandbox ke alawa kahin nahi chalti.
Flow scripts: worker ab khaali samay API se poochh kar leta hai (10 baje ke khaane bhar chuke the), schools ka pata wala khaana theek.
Nahi jaancha: asli Cashfree, staging, asli phone, asli mobile network par call.
Kahan hai: v2-p2. Staging/live: owner.
Baaki / agla kadam: tukda 4 (har role ka dummy registration aur poora workflow, polish, 360 degree audit).

## 2026-12-27 23:15 IST — Owner ki 27 Dec raat wali list, tukda 1 aur 2: bhav ek, pack pehle, apne aap list, seedhi chat, customer care
Kya maanga gaya: owner 27 Dec 22:14 ki 6 baatein. Chaar tukdon me: (1) bhav, pack, payment, list, dukan patti · (2) chat, call, customer care · (3) seva ki photo aur review · (4) har role ka dummy test, polish, audit.
Kya kiya: tukda 1 C224–C228 (commit 16b0a9f), tukda 2 C229–C233. Website, app aur admin teeno.
DB: migration 076 (ek category band) aur 077 (conversations me khaane, `user_id` khaali ho sakta hai, escalation ka ek naya prakar, 2 settings, offline chat chalu). Additive. Deploy se pehle backup.
Test: shared 95/95 · unit 224/224 · int 356/356 · website E2E 26/26 · website par poori kahani do-teen browser me (bina login → care ka jawab → login par wahi baat → rider se chat → 4 taraf ki call → 10 minute chup → care panel) PASS · app: help 15, care panel 9, call 13, worker 11, consult 7, header 14; app se app rider–grahak chat aur call PASS · API raaste 982/0 galat · home JS 159.8 KB (seema 160), HTML 28.8.
Test ne jo pakda, theek kiya: bina login wale ko jawab 20 second der se dikhta tha · care ke jawab ke baad bhi "jawab nahi aaya" likha rehta tha · order khatam ho chuka ho to panel "customer offline" kehta tha · karigar aur doctor ke menu me apne panel ka raasta nahi tha.
Nahi jaancha: call asli mobile network par (TURN relay), staging, asli phone, asli Cashfree.
Kahan hai: v2-p2. Staging/live: owner.
Baaki / agla kadam: tukda 3, phir tukda 4.

## 2026-12-27 22:07 IST — C223: phone ka header ek line me
Kya maanga gaya: owner 27 Dec raat: header mobile me ek line, "खोजें" hamesha dikhe, dabane par box bada ho; desktop waisa hi.
Kya kiya: website ka mobile header lagbhag 110 se 56 px. App ka header bhi ek line. Naya `wordmark-line.svg` (asli font se bana, ek line ka logo).
Saath me theek: khule menu ke upar neeche ki cart patti aa jaati thi · app ki gaon list me khoj ka khana daba hua tha.
DB: koi badlav nahi.
Test: website E2E 26/26 (naya test 320 aur 360 px) · app header 14, location 9, shops 8, packs-customer, hospital 33 · 320/360/412/1280 px naapa, dono bhasha · home JS 159.9 KB (seema 160: agle kaam se pehle ghatana hoga).
Nahi jaancha: asli phone, staging.
Kahan hai: v2-p2. Staging/live: owner.
Baaki / agla kadam: school/coaching/library ka dummy test.

## 2026-12-27 18:10 IST — P14i hospital: vibhag, bed/ICU, ambulance; aur ghanti ki ghadi tez
Kya maanga gaya: owner 26 Dec, baat 10 aur jawab 3; 27 Dec "Next".
Kya kiya: C217–C222. Website, app aur admin teeno, jaanch kendra wale dhanche par.
Badi kami mili (C221): server ki ghadi 5 minute me ek baar chalti thi, isliye sawari ki 2/1 minute wali ghanti aur baaki alarm der se bajte. Test seedhe kaam bulate the, isliye pehle pakdi nahi gayi. Ab API khud har 30 second dekhta hai.
DB: migration 075 (1 table, khaane, settings, ek category). Additive. Feature band ship hota hai. Deploy se pehle backup.
Test: shared 94/94 · unit 224/224 · int 351/351 (HS-01…05) · website E2E 24/24 · website par poori kahani (register → 8 kaagaz → sevaayein → OPD → ICU + ambulance abhi → ghadi ne admin ko bataya → admin ne gaadi bheji → operation) PASS · app hospital 33, care 32, med 31, seller 14, seller-apply 9, ride-book 15, work 22 · API raaste 970/0 galat · home JS 159.6 KB (seema 160).
Test ne jo pakda, theek kiya: app me hospital ke panel par "jaanch kendra" likha tha · booking ke baad khaali bed ki ginti purani dikhti thi.
Nahi jaancha: asli Cashfree, staging, asli phone, asli hospital.
Kahan hai: v2-p2. Staging/live: owner.
Owner ko karna hai: backup + staging deploy · Features me "Hospitals" chalu · CMO karyalay se poochhna (C222).
Baaki / agla kadam: school/coaching/library ka dummy test.

## 2026-12-27 17:21 IST — P14h jaanch kendra: khoon jaanch, X-ray, ultrasound
Kya maanga gaya: owner 26 Dec, baat 9 aur jawab 3.
Kya kiya: C211–C216. Website, app aur admin teeno. Tables `care_*` naam se, hospital isi par banega.
DB: migration 074 (6 table, kuch khaane, settings, permission `care.manage`, ek category). Additive. Feature band ship hota hai. Deploy se pehle backup.
Test: shared 94/94 · unit 223/223 · int 346/346 (LAB-01…08) · website E2E 24/24 · website par poori kahani (register → 7 kaagaz → list → booking → code → report → paisa → ultrasound radd → admin) PASS · app care 32, med 31, seller 14, seller-apply 9 · home JS 159.6 KB (seema 160).
Test ne jo pakda, theek kiya: do log ek saath aakhri samay le paa rahe the · kaagaz baad me reject ho to admin kendra ko rok nahi paata tha.
Nahi jaancha: asli Cashfree, staging, asli phone (camera se report), PDF report app me (website par khulti hai).
Kahan hai: v2-p2. Staging/live: owner.
Owner ko karna hai: backup + staging deploy · Features me "Test centres" chalu · CMO karyalay se pooch lena ki online booking ke liye alag anumati to nahi chahiye.
Baaki / agla kadam: hospital (075) → school/coaching/library ka dummy test.

## 2026-12-27 16:18 IST — P14g medical store: register, dawa, parchi, bill, wapsi
Kya maanga gaya: owner 26 Dec, baat 8 aur jawab 4; 27 Dec "mistri ke liye sirf Aadhaar".
Kya kiya: C203–C210. Website, app aur admin teeno. Saath me: dawa ke page par kirana ka thaila nahi dikhta (do patti se grahak galat button dabata).
DB: migration 073 (7 table, kuch khaane, settings, ek permission `medstore.manage`, ek category). Additive. Feature band ship hota hai. Deploy se pehle backup.
Test: shared 93/93 · unit 223/223 · int 338/338 (MD-01…08) · website E2E 24/24 · website par poori kahani (register → kaagaz → dawa → order → code → wapsi → parchi) PASS · app med 31, doctor 12, consult-video 7, seller 14, photo 16, seller-apply 9 · API raaste 919/0 galat · home JS 159.6 KB (seema 160).
Dhyan: hamle wala test (ATK-01) khoj me apne hi likhe shabd wapas dekh kar ruka; jaanch ki wajah theek ki, server me kuch leak nahi tha. `flow-doctor` ko kabhi admin ke phone se na chalayein: wo us phone ko customer bana deta hai (sirf sandbox ka test khaata, wapas theek kiya).
Nahi jaancha: asli Cashfree, staging, asli phone, asli dawa licence.
Kahan hai: v2-p2. Staging/live: owner.
Owner ko karna hai: backup + staging deploy · Features me "Medical stores" chalu, purani दवाइयाँ category band · live se pehle drug inspector/vakeel se poochhna (C210).
Baaki / agla kadam: jaanch kendra (074) → hospital → school/coaching/library ka dummy test.

## 2026-12-27 15:04 IST — P14f doctor: saare vibhag, kaagaz ki jaanch, saaf tareekh
Kya maanga gaya: owner 26 Dec, baat 7.
Kya kiya: C199–C202. Saath me: tareekh-samay ab "28 दिसंबर · शाम 5:15" jaisa (pehle 2026-12-28 17:15), doctor panel me paramarsh upar aur profile ka form neeche, slot banate hi nayi booking apne aap chalu.
DB: migration 072 (vibhag ki do table, ek khaana, do kaagaz ke prakar, setting, category ki tasveer). Additive; `consult_cancel_hours` sirf wahin 0 hua jahan purana default 2 tha. Deploy se pehle backup.
Test: shared 92/92 · unit 223/223 · int 330/330 (DOC-03 naya) · website E2E 24/24 · website par poori kahani (register → 4 kaagaz → jaanch → samay → vibhag se dhoondhna → paisa → radd/wapasi → parchi → poora) · app flows doctor 12, consult 7, consult-video 7 · API raaste 862/0 galat · home JS 159.4 KB.
Dhyan: E2E pehli baar me 23/24 tha (app flows ke turant baad usi number par OTP limit); limit saaf karke dobara 24/24.
Nahi jaancha: asli Cashfree, staging, do asli phone par video call.
Kahan hai: v2-p2. Staging/live: owner.
Owner ko karna hai: backup + staging deploy · Features me doctor chalu · Doctors → Departments ek baar dekh lena.
Baaki / agla kadam: medical store → jaanch kendra → hospital.

## 2026-12-27 14:09 IST — P14e sevaayein: mistri, mazdoor, bijli, kheti ka kaam
Kya maanga gaya: owner 26 Dec, baat 12.
Kya kiya: C195–C198. Saath me: chat me doctor/mistri ke naam ke aage "(राइडर)" likha aata tha — theek kiya.
DB: migration 071 (`work_types` 15 prakar ke saath, `work_ads`, `deal_extras`, `deals` me kaam ke khaane, `kyc_documents.doc_no` + AADHAAR, escalation prakar, ek category). Additive. Feature band ship hota hai. Deploy se pehle backup.
Dhyan: dukan ke kaagaz bhejte samay ab number bhi maanga jaata hai — purani APK number nahi bhejti, us par kaagaz upload rukega (nayi APK chahiye).
Test: shared 91/91 · unit 223/223 · int 329/329 (WK-01…08) · website E2E 24/24 · website par register → jaanch → list → booking → aur kaam → code → radd, teen log ek saath (320/360/1280) · app me do phone + admin (22) · deal, worker, seller-apply flow · API raaste 850/0 galat · home JS 159.4 KB.
Nahi jaancha: asli Cashfree, staging, asli phone.
Kahan hai: v2-p2. Staging/live: owner.
Owner ko karna hai: backup + staging deploy · Features me "Services" chalu · Settings me commission aur kaagaz dekh lena.
Baaki / agla kadam: doctor (saare vibhag) → medical store → jaanch kendra → hospital.

## 2026-12-26 21:41 IST — P14c + P14d sawari: nayi gaadiyan, ghanti ka kram, aage ki booking
Kya maanga gaya: owner ke jawab (26 Dec 20:48) + baat 11.
Kya kiya: C189–C194.
DB: migration 069 (enum me naye prakar, `rides.ring_step/next_ring_at`, `staff_profiles.ride_only`, settings; purani setting `ride_accept_minutes` ki row hatayi — purana code apna default 5 leta hai) aur 070 (`deals`, `deal_number_seq`, chat me `DEAL`). Deploy se pehle backup.
Dhyan: jo rider pehle se manzoor hain unhe PAN aur Aadhaar (masked) dalna hoga, tab sawari milegi.
Test: shared 91/91 · unit 223/223 · int 321/321 · website par grahak + rider + admin ek saath (320/360/1280) · app me do phone wala flow + 5 sawari flow · home JS 159.4 KB · E2E 24/24.
Nahi jaancha: asli Cashfree, staging, asli phone par ghanti.
Kahan hai: v2-p2. Staging/live: owner.
Owner ko karna hai: backup + staging deploy · Settings → Rides me scooty/rickshaw/car/Bolero ka ₹/km bharna aur chalu karna · kanooni jaanch ka record.
Baaki / agla kadam: sevaayein (mistri, mazdoor, bijli — chat me daam) → doctor → medical store → jaanch kendra → hospital.

## 2026-12-26 20:45 IST — P14a + P14b home, card, menu, chhote registration button, pata apne-aap
Kya maanga gaya (26 Dec, 15 baatein): is entry me 1, 2, 3, 5, 6, 13, 14 aur 4 ka registration button.
Kya kiya: C184–C188.
Mila + theek: app me plan ke menu ka icon tha hi nahi (tokri dikhti thi) · school page par do registration button ho gaye the → ek · kisi aur gaon ke liye order me phone ki apni jagah chali jaati, ab rukta hai.
DB: migration nahi.
Test: shared 90/90 · unit 223/223 · int 313/313 · E2E 24/24 (mobile + desktop) · API raaste 790/0 galat · home JS 159.4 KB, HTML 28 KB · website par pata 320/360/1280, link, doosra gaon, bina anumati, 900 m · app ke 13 flow.
Nahi jaancha: asli `maps.app.goo.gl` link (sandbox se Google nahi khulta; raasta nakli jawab se jaancha), staging, asli phone. `worker` flow ek baar 422 de kar ruka, dobara pass — wajah pakki nahi.
Kahan hai: v2-p2. Staging/live: owner.
Owner ko karna hai: git pull + staging deploy · staging par `tighten-photos` ki ginti dekh kar haan/na.
Baaki / agla kadam: badi categories (doctor, medical store, jaanch kendra, hospital, sawari, sevaayein) — pehle owner ke jawab.

## 2026-12-25 01:46 IST — P13 plan badalna, wallet → bank, Cashfree jaanch, registration aur dukan patti
Kya maanga gaya: registration card sirf menu/footer me · home se sevaayein hatao · plan me beech me saaman badle, bacha paisa wallet me, wallet se bank request · Cashfree jodna · menu/footer se category hatao · grahak ki baat upar, dukaanein neeche chipki · sab jaancho.
Kya kiya: C180–C183. Cashfree ki chaabi owner bharega (kabhi maangi nahi).
Mila + theek: app me thaila bar lambe page ke aakhri button ("प्लान बंद करें") ko dhak leta tha · do tap par bank request deadlock (500) · Cashfree na mile to 500 → ab saaf sandesh · wallet screen par balance gehre rang par gehra tha.
DB: migration 068 — 3 nayi table, `subscriptions.deliveries_planned`, wallet source me `WITHDRAWAL`, 2 setting. Additive. Deploy se pehle backup.
Test: shared 86/86 · unit 223/223 · int 307/307 · E2E 24/24 (mobile + desktop) · API raaste 782/0 galat · home JS 159.9 KB, HTML 28.1 KB · website par poora flow grahak + admin (320/360/1280) · app ke 22 flow
Nahi jaancha: asli Cashfree (sandbox se pahunch nahi; sahi signature wala nakli webhook chalaya), staging, asli phone.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: git pull + staging deploy · Cashfree ke kadam `docs/guides/01-GLOBAL-ADMIN.md` me · privacy page ka naya text.
Baaki / agla kadam: staging par asli TEST chaabi se ek bhugtan.

## 2026-12-25 00:08 IST — P12d Play Store ki taiyari
Kya maanga gaya: "Next" → Play Store.
Kya kiya: `docs/play/` (Console ke jawab, listing hi/en, nayi privacy policy, icon, feature graphic) · app 2.0 (5) · seedhe link · MRP panel se hataya.
Mila + theek: khaata band karne par pate, order ka naam-number, chat aur kaagaz ki file reh jaate the (C178) · khaata-band page par phone number public tha · sawari ka raasta kabhi nahi hatta tha · app card par kata hua MRP · call library ki screen-share service (Play declaration maangta) · rider guide me app ke 3 button ke naam website wale the.
DB: koi migration nahi. Raat ki safai ab purana sawari-raasta (7 din) aur GPS reading (90 din) bhi hatayegi.
Test: unit 223/223 · int 297/297 · E2E 12/12 · release bundle bana (test chaabi). Asli phone nahi.
Kahan hai: pushed v2-p2. Staging/live/Play Console: owner.
Owner ko karna hai: `docs/play/PLAY-CONSOLE.md` §6.
Baaki / agla kadam: staging par poora test, phir live ki manzoori.

## 2026-12-24 23:40 IST — P12c (2) har panel ki Hindi guide
Kya maanga gaya: "Next" → Hindi guide.
Kya kiya: `docs/guides/` me 8 guide (global admin, admin, supervisor, customer care, dukaandar, rider, karigar, doctor) + PDF banane ka tool `tools/guides/make-pdf.py`. Button ke naam chalti screen aur code se milaye gaye.
Theek kiya: rider panel me "रिडर के पास कैश" → "राइडर के पास कैश" (website + app).
DB: koi migration nahi.
Test: unit 223/223 · lint/tsc web, app, api 0 error · PDF aankh se dekhi. Integration/E2E dobara nahi chalaye (sirf ek shabd badla).
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: PDF apne logon ko bhejna.
Baaki / agla kadam: Play Store ki taiyari (P12d).

## 2026-12-24 23:21 IST — P12c (1) sevaayein bhi category, har category ka apna registration
Kya maanga gaya: home ke text link (list, shaadi-puja, school, bhav) photo ke saath category, rail, menu aur footer me; seller / rider / worker / doctor registration bhi category ke andar.
Kya kiya: C177 — 9 seva category (photo ke saath), rail/home/menu/footer, `/judein`, har category page par uska registration, website + app + admin.
Saath me: website home ke gaon par km dikh raha tha (C16 ke khilaaf) — hataya. App me category on/off karne se uske SEO text mit jaate the — theek.
Pakda: nayi photo server ke storage me nahi jaati (Docker image me storage nahi) → API shuru hote hi rakhti hai.
DB: 067 — categories me 2 column + 9 row, additive. Staging deploy se pehle backup.
Test: shared 86/86 · unit 223/223 · int 292/292 · E2E 12/12 · web registration 16/16 · app 21 flow · API path 755/0 galat. APK/phone par nahi chala.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: staging deploy; Features me jo chahiye ON; Admin → Categories me naam/photo/kram dekhna; naya APK.
Baaki / agla kadam: P12c (2) — har panel ki Hindi guide, phir Play Store.

## 2026-12-24 21:18 IST — P12b call dobara banayi, chat, bade order ka paisa account me, hamle + load
Kya maanga gaya: call poori jaancho aur theek karo · chat grahak right / care left + upar samay · bade order ka paisa seedhe account me · OTP seema jo sahi lage · "Next" (P12b).
Kya mila (purane code par, do asli browser se dohraya): admin ke computer ki ghadi aage ho to call uthate hi kat jaati thi aur server use chalu maanta raha · admin ke computer me mic na ho to grahak ki call mar jaati thi · do tab khule hon to ghanti ka bharosa nahi · page badalne ya 15 min purane page par live connection hamesha ke liye band (code se).
Kya kiya: C173 call engine, C174 paisa wapas, C175 seema, C176 chat. Chat box tab bhi khulta hai jab care baad me online aaye (pehle band rehta tha).
Hamle me mila + theek: band/logout kiye gaye staff ka khula page live baatein sunta rehta tha → 30 s me bahar · socket par message ki baadh ki koi seema nahi → seema · badi dimension wali photo → 70 MP seema · Cashfree refund do baar ja sakta tha → pakki id · website load me 1.36 GB RAM → seema.
DB: 065 (calls me 2 column), 066 (bulk_refunds) — additive. Staging deploy se pehle backup jaisa hamesha.
Test: shared 82/82 · unit 223/223 · int 288/288 · E2E 12/12 · call ke 8 scenario · harness 8 flow pass · API path 756/0 galat · Kotlin compile.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: staging deploy, Settings → "कॉल सर्वर जाँचें", do phone alag network par call, naya APK.
Baaki / agla kadam: P12c — Hindi guide (har panel), phir Play Store.

## 2026-12-24 19:19 IST — P12a security jaanch (1) + mazbooti
Kya maanga gaya: "Next" → P12.
Kya kiya (C172): har route par galat aadmi bankar dastak dene wala test (naye route bhi apne aap jaanche jaayenge); dusre grahak ke data ki jaanch. Koi khula darwaza nahi mila.
Theek kiya: (1) mysql2 ki high-severity kami → 3.27.0. (2) kul seema IP ki jagah aadmi par. (3) server vyast / deploy ke samay login kiya aadmi login page par nahi jaata, "dobara koshish karein" dikhta hai.
Files: api common/throttle, main, package.json + lock · web lib/data, (app)/layout + 5 page, checkout, BusyScreen · tests throttle, security-sweep · docs.
DB: koi migration nahi.
Test: unit 223/223 · int 280/280 · E2E 12/12 · home JS 159.8 KB · server band karke 9/9 · harness amount 5/5, bulk 23/23, escalations 5/5 · saaf `npm ci` ke baad API chali.
Pakda: npm ne nayi mysql2 galat folder me rakhi thi (API chalu hi nahi hoti) — lockfile me root par rakhi.
Kahan hai: pushed v2-p2. Staging/live: owner.
Baaki / agla kadam: P12b — injection/upload/socket par hamla, load test, phir docs (Hindi guide) aur Play Store.

## 2026-12-24 19:02 IST — P11f bade order me advance + button wale order me rakam ki jaanch
Kya maanga gaya: "bade order me advance lena hai aur delivery time par baaki poora"; "button wale order me bhi yahi ho — haan"; aur "Next" (→ P12).
Kya kiya (C171): daam bhejte samay advance (default 30%, panel se; staff alag bhi likh sake) → grahak advance deta hai → delivery par baaki poora (wallet / online / nakad darj) → tabhi "Delivered" khulta hai.
Aam order: daam badal gaya ho to button order nahi banata, nayi rakam dikhata hai. Phone par yeh sandesh ab button ke theek upar hai (pehle page me bahut neeche tha).
Files: api domain/bulk, modules/bulk, orders (expected.voice) · shared-types api, settings · web BulkDetail, BulkAdmin, BulkScreen, mera/bada-order, Checkout, ns/bulk · mobile BulkDetail, MyBulkOrders, AdminBulk, Checkout, gateway, i18n/bulk · harness flow-bulk, flow-amount (naya), mocks · docs.
DB: 064 additive (5 column, 1 setting).
Test: unit 220/220 · int 276/276 (naye BULK-09…11) · shared-types 73/73 · lint/tsc 0 error · E2E 12/12 · home JS 159.8 KB · web bada order 49/49, rakam 8/8 (320 + 1280 px) ·
harness bulk 23/23, amount 5/5, voice 22/22, list 15/15, photo 16/16 · 761 API path 0 galat.
Voice test pehle kabhi-kabhi atakta tha: nakli sunna 0 ms me khatam hota tha; ab 400 ms — uske baad teen baar poora pass. App me galti nahi thi.
Mila (P12 me theek hoga): ek IP se 5 min me 300 request ki seema — ek hi mobile network ke kai grahak ek IP share karte hain.
NAHI hua: asli Cashfree se advance/baaki, asli phone.
Kahan hai: pushed v2-p2. Staging/live: owner.
Baaki / agla kadam: P12.

## 2026-12-24 18:25 IST — P11e parchi ki photo se list — website + app + panel
Kya maanga gaya: "Next" → P11e.
Kya kiya (C170, A46): app parchi ki photo phone par hi padhti hai aur list ke dabbe me likhti hai; grahak sudhaar kar wahi jaanch → cart. Na padh paaye, ya website ho, to photo customer care ko;
woh list likhkar bhejti hai, notification se wahi dabba bhar kar khulta hai. Bade order me bhi. Panel: "List photos" (admin, aur `support.manage` wala supervisor).
**Purana bug mila + theek:** server har private file (dawai ka parcha, KYC, shikayat ki photo, gaadi ke kaagaz) ko photo ki jagah JSON text bhejta tha — kisi ko dikhti nahi thi. Code 4 Oct ke
pehle commit se aisa hai; purane test sirf status 200 dekhte the. Ab `TransformInterceptor` asli file bhejta hai, KYC + shikayat + list ke test bytes jaanchte hain. Live par jaanch nahi ki.
Aur: `support.manage` wale supervisor ka "Complaints" menu dashboard par le jaata tha — ab uska page hai.
Files: api list-photos.*, transform.interceptor, users (account delete) · shared-types photo-list, api, features, settings · web PhotoList, photo-mode, ListPhotosAdmin, ListShop, BulkForm, proxy ·
mobile PhotoList, reader, ReaderModule.kt, AdminListPhotos, ListShop, BulkOrder, openLink · harness flow-photo · docs.
DB: 063 additive (1 table, 3 setting).
Test: unit 219/219 · int 273/273 (naye LPH-01…03) · shared-types 73/73 · lint/tsc 0 error · Kotlin compile OK · E2E 12/12 · home JS 159.8 KB · web photo 37/37 (320 + 1280 px, supervisor 360 px) ·
harness photo 16/16, list 15/15, bulk 18/18, returns 6/6, escalations 5/5, voice 22/22 (ek baar 5 s ka wait chhoot gaya, uske baad teen baar poora pass) · 761 API path 0 galat.
NAHI hua: asli phone par asli parchi (ML Kit yahan nahi chalta; harness me padhai nakli hai) — hath ki likhai kitni sahi padhi jaati hai, pata nahi. App ke staff screen me photo khud dikhna bhi phone par dekhna hai.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: Features → "List from a photo" ON (list ya bade order ke saath); naya APK; Play Data safety me text reader (ML Kit) likhna.
Baaki / agla kadam: P12 (hardening).

## 2026-12-24 17:30 IST — P11d bada order (shaadi / puja) — website + app + panel
Kya maanga gaya: "next" → P11d.
Kya kiya (C169, A47): grahak list (bolkar/likhkar) + mauka + tareekh + pata bhejta hai → staff baat karke pakka daam bhejta hai → poora bhugtan (wallet / online / haath se darj) →
"Delivered". 6 ghante me baat na ho to escalation; delivery se ek din pehle yaad; tareekh nikal jaaye to alert. Kuch paisa ya poora paisa wapas (wallet).
Purani galti mili + theek: supervisor `/admin/...` wali notification dabata to dashboard par jaata tha (rides, escalation me bhi) — ab `/supervisor/...` ka wahi page khulta hai.
Files: api domain/bulk.ts, modules/bulk, shopping (bulk flag), escalations, users · shared-types api/features/permissions/settings · web bada-order, mera/bada-order,
BulkForm, BulkDetail, admin/BulkScreen + BulkAdmin, ListShop, proxy.ts, pay/s + done, sitemap · mobile BulkOrder, MyBulkOrders, BulkDetail, AdminBulk, DayPicker, ListShop, openLink, gateway · harness flow-bulk · docs.
DB: 062 additive (3 table, 4 setting, 1 permission `bulk.manage` admin + supervisor, escalations.kind me ek naam zyada).
Test: unit 219/219 · int 270/270 (naye BULK-01…08) · shared-types 69/69 · lint/tsc 0 error · E2E 12/12 · home JS 159.8 KB · web bulk 41/41 (320 + 1280 px) + supervisor 360 px ·
harness bulk 18/18 (do phone: grahak + admin), list 15/15, voice 22/22, escalations 5/5 · 748 API path 0 galat.
NAHI hua: asli Cashfree se bhugtan (captured() ke test hain), asli phone / APK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: Features → "Big orders" ON; Settings → Orders me 6 ghante / 1 din / 3 din jaanch lein.
Baaki / agla kadam: P11e (parchi ki photo). Dekhna hai: bahut tez request par `/auth/me` 429 de to website login par bhej deti hai (getMe).
Paid consultation/ride hote hue bhi khata band ho sakta hai — bade order me roka hai, baaki dono me nahi.

## 2026-12-24 16:43 IST — P11c hands-free: phone bolkar raasta bataye, COD order bolkar "हाँ" — website + app
Kya maanga gaya: "next" → P11c.
Kya kiya (C168, A45): "सुनें" button home, login, OTP, list, cart, checkout, order par; "हर पेज पर अपने-आप बोलें" switch (Mera khata + button ke paas, phone par yaad) ·
checkout par "बोलकर ऑर्डर करें": poora hisaab bola + dikhaya, phir haan/nahi · server `expected {total, wallet}` se match kiye bina order nahi.
Test me mili + theek (paisa): poora bhugtan wallet se ho to "kul" hamesha 0, isliye daam badalne par bhi order ban gaya aur wallet se zyada kata. Ab wallet ki rakam boli bhi jaati hai aur server par match bhi hoti hai.
Header ke mic ki screen ab tap par load hoti hai (home JS 160.3 → 159.8 KB).
Files: shared-types voice-guide, api, features, settings · api orders controller + placement · web GuideBar, GuideSwitch, VoiceOrder, VoiceSearch, lib/say, 7 page ·
mobile VoiceModule.kt, GuideBar, VoiceOrder, services/voice, 8 screen · harness flow-voice + FbVoice mock · docs.
DB: 061 additive (2 setting).
Test: unit 216/216 · int 262/262 (naya VOICE-01) · shared-types 69/69 · lint/tsc 0 error · E2E 12/12 · web voice 42/42 + page error 0 (320 + 1280 px) ·
harness voice 22/22, list 15/15, shelf 5/5, slots 6/6, rides-admin 5/5 · Kotlin compile OK · 724 API path 0 galat · flag OFF → button gayab (home, login, cart).
NAHI hua: asli phone ki Hindi awaaz + asli mic, APK (test me nakli awaaz/mic).
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: Features → "Spoken help" ON; naya APK phone par sun kar dekhna.
Baaki / agla kadam: P11d (bada order: shaadi / puja). Dhyan: button se kiye aam order me abhi `expected` nahi jaata (purana vyavhaar) — owner se poochhna.

## 2026-12-24 15:52 IST — P11b list bolkar/likh kar cart — website + app
Kya maanga gaya: "next" → P11b (grahak list bole ya likhe → jaanch screen → uske "haan" par hi cart).
Kya kiya (C167, A45): server parser (Hindi, Hinglish, English; aadha/sawa/dedh, kilo/gram/packet/darjan) · jaanch screen (badlo, hatao, ginti, "इनमें से कौन सा?") ·
ek saath cart me (`/cart/items/bulk`) · bolna phone/browser ke apne recognizer se · app me native `SpeechModule`.
Purani galti mili + theek: app me bina photo wali sabzi par apna chitra nahi, tokri dikhti thi (`ColourArt` produce icons nahi dekhta tha).
Files: api domain/list-parser.ts, modules/shopping, modules/cart · shared-types list-cart, api, features, settings · web ListShop, lib/speech, (public)/list, home ·
mobile ListShop, services/speech, SpeechModule.kt, SpeechPackage.kt, Icon, Home, stores · harness flow-list + FbSpeech mock · docs.
DB: 060 additive (2 setting).
Test: unit 216/216 · int 261/261 · shared-types 61/61 · api/web lint + mobile tsc + eslint 0 error · home JS 159.9 KB (hard 160) · E2E 12/12 · web list 17/17 (320 + 1280 px) ·
harness list 15/15, shelf 5/5, plans 10/10, slots 6/6, packs-customer, shops PASS · Kotlin `compileDebugKotlin` OK · flag OFF → API aur page 404, home link gayab · 724 API path 0 galat.
NAHI hua: asli mic / asli phone par bolna (test me nakli recognizer), APK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: staging par Features → list shopping ON; naya APK phone par, Hindi me bol kar dekhna.
Baaki / agla kadam: P11c (hands-free: bolkar guidance + COD order "हाँ").

## 2026-12-24 15:06 IST — P11a "आपके लिए" shelf — website + app + panel
Kya maanga gaya: "next" → P11a.
Kya kiya (C166, A44): raat ko har customer ke apne order se row; Home par categories se pehle (sirf login + flag); admin "For you row" (kitne customer, abhi banao,
tyohar ki list); account delete par row bhi delete.
Files: api modules/shelf, domain/shelf.ts, users.service · shared-types features/settings/api · web page.tsx, ShelfAdmin, admin/shelf, sections ns, nav ·
mobile Home, AdminShelf, StaffStack, Menu, settings, site i18n · harness flow-shelf · docs.
DB: 059 additive (3 table, 3 setting).
Test: unit 166/166 · int 259/259 · web lint OK, home JS 159.9 KB, home HTML 29.2 KB (row ke saath) · E2E 12/12 · web scratch 12/12 (360 px) · harness shelf customer 5/5, admin 5/5 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: staging par Features → "आपके लिए" ON → For you row → "Work it out now".
Baaki / agla kadam: P11b (list parser + bolkar/likh kar cart).

## 2026-12-24 14:45 IST — P9 + P10 ki tester jaanch: 20 galtiyan mili aur theek (C165, A71)
Kya maanga gaya: "tester bankar khud test karo, bina galti, phir aage badho".
**Sudhaar (purani entries):** P9e/P10a/P10b/P10c ke samay galat the (01:35, 10:30, 13:10, 15:20 — asal me us se pehle likhe gaye). P10c me "in-app call"
likha tha par tab call ka test hi nahi chala tha; aaj do browser me sach me joda. P10b ki "ghanti" app band hone par bajti hi nahi.
Mila + theek — paisa: double tap par do sawari/do baar paisa · doosra online bhugtan purani rakam mita deta (sawari, consultation) ya chup-chaap hamare paas
reh jaata (plan, order) · zyada aaya paisa cancel par dobara wapas.
Sawari: ek rider do sawari · apni hi booking lena · vyast rider ginti me · switch band karte hi chalti sawari gayab · gaon ka id bhej kar door se pickup.
Ghanti: ride_offer native me nahi, aur ride/worker/DUKAAN ki push chup channel par (app band ho to ring nahi) · website rider board bina awaaz.
Worker: slot riders se gine jaate · cancel booking slot ghere rehti · ek worker ek samay do kaam.
App: "सूचनाएं" hamesha khaali (galat API address) · notification tap se screen nahi khulti. Website: admin Coupons NaN% + on/off band · supervisor sawari pages 500
crash · Delivery board React #418 · server UTC samay · offline sandesh saaf nahi · product card prefetch (home scroll 336 → 211 KB). Report: naam badla product do line.
Naya: `tools/check-api-paths.py` (710 call × 411 route), harness flow-notify, setting `ride_pickup_village_km`.
DB: 058 additive (1 table, 1 setting).
Test: API lint 0 error · unit 162/162 · int 256/256 · shared-types 61/61 · web lint OK, home JS 159.9 KB (hard 160) · E2E mobile 12/12 · 265 page visits
(8 role, 360 + 1280) crash 0, sideways scroll 0 · do browser live sawari (ghanti 0.2 s, call dono taraf connected) 17/17 · app harness 43 flows pass + partner flow bina error chala (usme koi check likha hi nahi) · mobile tsc + eslint OK.
Nahi hua: asli phone/APK (ghanti channel, call, background jagah), asli Cashfree, staging.
Kahan hai: pushed v2-p2. Staging/live: owner.
Baaki / agla kadam: P11a smart shelf (`docs/design/P11.md` likha gaya).

## 2026-12-24 15:20 IST — P10c sawari ke dauran: live jagah, chat/call, SOS — P10 poora
Kya maanga gaya: "next" → P10c.
Kya kiya (C164, A70): rider ki jagah sirf sawari chalte waqt (A19 wala filter, exact value, breadcrumbs) → customer ko "राइडर कहाँ हैं" (minute
purani, pikup se doori, naksha, 90 s se purani grey); rider ↔ customer chat + in-app call sirf us sawari ke dauran (kind RIDE); SOS (customer ya rider,
note + jagah) → customer care + rides.verify ko turant alert, admin "Ride SOS" page, handled + audit, 112 ki saaf line. Website + app dono.
Seema: app me jagah tabhi jaati hai jab "सवारी" screen khuli ho (foreground) — background baad me.
Files: api migration 057, rides.service/module, chat.service/controller, tracking gateway, tests RD-05..07 · shared-types api · web RideDetail,
RiderRides, RideSos, RideSosAdmin, admin/supervisor ride-sos pages, Rides banner, nav, OpenOrderChat, i18n · mobile RideDetail, Rides, RideSos,
AdminRideSos, stack/menu, i18n · harness ride-book/ride-rider extended · docs.
DB: 057 additive (4 column, 2 table, 1 column).
Test: API lint 0 error · unit 161/161 · int 244/244 (RD-05..07) · shared-types 61/61 · web lint OK, home JS 159.8 KB (hard 160) · web E2E mobile 12/12 ·
web scratch (booking → rider ki jagah exact DB me → customer ko live → chat khula → SOS → poori sawari → admin SOS handled) 27/27, console 0 ·
harness customer 15/15, rider 11/11, admin 5/5 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: P10 ab staging par test ke liye taiyar (Legal check → Features "सवारी" → Settings → सवारी). Riders ko batana: sawari ke dauran "सवारी" screen khuli rakhein.
Baaki / agla kadam: P11 (smart shelf, voice shopping, photo-to-cart, bulk order) — pehle design note · ya pehle staging par P9/P10 ki jaanch.

## 2026-12-24 13:10 IST — P10b sawari ki booking — website + app
Kya maanga gaya: "Next" → P10b.
Kya kiya (C163, A69): kiraya ka quote (sadak / seedhi × 1.3, km round nahi, upar ke rupaye tak) → booking (fix kiraya, pehle paisa — wallet ya
Cashfree RD-) → sirf taiyar-gaadi wale khaali riders ko ghanti → pehla jeete → "पहुँच गया" → 4 ank ka code → shuru → poori → kamai wallet me;
rider shuru se pehle wapas de sakta hai; customer cancel (fee sirf rider lene ke baad, rider ko); 5 min me koi na le → admin escalation
(ek baar, chart me), admin rider de ya poora paisa lautaye. Koi rider ड्यूटी par na ho to booking hi nahi. Website: /sawari, /mera/rides,
/delivery/rides, /admin/rides; app: RideBook, RideDetail, MyRides, rider Rides, AdminRides.
Files: api migration 056, rides.service + rides.module, ride-vehicles.service (readyRiders), escalations (RIDE sweep), tracking gateway events,
tests rides.spec + helper baseline · shared-types api/features/settings-registry · web 9 naye page/component + SiteBand/mera/layout/pay pages/i18n ·
mobile 5 screens + gateway/stacks/menu/Home/Profile/settings/i18n · harness 3 flows · docs.
DB: 056 additive (2 table, 7 setting).
Test: API lint 0 error · unit 161/161 · int 241/241 (RD-01..04) · shared-types 61/61 · web lint OK, home JS 159.8 KB (hard 160) · web E2E mobile 12/12 ·
web scratch (360 px: home link, saved pickup, map drop, kiraya, wallet booking, rider ne liya, पहुँच गया, galat code mana, sahi code, poori,
customer har step dekhta, admin list) 16/16 functional + rider kamai DB se ₹20 sahi · harness customer 11/11, rider 8/8, admin 5/5 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: chalu karne ke liye Legal check + Features "सवारी" + Settings → सवारी me rate/switch (pehle staging par).
Baaki / agla kadam: P10c — sawari par live location (customer rider ko dekhe), rider ↔ customer chat/call sirf sawari ke dauran, SOS, admin chart.

## 2026-12-24 10:30 IST — P10 design + P10a sawari gaadi, kaagaz, kanooni jaanch
Kya maanga gaya: "next" → P10. Pehle design note (`docs/design/P10.md`), owner ke 4 jawab (C161): bike + auto + taxi, kiraya booking par fix,
drop kahin bhi (max km), commission admin tay kare / khaali 0%.
Kya kiya (C162, A68): rider apni sawari gaadi + kaagaz daalta hai (private files, expiry); `rides.verify` jaanchta hai; server "taiyar" batata hai
(manzoor + zaroori kaagaz theek + tareekh baaki); roz expiry yaad; owner ka kanooni jaanch record — bina iske `rides` switch on nahi hota
(settings me generic enable guard). Website + app (rider + admin), Hindi/English rider, English admin.
Files: api migration 055, modules/rides (service + module), settings.service (enable guard), app.module, tests ride-vehicles.spec + unit/helper
counts · shared-types api/features/permissions/settings-registry + tests · web delivery/vehicles, admin+supervisor ride-vehicles, RideVehicles,
RideVehiclesAdmin, ns rideVehicles, layout nav · mobile RideVehicles, AdminRideVehicles, Dashboard, DeliveryStack, StaffStack, Menu, settings
store, i18n · harness flow-ride-vehicles(-admin).cjs · docs.
DB: 055 additive (3 table, 12 setting, 1 permission).
Test: API lint 0 error · unit 161/161 · int 237/237 (RV-01..03) · shared-types 61/61 · web lint OK, home JS 159.8 KB (hard 160) · web E2E mobile
12/12 · web scratch (owner record → switch, rider 360 px add + 3 kaagaz, admin accept/approve, "taiyar", h-scroll nahi) 15/15 functional ·
harness rider 9/9, admin 6/6 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: kuch nahi abhi (switch band). Chalu karne se pehle: Legal check record + Settings → Rides me rate/switch.
Baaki / agla kadam: P10b — quote (doori → fix kiraya) + book + pay + rider ko ghanti + pehla jeete + OTP se shuru + poora + cancel/refund + escalation.

## 2026-12-24 01:35 IST — P9e Dusre bazaar ka link — P9 poora
Kya maanga gaya: "Next" → P9e.
Kya kiya (C160, A67): switch `other_bazaar` (OFF) + owner-only https link + button text (hi/en); website patti me link → `/dusra-bazaar`
(bas redirect, band ho to 404, noindex, robots Disallow, sitemap nahi); app Home par chip jo link phone ke browser me kholta hai.
Ek shared jaanch `otherBazaarLink` (http/javascript:/user@/bina dot wala host → nahi).
Files: api migration 054, test other-bazaar.spec, test helper baseline · shared-types features + settings-registry + test · web dusra-bazaar page,
SiteBand, (public)/layout, robots · mobile settings store, Home · harness flow-other-bazaar.cjs · docs.
DB: 054 additive (4 setting rows).
Test: API lint 0 error · unit 161/161 · int 234/234 · shared-types 61/61 · web lint OK, home JS 159.8 KB (hard 160) · web E2E mobile 12/12 ·
curl: band → 404, chalu → 307 link par · web 360 px link dikha, h-scroll nahi, console 0 · harness other-bazaar 4/4 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: chalu karna ho to Settings → Brand me link + Features me switch (staging par pehle).
Baaki / agla kadam: P9 ke saare slice ho gaye → P10 bike & taxi (legal record + flag) · APK par P9d video test · home JS budget.

## 2026-12-24 01:15 IST — P9d-3 Parāmarsh video call + parchi — API, website, app
Kya maanga gaya: "next" → P9d-3.
Kya kiya (C159, A66): mareez aur doctor ke beech in-app **video call** (samay se 10 min pehle se slot ke 30 min baad tak, dono online, 10 min server kaatta,
recording nahi) — website aur app dono, ek-doosre ko (app ↔ website bhi); doctor ki **parchi** (bimari, dawa, jaanch, salah, follow-up; Schedule X/NDPS
pushti; 24 ghante tak sudhaar, har badlav version + audit) — sirf mareez + wahi doctor dekhein, website par print/PDF.
Saath me: website Permissions-Policy camera=(self) (warna camera block); Android CAMERA permission (zaroori nahi install ke liye); call layer ki do purani
race theek (offer camera se pehle / offer peer se pehle — audio call par bhi); call layer ab tap ko yaad rakhta hai jab tak lazy load ho; video screen portal
me (cart bar ke neeche na dabe).
Files: api migration 053, chat/call.service, doctors/consultations.service + doctors.module, tests consult-video.spec · shared-types api + call/peer +
settings-registry · web CallLayer, call-bus, ns call/consult/doctorPanel, ConsultDetail, DoctorWork, DoctorPanel, parchi page, layout, next.config ·
mobile CallOverlay, callBus, i18n call/consult/doctor, Consultation, doctor/DoctorWork, AndroidManifest · harness lib (camera), mocks/webrtc RTCView,
flow-consult-video.cjs, flow-consult.cjs (number + clean-up) · docs.
DB: 053 additive (ENUM ke ant me CONSULT, 1 column, 1 table, 4 setting).
Test: API lint 0 error · unit 161/161 · int 232/232 · shared-types 58/58 · web lint OK, home JS 159.8 KB (hard 160 — bahut kareeb) · web E2E mobile 12/12 ·
web scratch video (360, asli WebRTC, fake camera; dono taraf picture, countdown, kaatna, parchi, admin 404) 11/11 do baar · harness consult-video
(app ↔ website video) 7/7, consult 7/7, call (purani audio) 11/11, doctor 10/10 · mobile tsc + eslint OK. **Asli phone par video (APK) abhi nahi chali.**
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: (1) Play Console Data safety me camera (call ke dauran, record nahi). (2) staging par TURN chal raha ho to do phone (alag network) se
video parāmarsh test. (3) `/doctor-panel` naam par haan/na.
Baaki / agla kadam: APK par video + ghanti test · P9e dusra bazaar (flag + redirect) · home JS budget (159.8/160) par dhyaan.

## 2026-12-24 02:00 IST — P9d-2 Doctor ke slot + mareez ki booking (paisa pehle) — API, website, app
Kya maanga gaya: "Next" → P9d-2 (P9d-1 ke baad).
Kya kiya (C158, A65): doctor ke slot (14 din, panel se lambai); mareez: doctor → khaali samay → naam/umar/takleef → sahmati (TPG 2020) →
poori fees pehle (wallet turant / Cashfree `DC-…` — slot 15 min ruka, na aaye to khula); der se/kam paisa → poora wallet me; doctor "परामर्श पूरा हुआ"
→ hissa (fees − commission) wallet + payout list; mareez 2 ghante pehle tak radd, doctor/admin kabhi bhi (wajah) → poora paisa wallet;
slot ke 2 ghante baad bhi khula → admin ko alert (faisla admin ka). Website: /doctors, /doctors/[id], /mera/consultations, doctor panel me
slot + parāmarsh, admin "Doctor consultations". App: wahi sab. Notification aur admin list me takleef nahi.
Files: api migration 052, doctors/consultations.service + doctors.module, payouts.service, test consultations.spec · shared-types settings-registry ·
web doctors pages, ConsultBook, ConsultDetail, mera consultations pages, DoctorWork, doctor-panel page, ConsultsAdmin + page, CategoryView + [slug],
mera page, layout nav, sitemap, pay/s + pay/done, ns consult/doctorPanel/partner · mobile Doctors, DoctorBook, Consultation, MyConsultations,
CustomerTabs, Profile, Categories, doctor/DoctorWork, doctor Profile, AdminConsultations, StaffStack, Menu, gateway, settings store, i18n consult/doctor ·
harness flow-consult.cjs · docs.
DB: 052 additive (3 table, 4 setting).
Test: API lint 0 error · unit 161/161 · int 230/230 · shared-types 58/58 · web lint OK, home JS 159.7 KB · web E2E mobile 12/12 ·
web scratch consult (360 patient + doctor, 1280 admin; sandbox data baad me wapas) 9/9 · harness consult 7/7, doctor 10/10, worker 11/11 ·
mobile tsc + eslint OK. Online (Cashfree) path sirf integration test me (sandbox me keys nahi): poora / kam / der se / dobara webhook.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: staging par flags on karke ek test doctor ke slot banayein aur test mareez se wallet + online (Cashfree test mode) booking dekhein.
Baaki / agla kadam: P9d-3 video call (TURN + 10 min limit) + parchi (private, signed URL) · P9e dusra bazaar.

## 2026-12-24 00:30 IST — P9d-1 Doctor judna (registration + apni fees) — API, website, app
Kya maanga gaya: "Next" → P9d; owner jawab (22 Dec): doctor ki fees registration par, baad me doctor aur admin dono badal sakein; commission admin tay kare, warna 0 %.
Kya kiya (C157, A64): role DOCTOR; "Doctor consultation" wali category par "डॉक्टर के रूप में जुड़ें" → council reg. no., degree, specialty, fees;
manzoori sirf "Verify doctors" (doctors.verify) se; doctor panel (fees + wajah, aaj uplabdh, bhasha, parichay, fees ka itihaas) website `/doctor-panel` + app;
admin "Doctors" (fees badlo wajah ke saath — doctor ko suchna; chhupao/dikhao; itihaas); commission + adhiktam fees panel se; flags doctor/doctor_app/pharmacy_app.
Takraav: MASTER ka `/doctor` ek live category page hai → panel `/doctor-panel` (C157, owner dekh lein).
Files: api migration 051, modules/doctors, partners (schema/service), catalog (service/controller/admin), app.module, tests doctors.spec + business.spec ·
shared-types enums/features/permissions/settings-registry/api + tests · web DoctorPanel, doctor-panel page, DoctorsAdmin + page, PartnerApply, mera/partner page,
CategoryView + [slug] page, PartnersAdmin, CategoriesAdmin, layout nav, session, robots, ns doctorPanel/partner · mobile Profile (doctor), DoctorStack,
RoleNavigator, PartnerApply, Categories, AdminDoctors, AdminPartners, AdminCategories, StaffStack, Menu, settings store, i18n doctor/site/siteEn · harness flow-doctor.cjs · docs.
DB: 051 additive (ENUM ke ant me DOCTOR, 6 column, 1 column, 2 table, 5 setting, 1 permission).
Test: API lint 0 error · unit 161/161 · int 228/228 · shared-types 58/58 · web lint OK, home JS 159.7 KB · web E2E mobile 12/12 · web scratch doctor
(360 apply + panel, 1280 admin; sandbox data baad me wapas) 11/12 — 1 console error sirf sandbox ka (http par production CSP `upgrade-insecure-requests`
client navigation ko https bana deta hai; staging https par nahi hoga) · harness doctor 10/10, seller-apply 8/8, worker 11/11 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: (1) `/doctor-panel` naam theek hai ya category slug badal kar `/doctor` chahiye — batayein. (2) staging par flags on karke ek test doctor.
Baaki / agla kadam: P9d-2 doctor ke slot + mareez booking (consent, poora paisa pehle, commission) · P9d-3 video call + parchi.

## 2026-12-23 23:40 IST — P9c-2 Worker booking (mazdoor/karigar) — API, website, app
Kya maanga gaya: "Next" → P9c-2; owner jawab (22 Dec): accept na ho to escalation admin ko; worker commission admin tay kare, warna 0 %.
Kya kiya (C156, A63): SERVICE category par "Worker booking" — paisa pehle (COD nahi), hunar wale available workers ko ghanti, pehla
"यह काम लूँ" jeete (row lock), shuru → grahak ka code → poora → kamai wallet + payout list; "नहीं कर पाऊँगा" → wapas + admin alert;
samay me koi na le → admin alert + escalation (auto-refund nahi). Worker panel website `/worker` + app; admin category toggle (web + app).
Purana bug theek: DATE column se "Wed Feb 10" (service date, reschedule cutoff kabhi lagta hi nahi tha) → `dateOnly()`.
Files: api migration 050, modules/workers, quote/delivery/payouts/escalations/tracking.gateway, services/orders-query/cart (date), time.ts,
tests workers.spec + misc.spec · shared-types settings-registry · web WorkerPanel + /worker page, lib/bell, CategoriesAdmin, ns workerPanel ·
mobile screens/worker/Jobs, WorkerStack, RoleNavigator, AdminCategories, i18n/worker, FbMessagingService.kt · harness flow-worker.cjs · docs.
DB: 050 additive (2 column, 2 table, 2 setting).
Test: API lint 0 error · unit 161/161 · int 226/226 · shared-types 58/58 · web lint OK, home JS 159.7 KB · web E2E mobile 12/12 ·
web scratch worker 360 (sandbox data, baad me wapas) PASS · harness worker 11/11, seller-items 9/9, seller 14/14, rider-lang 6/6 · mobile tsc + eslint OK.
APK par ghanti (native `worker_offer`) abhi device par nahi chali — agle APK test me.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: staging par ek SERVICE category "Worker booking" karke ek test worker se chala kar dekhein.
Baaki / agla kadam: admin "Workers" list screen (API taiyaar `/admin/workers`) · P9d doctor consultation (fee + commission).

## 2026-12-23 20:00 IST — P9c-1 Escalation ka record + chart — API, website, app
Kya maanga gaya: "Next" → P9c; owner jawab (22 Dec): accept na ho to admin ko escalation + uska data aur chart.
Kya kiya (C155): `escalations` record (ek intezaar = ek row, kitni der ruka, kab/kaise sulha); order-rider aur dukaan-packing escalation
ab likhe jaate hain, claim/assign/start par band, minute sweep baaki band karta hai; admin/supervisor "Escalations" — din-wise stacked
chart, totals, wajahein, khule list (website + app).
Files: api migration 049, modules/escalations, alerts.service, seller.service, app.module, tests seller.spec + delivery-pool.spec · web
EscalationChart, EscalationsBoard, admin + supervisor pages, nav · mobile AdminEscalations, StaffStack, Menu · harness flow-escalations.cjs · docs.
DB: 049 additive (1 table).
Test: API lint 0 error · unit 160/160 · int 224/224 · web lint OK, home JS 159.7 KB · web scratch 1280 + 360 (sandbox data, baad me hataya) PASS ·
harness escalations 5/5, rates 6/6 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Baaki / agla kadam: P9c-2 worker booking (WORKER_ACCEPT isi record me).

## 2026-12-22 23:15 IST — P9b-2 School / coaching listing — API, website, app
Kya maanga gaya: P9b ka baaki hissa (MASTER §6 "School/Coaching (listing)").
Kya kiya (C154): flag `schools` (OFF); login wala koi bhi school/coaching bheje → admin jaanch (approve/refuse/take down + wajah +
notification + audit) → public list + page (JSON-LD, telephone nahi), footer link, sitemap; phone number jaisa text server mana karta hai;
"पूछताछ करें" = customer care chat me sawaal pehle se likha. App: Home chip, list/detail/add, staff screen.
Files: api migration 048, modules/listings, app.module, test listings.spec · shared-types features + api types · web school pages, SchoolForm,
ListingsAdmin + page, nav, help page + ChatThread, SiteBand + layout, sitemap, robots, ns schools/shops · mobile Schools/School/SchoolAdd,
AdminListings, Help, ChatThreadView, Home, CustomerTabs, linking, StaffStack, Menu, settings store, i18n schools · harness flow-schools.cjs · docs.
DB: 048 additive (1 table, 1 flag OFF).
Test: API lint 0 error · unit 160/160 · int 222/222 (listings 2/2 naya) · shared-types 58/58 · web lint OK, home JS 159.7 KB, HTML 27.3 KB ·
web E2E mobile 12/12 · web scratch (360 + 1280): phone mana, bhejna, admin approve, public list/page, no phone, JSON-LD, pooछताछ chat me
sawaal, sitemap — PASS · harness schools customer 6/6, admin 3/3 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: deploy ke baad Features me "स्कूल और कोचिंग" chalu karna (jab chahein).
Baaki / agla kadam: P9c worker booking + escalation record/chart (C152).

## 2026-12-22 21:30 IST — P9b-1 Dukaan khud saaman list kare + har category par "दुकान जोड़ें" — API, website, app
Kya maanga gaya: "next" → P9b (building material + school/coaching). Is slice me building material wala hissa; school/coaching P9b-2.
Kya kiya (C153): category page (web + app, saaman wali) par "इस श्रेणी में दुकान जोड़ें" → aavedan me shreni; seller panel "मेरा सामान":
catalog khoj → apna dam/stock/COD → admin manzoori (A35), dam badla to dobara manzoori; "नया सामान जोड़ने का अनुरोध" → admin Sellers page par
Added/Refuse; har faisle par dukaan ko notification. Building material ke liye naya flag nahi (live category). App `Input` ab screen-reader label deta hai.
Files: api migration 047, seller-catalog.service, seller.controller, product-requests.controller, seller.module, sellers-admin.service (notify),
catalog.module (export), partners schemas/service, test seller-listing.spec · web SellerItems, SellerPanel, seller page, ProductRequestsAdmin,
admin sellers page, CategoryView, [slug] page, PartnerApply, mera/partner page, PartnersAdmin, ns sellerItems/partner/shopPanel · mobile
SellerItems, seller Orders, Categories, PartnerApply, AdminSellers, AdminPartners, Input, i18n sellerItems/shop/site/siteEn, CustomerTabs ·
harness flow-seller-items.cjs · docs.
DB: 047 additive (1 column, 1 table). Live data nahi chheda.
Test: API lint 0 error · unit 160/160 · int 220/220 (seller-listing 3/3 naya) · shared-types 58/58 · web lint OK, home JS 159.7 KB, HTML 27.3 KB ·
web scratch: category button → aavedan par shreni, seller "मेरा सामान" offer (PENDING, COD off) + anurodh, admin "Added" + dukaan ko notification — PASS ·
harness seller-items 9/9, seller 14/14, seller-apply 8/8, invite 7/7, refer 6/6, payouts 7/7 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: deploy ke baad building material category ka COD panel se band karna (agar chahiye).
Baaki / agla kadam: P9b-2 school/coaching listing.

## 2026-12-22 19:30 IST — P9a Rate boards (खेती, मंडी, सोना-चाँदी) — API, website, app
Kya maanga gaya: P9 ke 4 sawaalon ke jawab + "Next" → P9a.
Kya kiya (C152): owner ke jawab register + design note me (rates admin+supervisor; accept na ho to admin escalation + chart — P9c;
doctor fee registration par, baad me edit + admin edit; commission admin tay kare, khaali 0%). P9a: teen rate board, har ek flag (OFF),
staff ek screen par bhav bharein (sirf badle hue save, history + audit), item hide/show, public `/bhav/<slug>` (0 JS), footer link,
sitemap; app me Home chip + board screen, staff Menu "Today's rates".
Files: api migration 046, modules/rates (service + module), app.module, test rates.spec + helpers/db (rate_boards seed rakho),
permission tests (39, supervisor 19) · shared-types permissions, features, api types · web bhav/[slug], RatesAdmin, admin + supervisor
rates pages, nav, SiteBand + public layout, sitemap, ns/rates, ns/shops · mobile RateBoard, AdminRates, Home, CustomerTabs, linking,
StaffStack, Menu, i18n/rates · harness flow-rates.cjs · docs.
DB: 046 additive (3 nayi table, 3 flag OFF, 1 permission). Live data nahi chheda.
Test: API lint 0 error · unit 160/160 · int 217/217 (rates 2/2 naya) · shared-types 58/58 · web lint OK, home JS 159.7 KB, HTML 27.3 KB ·
web scratch (360 + 1280): admin add/save/validation, audit, public board, band board 404, canonical, footer link, sitemap — PASS ·
harness rates admin 6/6, customer 5/5 · mobile tsc + eslint OK.
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: deploy ke baad Admin → Today's rates me item + bhav bharna, phir Features me board chalu karna.
Baaki / agla kadam: P9b building material + school/coaching listing.

## 2026-12-22 17:45 IST — P8c Refer & earn app tak + ₹10 + wallet seedha shopping me — API, website, app
Kya maanga gaya: app me Play install referrer + `/r/` link se seedha app; ₹10 referrer ke account me automatic; usse shopping; web + app dono sahi.
Kya kiya (C151): `referral_reward` ₹50 → ₹10 (migration 045, sirf purana default ho to); inaam pehle jaisa DELIVERED par wallet me apne-aap;
checkout par wallet balance > 0 ho to "वॉलेट से भुगतान" pehle se ON (web + app). Android par `/r/CODE` → `/invite/CODE` (Play link me ref);
app: native `InstallReferrer` module (Google free library) + App Links (`assetlinks.json` panel setting `android_cert_sha256`, sirf dukaan ke path)
+ `services/invite.ts` → OTP screen me dost ka code apne-aap (source LINK/INSTALL/CODE). Wallet switch par accessibility label.
Files: api migration 045, auth schema/service (INSTALL), referral-funnel.spec · shared-types registry (`android_cert_sha256`) · web next.config
rewrite, api/assetlinks route, r/[code] route, invite/[code] page, ns/invite, robots, Checkout · mobile InstallReferrerModule.kt +
Package.kt, MainApplication, build.gradle, AndroidManifest (path list), App.tsx, services/invite.ts, services/auth.ts, store/auth.tsx,
Otp.tsx, Checkout.tsx, i18n · harness lib.cjs (path), flow-invite.cjs (naya), flow-gateway.cjs (wallet default).
DB: 045 — ek setting INSERT IGNORE + `referral_reward` value 50.00 → 10.00 (owner ka kaha hua). Koi schema badlav nahi.
Test: API lint 0 error · unit 160/160 · int 215/215 · web lint+tsc OK, jsGzip 159.7 KB · `/.well-known/assetlinks.json` khaali → `[]`, bhara → statement ·
Android UA `/r/CODE` → 302 `/invite/CODE`, desktop → home + cookie · invite page noindex + Play referrer · harness invite 7/7, refer 6/6, returns 6/6 ·
gateway: wallet default ✓, online option ✗ (sandbox me Cashfree test keys khaali — purani shart, is badlav se nahi) · Kotlin compile + **release APK build
OK** (120.2 MB, InstallReferrer classes andar). Phone/emulator par install referrer aur App Link **test nahi hua** (Play install + asli domain chahiye).
Kahan hai: pushed v2-p2. Staging/live: owner.
Owner ko karna hai: git pull; staging deploy; Play Console se app signing SHA-256 → panel `android_cert_sha256`; production deploy (approval) ke baad
App Link chalega; APK phone par test.
Baaki / agla kadam: P9 verticals — pehle design note.

## 2026-12-22 09:00 IST — P8b Refer & earn funnel — API, website, app
Kya maanga gaya: "Nest" (next) → P8b refer & earn (₹10, traceable).
Kya kiya (C150): `/r/CODE` invite link (open gina jaata, code cookie me, login form me apne-aap); signup → pehla order → delivered →
inaam/flag/reject har kadam darj; customer ka "दोस्तों को बुलाएँ" page (web + app, WhatsApp/share); Admin → Refer & earn funnel +
list + flagged approve/reject (web + app).
Files: api migration 044 + referrals service/module (open, mine, funnel, list, reject, events) + auth (source, SIGNUP event) ·
shared-types (MyReferrals, ReferralFunnel, ReferralRow) · web app/r/[code]/route.ts, LoginForm, ReferPanel + /mera/refer, mera card
link, admin/ReferralsAdmin + page + nav, ns/refer, robots (/r/ disallow) · mobile Refer screen + CustomerTabs + Profile card,
AdminReferrals + StaffStack + Menu, i18n/refer · harness flow-refer.cjs.
DB: 044 additive (nayi table `referral_events` + referrals me NULL-able column). `referral_reward` value nahi chheda.
Test: API lint 0 error · unit 160/160 · int 214/214 (referral-funnel 2/2 naya) · harness refer 6/6 · web: invite link → cookie →
login me code, refer page, admin funnel — 10/10 · web E2E mobile 12/12 · home JS 159.7 KB.
Kahan hai: pushed v2-p2. Staging: owner vps-build + vps-deploy.
Owner ko karna hai: deploy; Settings me `referral_reward` ₹10 karna (abhi ₹50) agar ₹10 chahiye; staging par apna link kholkar dekhna.
Baaki / agla kadam: app install referrer + `/r/` deep link (APK ke saath); P9 verticals.

## 2026-12-22 07:30 IST — P8a returns / damage — API, website, app
Kya maanga gaya: "next" → P8: returns/damage + 3 min window (refer & earn agla hissa P8b).
Kya kiya (C149): rider darwaze par item-wise saaman wapas (bill apne-aap kam); delivery ke baad 3 min me photo ke saath shikayat;
Admin → Complaints (web + app): photo, items, refund wallet me ya reject. Dukaan ke ledger me hissa ghatta hai.
Fix: dukaan ki SALE line ab `final_line_total` se (pehle wapas kiya maal bhi gina jaata).
Files: api migration 043 + modules/complaints/* + orders/adjustment.service (door mode) + delivery service/controller (return-items,
items me itemId) + payouts recordSales fix + app.module · shared-types (ComplaintView, ComplaintWindow, ReturnReason), registry ·
web ComplaintBox, delivery/DoorReturn, admin/ComplaintsAdmin + page + nav, ns/complaint, order page · mobile ComplaintBox, DoorReturn,
AdminComplaints + StaffStack + Menu, i18n/complaint, store/settings (complaintPolicy), OrderTracking, delivery/OrderDetail · harness
flow-returns.cjs (rider + customer), run-flows rider phone.
DB: 043 additive (2 nayi table + 4 setting).
Test: API lint 0 error · unit 160/160 · int 212/212 (returns 3/3 naya) · harness returns rider 5/5, customer 6/6 · web: rider darwaza
wapsi, customer shikayat (photo), admin queue + photo + refund — console 0, h-scroll 0 · home JS 159.7 KB.
Kahan hai: pushed v2-p2. Staging: owner vps-build + vps-deploy.
Owner ko karna hai: deploy; staging par ek COD order → rider darwaze par 1 saaman wapas → OTP → 3 min me shikayat → Admin → Complaints.
Baaki / agla kadam: P8b refer & earn funnel (₹10, /r/{code}, dashboard). Replacement order (shikayat par naya order) baad me.

## 2026-12-22 06:00 IST — P7c-2 KYC dastavez upload — API, website, app
Kya maanga gaya: "next" → P7c-2: KYC documents ki photo upload.
Kya kiya (C148): aavedak/dukaan photo ya PDF bhej sake (website), photo (app); private + re-encode + 10 min ka viewer-bound link +
audit; admin aavedan/dukaan par "Documents" → dekho, Accept / Reject (karan). Aadhaar card ki photo nahi li jaati.
Files: api migration 042 + partners/kyc-documents.service.ts + kyc-documents.controller.ts + partners.module/service · shared-types
KycDocument · web KycDocs, admin/AdminKycDocs, PartnerApply, PartnersAdmin, SellersAdmin, SellerPanel, BFF binary headers, ns/shopKyc ·
mobile components/KycDocs, services/filePart(.web), i18n/shopKyc, PartnerApply, seller/Orders · harness mocks/image-picker, vite alias,
flow-seller-apply.
DB: 042 additive (nayi table `kyc_documents`).
Test: API lint 0 error · unit 160/160 · int 209/209 (kyc-documents 2/2 naya) · harness seller-apply 8/8, seller 14/14 · web E2E mobile
12/12 · web docs check 10/10 (dusre ke link par 401, attachment + nosniff, admin accept, audit) · home JS 159.7 KB.
Kahan hai: pushed v2-p2. Staging: owner vps-build + vps-deploy.
Owner ko karna hai: deploy. App me photo picker (react-native-image-picker, pehle se package me) — agla APK build zaroori, phone par
ek baar photo bhej kar dekhna.
Baaki / agla kadam: P8 returns/damage (3 min window) + refer & earn.

## 2026-12-22 04:30 IST — P7c dukaan ka KYC + jagah + bank, login jodna — API, website, app
Kya maanga gaya: "Next, Work Faster" → P7c: seller registration/KYC + map pin + admin se login jodna.
Kya kiya (C147): seller aavedan me dukaan ka pata + naksha pin + bank (encrypted) + GST/FSSAI/Aadhaar-last-4; approve par dukaan
apne-aap banti (ya bina-login dukaan se judti); Admin → Sellers me "Link login" / "Remove login"; payouts me bank IFSC + ••last4,
"Show full account" (audit); dukaan panel ke हिसाब tab me "दुकान की जगह" badalna.
Files: api migration 041 + secretbox (sealBank/openBank) + partners schemas/service/controller (SellerOwnerController) + seller
setPin + payouts bank + sellers-admin list · shared-types api.ts · web ShopPinField, PartnerApply, PartnersAdmin, SellersAdmin,
PayoutsBoard, SellerPanel, ns/shopKyc, ns/staff, gps.ts · mobile ShopPinField, i18n/shopKyc, PartnerApply, AdminPartners,
AdminSellers, AdminPayouts, seller/Orders, services/pin · harness flow-seller-apply.cjs.
DB: 041 additive — partner_applications + sellers me naye NULL-able column. Koi setting/purana column nahi badla.
Test: API lint 0 error · unit 160/160 · int 207/207 (seller-kyc 3/3 naya, partners body me KYC) · harness seller-apply 6/6, seller 14/14,
payouts 7/7 · web admin partners/sellers 360 (console 0, KYC masked, pura khata kabhi nahi) · home JS 159.7 KB (hard 160).
Kahan hai: pushed v2-p2. Staging: owner vps-build + vps-deploy.
Owner ko karna hai: deploy; staging par ek test seller aavedan → approve → us number se login → "दुकान पैनल". Chahein to VPS `.env`
me `BANK_ENC_KEY` (lambi random) daal sakte hain — tab se naye bank khate usi chaabi se band honge (purane bhi khulte rahenge).
Baaki / agla kadam: KYC documents (photo) upload (private, signed URL) P7c-2; rider/worker registration ki jaanch; P8 returns + refer.

## 2026-12-20 17:30 IST — P7b saathiyon ka hisaab + "भेज दिया" — API, website, app
Kya maanga gaya: "Next, Work Faster" → P7b: commission + payout ledger + 24/48 h alert + "भेज दिया".
Kya kiya (C146): order deliver hote hi dukaan ki bikri (commission kaat kar) hisaab me; rider ki kamai wallet se. Admin → "Partner
payouts": kise kitna, kab se (24 h peela, 48 h laal + push), "I have paid this" → UTR/tareekh → darj, saathi ko sandesh. Dukaan ko
apne panel me "हिसाब" (bikri, commission, bheja gaya, UTR). Login page ka "सीधे हमें कॉल करें" hataya → "कस्टमर केयर से चैट या कॉल" (C144).
Files: api migration 040 + modules/payouts/* + seller.service (due) + app.module · shared-types api.ts, permissions.ts
(+payouts.manage), settings-registry · web admin/payouts page + PayoutsBoard, SellerPanel हिसाब tab, nav · mobile
screens/staff/AdminPayouts.tsx, StaffStack, Menu, seller/Orders हिसाब tab, i18n/shop.ts · harness flow-payouts.cjs, flow-seller.cjs.
DB: 040 additive — 2 nayi table (`seller_ledger`, `payouts`), 2 setting, 1 permission. Purana kuch nahi badla.
Test: API lint 0 error · unit 160/160 · int 204/204 (payouts 3/3 naya) · shared-types 58/58 · harness seller 14/14, payouts 7/7 ·
web /admin/payouts 360 + 1280 (console 0, h-scroll 0) · home JS 159.7 KB (hard 160) · app tsc/eslint ✅.
Kahan hai: pushed v2-p2. Staging: owner vps-build + vps-deploy.
Owner ko karna hai: deploy; staging par Admin → Partner payouts kholna.
Baaki / agla kadam: P7c — dukaan registration/KYC + admin se dukaan ko login phone jodna + map pin.

## 2026-12-20 16:30 IST — P7a dukaan ka panel + order ghanti — API, website, app
Kya maanga gaya: "Next, Work Faster" → P7: seller dashboard aur dukaandar ki order ghanti.
Kya kiya (C145): order me login wali dukaan ka saaman ho to us dukaan ka hissa pehle pack hota hai — rider pool me tabhi jab
dukaan "पिकअप के लिए तैयार" dabaye. Dukaan ko ghanti + 20 min (panel se) me shuru na kare to customer care ko alert.
API `modules/seller` (home, orders open/done, start, ready, escalate cron, cancel hook); pool/claim/pool-alert me packing wale order bahar.
Website `/seller` (ghanti chalu button, live, Hindi default); login ke baad dukaan wale ko "दुकान पैनल" chunav. App: SELLER ko
"दुकान पैनल / ग्राहक" chunav → SellerNavigator (Orders screen, vibrate), Android push `seller_order` tez ghanti.
Files: api migration 039 + modules/seller/* + delivery.service/module + order-events + tracking.gateway · shared-types api.ts +
settings-registry · web components/seller/SellerPanel.tsx, app/(app)/seller/page.tsx, ns/shopPanel.ts, LoginForm, login/page, shell ·
mobile screens/seller/Orders.tsx, navigation/SellerStack.tsx + RoleNavigator, i18n/shop.ts, FbMessagingService.kt · harness flow-seller.cjs
DB: 039 additive (nayi table `order_seller_tasks` + setting `seller_accept_minutes`), koi purana column nahi badla.
Test: API lint 0 error · unit 160/160 · int 201/201 (seller 3/3 naya) · harness seller 12/12 · web /seller 360 + 1280 (console 0,
h-scroll 0) · home JS 159.7 KB (hard 160).
Kahan hai: sandbox commit → pushed v2-p2. Staging: owner vps-build + vps-deploy.
Owner ko karna hai: deploy; phir staging par ek dukaan banana (admin → Sellers, login phone jodna) — app/web me dukaan panel dekhna.
Baaki / agla kadam: admin se dukaan ko login phone jodna (abhi `sellers.user_id` sirf DB/KYC se — P7c), P7b commission + payout ledger.

## 2026-12-20 15:30 IST — P6c number hatana + staging par sab chalu
Kya maanga gaya: "ok done, Next". Staging: owner global admin wapas ✅, deploy fd554d7 ✅, Settings page khulta hai ✅.
Staging par maine (owner ki manzoori, sirf staging): TURN URL/STUN/tenant fbstaging, routing VALHALLA, customer care chat ON, voice call
ON, dukaan number + rider↔customer number OFF. TURN secret owner bharega. Customer care hub, call log, plans staging par khule ✅.
P6c (C144): API — WhatsApp number bhi phone switch ke saath; web ContactLinks + app ContactButtons me "कस्टमर केयर से चैट करें" pehle;
UPI ID par chetavni; 404 page ke contact button browser me lazy (warna har page ke saath aate the — home JS 160.1 → 159.7 KB).
Test: control-plane int 7/7 · shared-types 58/58 · app tsc/eslint ✅ · web E2E mobile 12/12, desktop 12/12 (taaza API par; bina
restart ke ek baar 3 fail — login ki in-memory seema, test ki baat) · 404 par contact button ✅
Owner ko karna hai: staging Integrations me TURN secret; phone par call test; phir live par switch.

## 2026-12-20 14:00 IST — staging Settings 403: owner ka global admin staging script ne hataya tha
Naya page ne asli wajah dikhayi: "403 FORBIDDEN". Staging par owner ka khata (id 1) ADMIN hai par is_global_admin = 0, permissions 0.
Wajah: `fb-staging-testlogin.sh` sabhi ADMIN ka global admin 0 karke sirf Test Admin ko 1 karta tha. Theek: script ab sirf Test Admin
ko 1 karta hai, kisi ko hatata nahi. Staging DB me owner ko wapas global admin banana = ek UPDATE (owner VPS par chalayega).

## 2026-12-20 13:45 IST — CI laal tha: das order ek saath par pool khatam
CI (ab94f65, 167c6b0) me `ORD: CONCURRENT` — 10 me se 1 order bana, baaki "Knex: Timeout acquiring a connection". Wajah: order ki
transaction ke andar quote service-area ki cached tables (villages, zones…) **pool** se padhta tha; thande cache par 8 transactions
pool ke saare connection pakde baithe aur har ek ko ek aur chahiye tha. Theek: transaction se pehle ek baar quote (cache garam +
kharab cart lock se pehle hi lauta). Test: orders 14/14 (DB_POOL_MAX=4 par bhi) · api unit 160/160 · int 198/198.
geo-tiles Actions ✅ — release geo-20261219-india (1.6 GB, 1 part).

## 2026-12-19 21:40 IST — georoute: ek saajha sadak-raasta seva (poora Bharat) + staging jaanch
Kya maanga gaya: naksho ka sadak raasta alag container me, poora India, sab projects ke liye, kam se kam resource; zaroorat ho to
shrigwal.com ka domain; staging me sab kuch.
Kya kiya: C143. `infra/shared/georoute` (compose, georoute.sh: install/attach/detach/status/test/set/rollback/health-check/uninstall,
README), GitHub Actions `geo-tiles.yml` (India tiles → release, < 2 GB parts + SHA256), build-tiles.sh `india` + build user ke naam
files, project ka purana `geo` service aur fb-geo.sh hataye, vps-setup: `georoute` network deploy se pehle bane, naye compose me API
us network par; migration 038 (routing_url = http://georoute:8002 jahan khaali). Domain ki zaroorat nahi (andar ka network).
Staging: health commit 3dd70ab = P6b3 tak sab; P6b4–6 GitHub par (owner ne push kiya). /admin/settings error — wajah staging
log se hi milegi (yahan same code theek chalta hai); staging site basic-auth ke kaaran browser se mera login nahi hua.
Test: shared-types 58/58 · rider-maps int 3/3 · migration 038 dev par ✅ · scripts: bash -n, YAML ✅ · tiles build: Actions par chalega
Kahan hai: sandbox → GitHub v2-p2 (push) · Actions geo-tiles

## 2026-12-19 20:30 IST — callrelay VPS par PASS; loadtest ki report adhoori thi
VPS (owner): selftest PASS (relay + revoke) · loadtest 30×60 s: RAM peak 6 MB / 128 MB (4%), CPU peak 12% / 50%, OOM nahi ·
tenant `fbstaging` bana. Report me packet-loss aur website-samay ki lines nahi aayin: load client ne "Total lost packets" nahi
likha to `grep` (pipefail) se script wahin ruk gaya. Theek: wo lines na hon to client ke aakhri sandesh dikhao, script chalta rahe.
PC repo: P6b4 + P6b5 PC par laga diye (tree b5e88036 ✅), push PC ke VM se nahi hua (TLS) → owner push kare.
Staging: health commit 3dd70ab = P6b3 tak sab ✅; P6b4/5 sirf VPS relay files (wahan haath se theek ho chuke).

## 2026-12-19 20:15 IST — callrelay: VPS par chal gaya; tenant hatane ka command theek
VPS (owner ka output): container Up, RAM 5.2 MB / 128 MB, sirf 200.141.9.34 par sunta hai, ufw me 3 niyam (v4+v6) ✅ ·
selftest: asli relay session PASS (0 packet loss) ✅ · phir `remove-tenant` galat flag (`-X -s` — turnadmin me `-X <secret>` hota hai)
se script ruk gaya → revoke jaanch aur loadtest nahi chale, `selftest6742` tenant bacha. Theek: `turnadmin -X <secret>`.
Files: infra/shared/callrelay/callrelay.sh · Test: bash -n; asli jaanch VPS par selftest (revoke) + loadtest.

## 2026-12-19 20:05 IST — callrelay fix — container restart loop on the VPS
Kya hua: `install` ke baad container baar-baar restart — "/usr/bin/turnserver: Operation not permitted". Wajah: coturn image ka
binary file-capability (net_bind_service) ke saath aata hai; `cap_drop: [ALL]` se wo bounding set se hat gayi to kernel ne exec mana
kar diya. Theek: `cap_add: [NET_BIND_SERVICE]` (no-new-privileges ke saath ye capability mil hi nahi sakti; ports 1024 se upar).
Files: infra/shared/callrelay/compose.yaml · Test: sandbox me coturn nahi chalta — VPS par owner ke `selftest`/`loadtest` se.

## 2026-12-19 19:10 IST — P6b-3 — Android app me voice call
Kya maanga gaya: ("ok") relay ke kadam owner chalayega; app call aage.
Kya kiya: C141, C142. App: CallOverlay (ghanti + vibrate, uthao/mana, ulti ginti, mute, kaato), chat me "कॉल करें", care hub me
"Call", react-native-webrtc 155.0.2, mic permission. Harness ab app ka websocket local API par bhejta hai (pehle socket events
harness tak pahunchte hi nahi the) + browser WebRTC shim → asli app ↔ website call test. Usi test se bug mila aur theek: care staff
ko apni hi uthayi call par "TAKEN" jaakar call kat jaati thi.
Files: apps/mobile (CallOverlay, callBus, i18n/call, ChatThreadView, AdminSupport, settings, App, manifest, package*.json),
gateway (except), call.service, web CallLayer, harness (lib, vite alias, mocks/webrtc, flow-call)
Test: api unit 160/160 · int 198/198 · app tsc + eslint 0 error · harness call 11/11 (app customer → website customer care: ghanti,
uthana, dono taraf WebRTC connected, mute, 30 s par server cut, number 0, page error 0) · help 9/9, admin-support 7/7, rider-maps 7/7
· release APK (sandbox, placeholder Firebase/keystore — commit nahi) ✅ 114.6 MB universal, arm64 lib 27.7 MB, 16 KB zipalign ✅,
arm64 .so 16/16, RECORD_AUDIO ✅ · emulator/phone par ABHI NAHI (sandbox me KVM nahi)
Kahan hai: sandbox commit · PC patch P6b3.patch
Owner ko karna hai: patch, APK apne PC par banakar emulator/phone par call test (checklist chat me); Play Data safety me microphone.
Baaki / agla kadam: relay VPS par (owner) → flag ON staging · P6c numbers hatana.

## 2026-12-19 07:30 IST — P6b+ — saajha call relay (turn.shrigwal.com) + dusre projects ke liye call kit
Kya maanga gaya: relay ki 6 shartein (compose/firewall/port jaanch · sirf short-lived credential · staging/live alag · bandwidth nigrani
aur VPS par asar nahi · 128 MB par asli jaanch, badal sakein · rollback ke baad ports sach me band); service har project me chale;
shrigwal.com ka subdomain; phir Fatanpur me use.
Kya kiya: C139, C140. `infra/shared/callrelay/` (fbturn hataya): tenants (har project+mahaul ka secret), host network + ufw, seema,
health-check → vps-health, check/selftest/loadtest/set/usage/rollback(+jaanch). Call kit `shared-types/src/call` (CallPeer audio/video,
turnCredential); API usme se, `turn_tenant` setting (037); website CallLayer CallPeer par. shared-types ke 2 purane permission-ginti
test (P6a se 37) theek kiye.
Test: shared-types 58/58 (call kit 3) · api unit 160/160 · int 198/198 · asli do-browser call dobara: connected dono taraf, awaaz track,
30 s cut, console 0 · E2E mobile pehli baar 1 fail phir 12/12, desktop 12/12 (ek test kabhi-kabhi pehli baar girta hai — wajah abhi nahi
mili) · callrelay.sh: bash syntax + render + credential (TS jaisa HMAC) sandbox me jaanche; coturn khud yahan nahi chala (Docker/VPS
nahi) → selftest/loadtest VPS par owner chalayega, asli number tab
Kahan hai: sandbox commit · PC patch P6b2.patch
Owner ko karna hai: DNS turn.shrigwal.com → VPS IP; approval ke baad callrelay check → install → loadtest → add-tenant fbstaging.
Baaki / agla kadam: app call (react-native-webrtc + APK) · P6c numbers.

## 2026-12-19 05:10 IST — P6b — voice call (API + website), TURN files tayyar (chalana owner ka)
Kya maanga gaya: sirf voice call, 2 min max phir apne aap kate; chat ke niyam (customer ↔ care, rider ↔ customer order tak, care → sab).
Kya kiya: C136–C138. Call service (ghanti 30 s, 2 min par server se cut, busy, care ki ghanti sab staff ko — pehla uthaye), WebRTC audio
website par (upar patti, ulti ginti, mute), call log (record nahi), TURN short-lived credential. coturn ke liye alag `/srv/fbturn`
project + `fb-turn.sh` (VPS par kuch nahi chalaya). App call P6b-2 me (native library + APK). Flag `voice_call` default OFF.
Files: migration 036, call.service/controller, chat.service (canCall ← flag), gateway cap 5, shared-types (CallSession, CallRing,
CallLogRow, feature), web CallLayer/CallSlot/CallLogTable/call-bus/ns call + Header/layouts/ChatThread/SupportHub + call log pages,
infra/vps/fbturn/*, infra/vps/fb-turn.sh
Test: api unit 160/160 · int 198/198 (call 3/3: asli 10 s ghanti timeout aur 30 s cut) · web asli do-browser call 360 px: customer ne rider ko
call → rider ko ghanti → uthaya → dono taraf WebRTC "connected" + awaaz ka track → 30 s par dono ki call server ne kaati ("समय पूरा") ·
console 0, overflow 0 · E2E mobile 12/12, desktop pehli baar 3 fail (timeout), dobara 12/12 · home JS 160.0 KB (logged-out, seema par)
· coturn sandbox me nahi chala (Docker/VPS nahi) — sirf syntax/YAML jaancha
Kahan hai: sandbox commit · PC patch P6b.patch
Owner ko karna hai: patch + push + staging; TURN ki approval; tab tak flag OFF.
Baaki / agla kadam: P6b-2 app call (react-native-webrtc + APK + emulator) · P6c numbers hatana (rider sidebar me apna number bhi).

## 2026-12-19 03:45 IST — P6a-3 — dukaandar ↔ customer band, customer bhi rider se baat shuru kare
Kya maanga gaya: customer bhi chat/call shuru kar sake; dukaandar customer se baat na kare — issue customer care dekhe aur customer ki
taraf se dukaandar se baat kare. Kya kiya: C135. API: `/chats/order/:no/seller` hataya, `ORDER_SELLER` hamesha band (purana data bhi),
`/chats/order/:no/rider` ab rider **ya** us order ka customer khol sakta hai; rider ↔ customer call dono taraf. Web + app: order page par
"राइडर से बात करें" (rider assign hone ke baad, deliver/cancel tak). Sandbox ki web build ab API URL ke saath (socket CSP error local tha).
Files: chat.service/controller, chat.spec, OpenOrderChat, RiderPanel, order page (web), OrderTracking (app), docs
Test: api unit 160/160 · int 195/195 (chat 4/4) · web 360: customer → "राइडर से बात करें" → rider offline rok → rider ne site kholi →
customer ne likha, dikha; phone number 0, overflow 0, console 0 · harness help 9/9, rider-maps 7/7 · home JS 159.9 KB
Kahan hai: sandbox commit · PC patch P6a3.patch (P6a2 ke baad)
Baaki / agla kadam: P6b voice call (2 min) — coturn approval.

## 2026-12-19 03:00 IST — P6a-2 — chat ke naye niyam, online, read tick (website + app)
Kya maanga gaya: Customer → customer care; seller → customer; rider → customer sirf order chalu tak; customer care → kisi se bhi;
online hone par hi chat/call; WhatsApp jaisa read tick; call sirf voice, 2 min (P6b); delivery boy = bike rider (ride ke dauran hi baat).
Kya kiya: C129–C134. Ek `conversations` table (P6a data copy), order chat (seller/rider kholte hain, customer jawab deta hai), presence
(app socket + 45 s ping, website ping), ✓/✓✓/neela ✓✓, offline-gate (setting se badal sakte), order khatam → chat band.
BFF ki ek purani kami theek: 204 jawab par 500 deta tha. `getMe` ab fail hone ki wajah log karta hai.
Files: migration 035 (additive), modules/chat/* (support → chat), tracking.gateway (presence + emitChat), shared-types (ChatView,
ChatListItem, settings), web ChatThread/OpenOrderChat/PresencePing + pages, BFF, app ChatThreadView/Chats/Chat/RiderChat + ping
Test: api unit 160/160 · int 195/195 (chat 4/4) · harness help 9/9, admin-support 7/7, rider-maps 7/7, plans 10/10 · web 360:
rider → "ग्राहक से बात करें" → offline gate → customer website khula → online → likha → customer ke order page par rider ka
button → padha → rider ko neela ✓✓, console 0, overflow 0 · E2E mobile 12/12, desktop 12/12 (alag-alag; dono saath me login:ip
seema 20/15 min lag jaati hai — test ki baat, niyam nahi badla) · home JS 160.0 KB (seema par — P12 me kam karna)
Kahan hai: sandbox commit · PC patch
Owner ko karna hai: patch + push + staging; C130 (order chat kaun shuru kare) dekh lein.
Baaki / agla kadam: P6b voice call (2 min) — code + coturn approval.

## 2026-12-19 00:30 IST — P6a — कस्टमर केयर चैट (website + app + admin hub)
Kya maanga gaya: "Next" → P6 (customer care, chat, call, phone number hatana — C120).
Kya kiya: design `docs/design/P6.md` (P6a chat · P6b in-app call + TURN · P6c numbers hatana + helpdesk mail). P6a bana: har insaan
ka ek thread, customer care hub (unread upar, assign, close, kisi se bhi nayi baat), live socket + polling, plain text + rate limit,
hub me phone nahi (C127, C128). P5d me chhoota `i18n-keys.ts` bhi yahin theek (plans/support namespaces).
Files: migration 034 (additive), modules/support/*, tracking.gateway (room + emit), shared-types (types, feature, permission,
settings), web lib/use-live.ts + components/support/* + pages /mera/help /delivery/help /admin/support /supervisor/support + nav,
app SupportChatView + Help (customer, rider) + AdminSupport + nav
Test: api unit 160/160 · int 194/194 (support 3/3) · harness help 6/6, admin-support 6/6 · web: customer 360 likha → hub 1280 me
dikha (phone nahi) → jawab customer ke page par aaya, overflow 0, console 0 · web E2E 24/24 · home JS 159.8 KB
Kahan hai: sandbox commit · PC patch
Owner ko karna hai: patch + push + staging; Features me chat ON karna (jab customer care staff tayyar ho).
Baaki / agla kadam: P6b in-app call — TURN (coturn) container + firewall ports = owner approval.

## 2026-12-18 19:00 IST — P5d — साप्ताहिक / मासिक प्लान (website + app + admin)
Kya maanga gaya: admin plan banaye aur saaman daale (abhi namune ke daal do); sabzi/phal/rashan; delivery free; kabhi bhi cancel —
agle din order nahi, admin bache paise lautaye; subah/shaam slot; customer chune — roz / 1 din chhodkar / 2 din chhodkar. C120: P6 me.
Kya kiya: C122–C126 (upar ke niyam), migration 033 (additive; ENUM ke aakhir me PLAN). Har din ka plan order = aam order (pool,
tracking, OTP), PLAN se paid, fee 0. Cancel → refund queue → admin wallet/bank (reference). Payments hook PLAN ko skip karta hai
(dobara refund nahi). Sandbox dev DB me 3 namune ke plan (sabzi, phal, rashan) + flag ON — live/migration me koi plan nahi.
Files: plans module (service, controller, module), payments.service (external refs + PLAN skip), shared-types (PlanView,
SubscriptionView, PLAN, feature, settings), web /plans + /mera/plans + /admin/plans, app Plans/MyPlans/PlanDetail/AdminPlans
DB: 033_plans (additive)
Test: api unit 160/160 · int 191/191 (plans 4/4) · harness plans 10/10, admin-plans 7/7 · web 360/1280: plan choose → ₹480,
cancel → "वापस मिलेंगे ₹480", admin refund → wallet ₹480, overflow 0, console errors 0 · web E2E 23/24 (1 OTP-cooldown wala
test akela dobara chalaya → 5/5 pass)
Kahan hai: sandbox commit · PC patch
Owner ko karna hai: patch lagana + push + staging; production me plans tabhi ON jab Cashfree live ho.
Baaki / agla kadam: P6 (customer care chat + in-app call, phone number har jagah se hatana — C120).

## 2026-12-18 18:20 IST — P5b infra — routing har project ke apne stack me, sirf UP (owner faisla C121)
Kya maanga gaya: alag container na bane to Fatanpur me sirf UP ka map; aage ke project apna state; poora India sirf alag
shared container me. "Jo fast, smooth, reliable ho wahi."
Kya kiya: Fatanpur compose me `geo` service (Valhalla 3.9.3, digest pinned, profile `geo` = band jab tak install na ho,
sirf andar ka network, read-only, RAM/CPU seema, tile cache 128 MB). `tools/geo/build-tiles.sh <state…>` (VPS ke bahar
tiles), `infra/vps/fb-geo.sh install|rollback|status` (checksum, test route, apne-aap rollback). `vps-setup.sh`: deploy me
`--profile geo` sirf jis project me tiles hain (warna `--remove-orphans` geo hata sakta tha). Design `GEO_SHARED.md` dobara likha.
Files: infra/vps/fatanpurbazaar/compose.yaml, infra/vps/fb-geo.sh (naya), infra/vps/vps-setup.sh, tools/geo/build-tiles.sh (naya),
docs/design/GEO_SHARED.md, settings help text            DB: koi badlav nahi
Test: `docker compose --profile geo config` sahi; scripts `bash -n`; api unit (neeche). Asli tile build + RAM naap NAHI hua
(auto mode ne roka — ijazat baaki).
Kahan hai: sandbox commit · PC patch · VPS par kuch nahi
Owner ko karna hai: tile build ki ijazat (sandbox) ya PC par `build-tiles.sh uttar_pradesh`; phir staging par `fb-geo.sh install`.

## 2026-12-18 17:50 IST — P5b (code) — rider ke do nakshe + rasta ka switch; geo service ka naap auto-mode ne roka
Kya maanga gaya: "Next" (P5b).
Kya kiya: API `GET /delivery/assignments/:id/maps` + RoutingService (STRAIGHT default, VALHALLA switch Global Admin se, fail → seedhi
rekha). Web + app dono me "दोनों नक्शे" (pickup map + customer pin, approach point, label). C119. Phone number takraav C120 (owner).
India data ka naap: India + UP OSM extract sandbox me aa gaye (2.0 GB / 201 MB); Valhalla tiles banana auto mode ne roka
(download kiye package ka code chalana) — owner ki ijazat chahiye.
Files: location/routing.service.ts, delivery/rider-maps.service.ts, migration 032_routing (additive, sirf settings), web RouteMap +
RiderMaps, app RouteMap + RiderMaps screen, harness flow-rider-maps.cjs, test rider-maps.spec.ts      DB: 032 (additive)
Test: api unit 160/160 · int 187/187 · harness rider-maps 7/7, rider-lang 6/6 · web 360 + 1280 rider maps (2 maps, overflow 0)
Kahan hai: sandbox commit · PC repo v2-p2 · staging baaki
Owner ko karna hai: push + build/deploy; C120 faisla; Valhalla tiles banane ki ijazat.
Baaki / agla kadam: geo naap (ijazat ke baad), P5d plans (faisle).

## 2026-12-18 06:50 IST — P5c — success page par slot + har order sandesh me samay aur naam
Kya maanga gaya: P5c (success page, notifications me date-time + naam); map container saare projects ke liye, poora India, kam resource.
Kya kiya: success page par "30–60 मिनट · 18/12 07:43 तक"; order mila / rider tay / rider nikla / status sandesh me IST samay; rider ko
customer + dukaan ka naam, customer ko rider ka naam, admin ko customer + gaon (C117, phone kabhi nahi). Shared map/routing design (C118).
Files: common/utils/time.ts (istClock), orders/order-placement, orders/order-state, delivery/delivery.service, web order page,
test/integration/notify-messages.spec.ts, docs/design/GEO_SHARED.md            DB: koi migration nahi
Test: api unit 160/160 · int 184/184 · web 360 px success page (overflow 0, slot line dikhi) · sandbox order ke asli sandesh padhe
Kahan hai: sandbox commit · PC repo v2-p2 · staging baaki
Owner ko karna hai: push + `vps-build fbstaging v2-p2` + `vps-deploy`; GEO_SHARED.md padh kar "haan/na".
Baaki / agla kadam: P5b (geo service — approval ke baad naap), P5d plans (owner ke faisle chahiye).

## 2026-12-18 IST (dopahar) — P5a — delivery slots ("कब चाहिए") + category slot sets (building material 8 h / 24 h)
Kya maanga gaya: "Next, Work Faster" → P5 (design note `docs/design/P5.md`, slices P5a–P5d). Ye P5a.
Kya kiya: `slot_sets` + `delivery_slots` (owner 10 Dec: 30–60 मिनट default, 2/4/6 घंटे; building set: "8 घंटे में" normal delivery charge,
  "24 घंटे में" apna charge default ₹0 — K6) · category (ya uska parent) admin se doosra set chun sake · checkout par sirf wahi slot jo nibh sake
  (gaon ka samay A30 + saaman ka samay A53 se pehle khatam hone wala slot nahi), poore cart ka ek set — sabse dheema jeetta (C115) · slot ka fee
  khaali = area ka delivery fee, number = uski jagah (0 = muft) (C114) · order par slot + "kab tak" (promised_by) snapshot, "admin chahiye" slot
  par order flag + admin ko notification · web: checkout "कब चाहिए" chips, order page par slot + samay, Admin → Delivery slots (sets, slot edit,
  naya slot, category → set) · app: checkout chips (aria-checked), order screen line, staff "Delivery slots" screen.
  Order ki transaction ke andar slot padhna usi connection se (das order ek saath par pool na atke — CONCURRENT test ne pakda).
Files: api orders/slots.service (new), slots-admin.controller (new), quote.service, order-placement, orders-query, orders.controller/module,
  catalog.service (slot_set); shared-types api.ts; web Checkout, SlotsAdmin (new), admin/slots page, nav, order page, ns checkout/order; app Checkout,
  OrderTracking, AdminSlots (new), StaffStack, Menu, i18n; harness flow-slots.cjs; test helpers db.ts (slot reseed)
DB: migration 031 — 2 naye table + NULL-able columns (categories.slot_set_id, orders.slot_id/slot_label/promised_by/slot_needs_admin) + 6 slot rows.
  Koi purani row nahi badli (har category default set par).
Test: api unit 160/160 · int 183/183 (SLOT-01 default + saare nibhne wale, SLOT-02 90 min gaon ko 30–60 nahi + maangne par 422, SLOT-03 building
  set poore cart par, 24 h = ₹0, order me slot + ~1440 min promise, order detail me dikhe, SLOT-04 admin add/edit/off, min>max 422, "admin chahiye"
  flag + notification, audit, customer 403) · web E2E 24/24 · web checkout 360: 4 slot, "4 घंटे में" chunne par quote me slotId, overflow 0;
  admin slots 1280: dono set + 20 category select, console error 0 · home JS 159.8 KB · harness flow-slots 6/6
Pata hai (baaki): naye admin screens (Payments buttons, Slots) ke label abhi sirf English — staff i18n saaf karna P12 hardening me.
Kahan hai: sandbox commit (neeche) · PC repo git am · push owner · staging baaki
Owner ko karna hai: push + staging deploy → Admin → Delivery slots me building material category ko "Building material" set dein (jab category bane)
Baaki / agla kadam: P5b rider do map + OSRM (VPS par naya container — pehle RAM naap + aapki ijazat), P5c success page + notifications, P5d plans (aapke faisle)

## 2026-12-18 IST (subah) — sandbox dev data dobara (owner ki ijazat) + ruke hue test
Kya maanga gaya: owner: "esko bhi kar lo, ijazat hai" — sandbox dev DB seed karke E2E, harness flows aur Reports screenshot.
Kya kiya: sirf sandbox `fb_dev`: pehle dump (sandbox me `fb_dev_before_reseed.sql`), phir DB naya + migrate + seed (purana test kachra seed ko v1
  catalog aur gaon bharne se rok raha tha); test numbers ko local CLI `set-role` se admin/rider; flows ke liye sample data (5 pahunche order + 5 review
  aloo par, 4 dukaan + offer + video, 2 baatein, Facebook link, aloo ka 5 kg pack). Staging/live/PC kuch nahi chhua.
  Harness flows me 3 sudhaar (sirf test): records — khud ek 403 banata hai; shops — chalti patti par tap ki jagah "reduce motion" (wo rasta bhi jaanch);
  gateway — purana UPI tabhi dikhe jab server kahe (data se). Naya flow-reports.cjs.
Test: web E2E 24/24 · harness: location 6/6, partner (aavedan "जाँच में"), records 10/10, rider-lang 6/6, rules 5/5, sellers 8/8, packs 8/8, settings 7/7,
  texts 5/5, packs-customer 8/8, reviews 6/6, shops 8/8, video 5/5, gateway 5/5, reports 5/5 · web Reports 360/1280: gaon-wise (Koyam 3 · ₹135), finance
  (COD ₹225), CSV download `fatanpur-sales-village-….csv` BOM ke saath, overflow 0, console error 0.

## 2026-12-18 IST (bhor) — P4b — sales analytics + finance dashboard + Excel (CSV) export
Kya maanga gaya: "Next, Work Faster" → P4 ka baaki hissa (finance dashboard + sales analytics, MASTER §9 "kisne/kitna/kab, product/seller/village/rider-wise, export").
Kya kiya: API `AnalyticsService` — bikri (sirf pahunche ODRER) saaman / dukaan (bina dukaan = Fatanpur Bazaar) / gaon / rider (kamai + nakad liya) / grahak
  (sirf aakhri 4 ank, customers.view chahiye) / ghanta / din; finance — paisa aaya (jis din aaya, tareeke se), paisa lautaya (Cashfree / wallet / haath se),
  ruka paisa (UPI jaanch, refund baaki, nakad pahuncha par darj nahi, online nahi aaya), bikri jod, wallet len-den, roz ka paisa; CSV export (Excel Hindi
  ke liye BOM, formula-injection band, har export audit me) (C111–C113). Web: Reports page naya (Bikri | Hisab-kitab tab, tareekh + "kis hisaab se"
  saada GET form, CSS bar, download link — page par JS 0), supervisor ka bhi; BFF ab download ka file-naam aur BOM nahi todta. App: Reports screen
  naya (7/30/90 din, tab, chips). Purana ReportsScreen hataya (dead code).
Files: api admin analytics.service (new), admin.controller, admin.module; web components/admin/ReportsV2 (new), admin+supervisor reports pages, screens.tsx,
  ns/staff, bff route; app screens/staff/Reports.tsx
DB: koi migration nahi
Test: api unit 160/160 · int 179/179 (ANA-01 har breakdown ke sahi number, cancelled nahi gina, galat by/range 400; ANA-02 finance ke sahi jod;
  ANA-03 CSV BOM + `'=HYPERLINK` band + audit, supervisor ko finance/grahak 403, gaon 200, customer 403) · lint 0 error · web/app tsc saaf
Nahi chala: Reports page ka screenshot (web + app) — sandbox dev DB me admin login nahi (seed owner ki ijazat se); E2E 24 + purane harness flows bhi isi wajah se.
Kahan hai: sandbox commit (neeche) · PC repo git am · push owner · staging baaki
Owner ko karna hai: push + staging deploy → Admin → Reports dekhein
Baaki / agla kadam: P5 delivery v2 (category-wise slots, building material 8 h/24 h, rider do map + approach points + OSRM, success page, notifications, weekly/monthly plan)

## 2026-12-18 IST (der raat) — P4a — Cashfree poora (saare option, webhook, reconcile, refund) + purana UPI band ka niyam
Kya maanga gaya: "Next, Work Faster" → P4 (Cashfree saare online option + UPI direct band + finance dashboard + sales analytics). Is slice me Cashfree
  + UPI niyam (P4a); finance dashboard + sales analytics agla slice (P4b).
Kya kiya: **purana gateway code me 3 asli galti mili aur theek ki** (C104): webhook signature "ts.body" (sahi: ts+body, bina dot), timestamp seconds
  maana (Cashfree milliseconds bhejta hai) — dono se har asli bhugtaan REJECT hota; refund galat order id par jaata. Webhook ab client secret se jaancha
  jaata hai (alag secret vaikalpik) · Admin se har option on/off: UPI(+QR), card, netbanking, wallet → Cashfree `payment_methods` (C105; QR alag nahi ho
  sakta) · API version setting (2025-01-01) · "paid" sirf webhook ya Cashfree se poochh kar (reconcile: grahak "जाँचें", admin "Ask Cashfree", har 15 min
  job) — row lock ke saath, do baar paisa darj nahi (C106) · gateway refund poora/aadha, jitna rakha usse zyada nahi · purana HDFC UPI (UTR) Cashfree PROD
  chalu hote hi band, owner chahe to rakh sake (C107) · checkout (web+app) me "ऑनलाइन भुगतान" → Cashfree ka page (/pay/s, sirf session id; app browser
  me kholta hai, wapas aane par order screen khud jaanchti hai) · order page "फिर से भुगतान करें / भुगतान दोबारा जाँचें" · CSP me sirf Cashfree domain ·
  app checkout wallet galat endpoint `/wallet` maang raha tha (404, wallet kabhi nahi dikhta tha) — theek (C108).
Files: api payments (gateway.provider, payments.service, payment-methods.service new, controller, core module), orders (quote, placement); shared-types
  api.ts, settings-registry; web Checkout, CashfreeCheckout, GatewayPay, pay/s + pay/done pages, order page, admin PaymentsAdmin, ns/pay + checkout,
  robots, next.config CSP; app Checkout, OrderTracking, AdminPayments, services/gateway, i18n; harness flow-gateway.cjs
DB: migration 030 — 6 settings INSERT IGNORE (additive)
Test: shared 55/55 · api unit 160/160 (signature: bina dot sahi, dot wala reject, ms) · int 176/176 (CF-01 option list + API version + amount server se;
  sab band = online nahi; CF-02 asli signature → PAID + CONFIRMED, dot/galat/purana → 400, repeat ek hi baar; CF-03 reconcile; CF-04 aadha refund sahi
  order id par, zyada → 422; CF-05 UPI PROD par band, owner rakh sake) — Cashfree ko test me nakli banaya, sandbox se internet nahi · web: checkout
  "ऑनलाइन भुगतान" + "UPI / QR · कार्ड · नेटबैंकिंग · वॉलेट", /pay/s noindex + CSP me sdk.cashfree.com, galat sid par sandesh, /pay/done, robots
  Disallow /pay, console error 0, overflow 0 · home JS 159.8 KB (badla nahi) · harness flow-gateway 5/5, flow-shops PASS
Nahi hua: asli Cashfree sandbox par bhugtaan (sandbox se internet nahi) — owner ke TEST keys ke saath staging par karna hai (neeche).
Kahan hai: sandbox commit (neeche) · PC repo git am · push owner · staging baaki
Owner ko karna hai: (1) push + staging deploy (2) Cashfree dashboard → Developers → Webhooks: `https://staging-api.fatanpurbazaar.com/v1/webhooks/payment/cashfree`
  (live par api.…) (3) Cashfree me apna domain whitelist (4) Admin → Settings → payment: TEST App ID + Secret Key, mode TEST, gateway ON → ek ₹1 order
  karke dekhein (5) sab theek ho to PROD keys + mode PROD — usi pal purana UPI band
Baaki / agla kadam: P4b finance dashboard + sales analytics (product/seller/gaon/rider-wise, export)

## 2026-12-18 IST (raat) — P3d — dukan page + dukan patti + ग्राहकों की बातें + social links
Kya maanga gaya: "Next, Work Faster" → P3d (MASTER §6 shop-wise shopping + dukan patti, §5.2 testimonials/social, §9 footer).
Kya kiya: har dukan ka page /dukan/{slug} (+ /dukan list) — usi dukan ka daam/stock/offer, cart me usi dukan se (C99); public me sirf naam, gaon, rating,
  saaman ginti (C100) · footer line ke UPAR ek band (C97): dukan patti CSS-only right→left, hover/touch/focus par rukti, reduce-motion par khadi + apne box me
  scroll, 4 se kam dukaan par khadi (C98) · ग्राहकों की बातें (Global Admin/content.manage: jodo, badlo, band/chalu, kram; plain text, audit) · social links
  (settings ke https link) · sitemap me dukan pages · app: Home ke ant me wahi band (patti native animation, touch par rukti — C103), Shop screen, admin
  Testimonials screen · app Home ke gaon chips par "किमी" dikh raha tha — hataya (§7, C101) · switches `shop_strip_enabled`, `testimonials_enabled`.
Files: api catalog shops.service (new), catalog.service (shop filter), offers.service (pinShop), catalog.controller; content testimonials.service (new), controller,
  module; shared-types api.ts (ShopCard, Testimonial), settings-registry; web SiteBand.tsx, (public)/layout, dukan pages, sitemap, admin TestimonialsAdmin +
  /admin/testimonials + nav, ns/shops.ts, staff ns, globals.css; app ShopBand.tsx, Shop.tsx, AdminTestimonials.tsx, Home, settings store, nav, Menu, i18n;
  harness flow-shops.cjs
DB: migration 029 — naya table testimonials + 2 settings (additive, kuch purana nahi badla)
Test: shared 55/55 · api unit 159/159 · int 171/171 (SHOP-01 list/no address/paused 404, SHOP-02 dukan ka daam/offer, default dukan apna daam, TST-01
  plain text, audit, band, switch, customer 403, galat star 400) · lint 0 error · web 360/1280: patti chal rahi (bayen), hover par ruki, 5 dukaan + 5 chhupi
  copy, 2 baatein, Facebook link, /dukan 5 dukaan, dukan page ₹49 + canonical, anjaan dukan 404, overflow 0, console error 0; reduce-motion: animation none,
  copy chhupi · sitemap me /dukan/… · home JS 159.8 KB (badla nahi — band me 0 JS) · harness flow-shops 8/8, flow-video PASS
Nahi chala (sandbox dev data abhi bhi khaali — seed owner ki ijazat se): web E2E 24, purane 10 harness flows, admin screens (web+app) ka login wala check.
Kahan hai: sandbox commit (neeche) · PC repo git am · push owner · staging baaki
Owner ko karna hai: push v2-p2 → vps-build/vps-deploy fbstaging · staging par Admin → Testimonials me 2–3 asli baatein (grahak se poochh kar) + Settings me social links
Baaki / agla kadam: P4 Cashfree (saare online option) + UPI direct band + finance dashboard + sales analytics

## 2026-12-18 IST (aadhi raat) — P3c — product photo 600×600 WebP 15–20 KB + 300 thumb, photo ginti, dukaan ka video
Kya maanga gaya: "Next, Work Faster" → P3c (MASTER §6 image niyam, owner 10 Dec + A35 seller video).
Kya kiya: naya product photo = 600×600 WebP master (server quality ghata-ghata kar ≤20 KB) + 300×300 thumb (≤8 KB), EXIF hata, width/height DB me;
  purani 200/600/1200 files jaisi hain, delete par 300 bhi saaf (C94) · ek product ki photo ginti setting `product_images_max` (default 1, Global Admin 1–6;
  zyada par 422 "पहले पुरानी हटाएं") (C95) · upload ke neeche photo guide hi+en (web admin) · dukaan ka YouTube video: page ko sirf 11-akshar id,
  web par dabane par hi youtube-nocookie iframe (CSP frame-src sirf wahi), app me YouTube me khulta hai; switch `seller_video_enabled` (C96).
Files: api images.service, admin-catalog.service, offers.service, catalog.service; shared-types api.ts, uploads.ts (productPhotoGuide), settings-registry;
  web SellerVideo.tsx, product page, ns/reviews.ts, admin ProductSideTools, next.config.js (CSP); app Product.tsx, i18n; harness flow-video.cjs
DB: migration 028 — sirf 2 settings INSERT IGNORE (additive; koi product/photo nahi chhua)
Test: shared 55/55 · api unit 159/159 · int 168/168 (IMG-01 bhaari noise photo 600 = 20248 B / thumb 1030 B; IMG-02 saadi photo ≤20/8 KB, 2nd photo 422,
  setting 2 par OK, 9 → 422; SELL-10 video id, kachcha link kabhi nahi, switch off) · lint 0 error (api 30 / app 44 warnings, purane) · web tsc saaf ·
  web 360/1280 product page: video button, tap se pehle YouTube request 0, tap ke baad youtube-nocookie iframe, overflow 0, console error 0 ·
  home JS 159.8 KB (badla nahi) · harness flow-video PASS 5/5
Galti (meri): ek baar API test suite local `fb_dev` env load hone par chal gaya → sandbox ka dev data (fb_dev) test ne saaf kar diya. Sirf sandbox,
  live/staging se koi lena-dena nahi. Dobara seed auto-mode ne roka (seed sirf owner) → web E2E aur purane harness flows is baar NAHI chale.
Kahan hai: sandbox commit (neeche) · PC repo git am · push owner · staging baaki
Owner ko karna hai: push v2-p2 → vps-build/vps-deploy fbstaging · sandbox dev data dobara bharne ki ijazat (local seed) taaki E2E 24 + harness 10 chal sakein
Baaki / agla kadam: P3d dukan page /dukan/{slug} + dukan patti + testimonials + social (pehle home JS halka karna — 0.2 KB hi bacha hai)

## 2026-12-17 IST (raat) — P3b-2 — "सभी रिव्यू देखें" + filter chips
Kya maanga gaya: "Next, Work Faster" → P3b-2.
Kya kiya: reviews paged + star summary (pehla naam hi, C91); product page par saar + 3 naye + "सभी रिव्यू देखें (n)" → /product/{slug}/reviews (web) aur Reviews screen (app);
  category par filter chips ₹50/100/200/500 तक + 4★ और ऊपर (web: link, JS 0; app: chips) + sort saath me (C92); app review ka naam khaali aata tha — theek (C93).
Files: api reviews (service/controller), catalog listProducts + ListQuery; web ReviewsBlock.tsx, ns/reviews.ts, product/[slug]/reviews, CategoryView, [slug]/page; app Reviews.tsx, Product.tsx, Categories.tsx, i18n; harness flow-reviews.cjs
DB: koi migration nahi
Test: api unit 159/159 · int 165/165 (REV-01, FIL-01) · lint/tsc saaf (0 error) · web E2E 23/24 + fail wala akela 2/2 (OTP rate-limit flake, har run me alag test) ·
  home JS 159.8 KB / HTML 24.9 KB · web 360/1280: filter chips, product reviews block (4.4, "सभी रिव्यू देखें (5)"), reviews page — overflow 0, console error 0 ·
  harness 10/10 flows PASS (naya reviews 6/6: 4★ filter 23 → 1, reviews screen)
Kahan hai: sandbox commit (neeche) · PC repo git am · push owner · staging baaki
Owner ko karna hai: push v2-p2 → vps-build/vps-deploy fbstaging
Baaki / agla kadam: P3c master image 600×600 WebP 15–20 KB + 300 thumb · P3d dukan page + patti (pehle home JS halka karna)
Note: E2E full run me OTP 1/minute/number limit se kabhi ek test fail hota hai — E2E login ko test numbers ke beech baantna (P12 hardening list me)

## 2026-12-17 IST (shaam) — P3b — pack/size (A36), "पूछताछ करें", product niyam screen
Kya maanga gaya: "Next, Work Faster" → P3b. Owner ke faisle (17 Dec): variants **alag table** (A36), "पूछताछ करें" = **form → admin list**.
Kya kiya: product_variants (product row = base pack, C85), cart/quote/order/stock har line = product + pack (+ dukaan), pack-wise best seller,
  card "{n} विकल्प" → product page chips (C87, home JS bachaane ke liye link), kharid band → "पूछताछ करें" form (login, 5/ghanta) → Admin → Enquiries (C88),
  product admin par "इस सामान के नियम" (COD/samay/khulna + kharid on/off) — P2.5a ka chhoota screen (C89), product page se MRP strike hataya (C90).
  App: product chips, tile buttons, Enquiry screen, AdminEnquiries, Sellers → ek product: niyam + pack. Admin TextField ko accessibility label.
Files: migration 027, catalog (linesForOrder/lineKey, offers per pack, variants-admin), cart/quote/placement/inventory, enquiries module (+),
  web PackPicker/EnquiryForm/ProductRulesPanel/EnquiriesAdmin + /puchtach + /admin/enquiries, app Enquiry/AdminEnquiries + Product/ProductTile/AdminSellers, harness flow-packs*.cjs
DB: 027 — naye tables/columns; cart_items + seller_offers par unique index badla (pehle naya, phir purana drop — koi row nahi badla); products.buy_enabled DEFAULT 1 (sab chalu jaise the)
Test: shared 55/55 · api unit 159/159 · api int 163/163 (VAR-01..05, ENQ-01) · lint/tsc saaf (api/web/app 0 error) · web E2E 23/24 + akela rerun 2/2 pass (OTP rate-limit flake) ·
  home HTML 25 KB, JS 159.8 KB (budget 160) · web 360/1280: home "2 विकल्प", category "पूछताछ करें", product chips + 5 किलो cart line, /puchtach bheja, admin pages — overflow 0, console error 0 ·
  harness: packs 8/8, packs-customer 8/8, sellers 8/8, settings 7/7, location 6/6, rules 5/5, records 10/10, texts 5/5, rider-lang 6/6, partner PASS
Kahan hai: sandbox commit (neeche) · PC repo git am · push owner · staging baaki · live nahi
Owner ko karna hai: push v2-p2 → vps-build/vps-deploy fbstaging
Baaki / agla kadam: P3b-2 reviews page + filter/sort UI · P3c master image 600×600 · P3d dukan page + patti (home JS sirf 0.2 KB bacha — pehle bundle halka karna)

## 2026-12-17 17:30 IST — P3a — sellers + offers + automatic best seller (A33–A35)
Kya maanga gaya: "Next, Work Faster" → P3 Catalog v2. Owner ke 3 faisle (17 Dec): product hi default offer (C79), ek order + ek rider kai pickup (C80), fee ek baar (C81).
Kya kiya: sellers + seller_offers (sirf dusri dukaanein), best seller A34 (shared `pickBestOffer`, pin), offer manzoori A35 (PENDING → approve/reject/remove + reason),
  cart/quote/order/stock dukaan-wise, order item par dukaan ka naam (customer, admin, rider), card par "{dukaan} से" sirf dusri dukaan ke best hone par (C82),
  product page "दूसरे विक्रेता (n)" sheet, admin web `/admin/sellers` + product page par "विक्रेता और दाम", app AdminSellers screen. C83 (P7 tak staff price, audit + re-review), C84 (permissions).
  Staging P2.6 jaanch: public settings me support_phone nahi, email hai, koi secret public nahi. Admin jaanch staging test number na hone se nahi hui (ek OTP request asli OTP service se gayi — dobara nahi bheja).
Files: shared-types offers.ts (+), api catalog/offers.service.ts (+), sellers-admin.service.ts (+), catalog/cart/orders/inventory/delivery (~), web OtherSellers.tsx, admin/SellersAdmin.tsx, admin/ProductOffers.tsx, ns/sellers.ts (+), app OtherSellers.tsx, staff/AdminSellers.tsx (+), harness flow-sellers.cjs (+), docs/design/P3.md (+)
DB: migration 026 — sirf naye tables/columns + ek default seller row + settings (INSERT IGNORE). Product/price/stock/order ka koi row nahi chhua. Backup deploy script leta hai.
Test: shared-types 55/55 · api unit 159/159 · api int 157/157 (sellers SELL-01..09) · lint/tsc api+web+mobile saaf · web E2E 24/24 · home HTML 25 KB, JS 159.6 KB (budget 160) ·
  product page + sheet + home card + /admin/sellers + admin product: 360 + 1280 overflow 0, console error 0 · harness: sellers 8/8, settings 7/7, location 6/6, rules 5/5, records 10/10, texts 5/5, rider-lang 6/6, partner PASS
Kahan hai: sandbox commit (neeche) · PC repo (git am) · push owner · staging baaki · live nahi
Owner ko karna hai: push v2-p2 → vps-build/vps-deploy fbstaging · staging ke TEST_LOGIN number batana ho to bataayein (sirf number; OTP kabhi nahi)
Baaki / agla kadam: P3b variants + reviews + filter/sort + "पूछताछ करें" · P3c master image 600×600 · P3d dukan page + dukan patti (home budget sirf 0.4 KB bacha)

## 2026-12-17 IST — P2.6 — Global Admin control plane (MASTER §5) + number privacy (C75)
Kya maanga gaya: §5 control plane — settings registry se form, integrations panel, encrypted secrets, public phone number hatana.
  Owner faisla 17 Dec: maujooda Global Admin panel hi upgrade (naya panel nahi); dukaan ka number OFF; rider↔customer number ON jab tak P6.
Kya kiya (C75–C78):
  · shared-types `settings-registry.ts`: har setting ka naam hi/en, help, group, min/max/options/pattern, flags (secret, owner-only,
    confirm, .env-only, system). API validation + web + app form — teeno isi ek list se. Test: har DB setting ka registry entry (SET-01).
  · API settings: registry checks (422 + wajah), owner-only keys, risky keys par 409 bina "confirm", .env/system keys refuse
    (dukaan ki jagah sirf Locations se — C78), secrets `enc:v2` jab `SETTINGS_ENC_KEY` ho (C76), `GET /admin/settings/integrations`
    (sirf set/not set + kahan se, kabhi key nahi). Push keys panel pehle, `.env` fallback (C77).
  · Migration 025 (sirf INSERT IGNORE): show_support_phone (0), share_phone_rider_customer (1), social links, VAPID/Firebase/SMTP/TURN.
  · Number privacy: public settings se `support_phone` tabhi jab switch ON; rider ka number customer ko aur customer ka rider ko
    (order detail, tracking, socket, rider list, rider alert) sirf switch ON par — OFF par API response me hi `null`.
    Website: ek `ContactLinks` (number ON ho to call, warna WhatsApp + email) — order page, delivery timer, "jald aa raha" sheet,
    sorry screen, profile menu, 404, contact page, JSON-LD. App: `ContactButtons` — profile, category sheet, login help;
    build-config ka hardcoded number hataya.
  · Admin → Settings (web + app, wahi screen): registry naam/help, owner-only badge, group kram, integrations block, risky par pushti.
Files: shared-types settings-registry.ts, features.ts · api settings.service, admin.controller, secretbox, env.ts, notifications,
  orders-query, tracking, delivery, alerts, migration 025, test control-plane.spec (SET-01..07) · web ContactLinks, SettingsAdmin,
  layout, data, seo + 9 screens · app ContactButtons, AdminSettings, settings store, config + 5 screens
DB: migration 025 — sirf naye settings rows. Koi purani value nahi badli.
Test: shared-types 49/49 · api unit 159/159 · api int 148/148 (control-plane SET-01..07) · lint/tsc api+web+mobile saaf (mobile 0 error) · web E2E 24/24 · home HTML 25.1 KB, JS 159.4 KB (budget 160) · /admin/settings 360+1280 overflow 0, console error 0 · harness: settings, location, rules, records 10/10, texts, rider-lang, partner — sab PASS · public 404/home: tel link 0, JSON-LD me telephone nahi (switch OFF)
Note: flow-records ab khud ek customer profile edit banata hai (FB_CUSTOMER_PHONE) — pehle pichhle run ke data par tika tha
Kahan hai: sandbox v2-p2 · PC repo — owner `git am` (is session me PC par likhna band hai) · push owner
Owner ko karna hai: patch lagao + push → vps-build + vps-deploy fbstaging (migration 025) · chahein to VPS `.env` me
  `SETTINGS_ENC_KEY` (openssl rand -hex 32) — ek baar, phir kabhi nahi badalna.
Baaki / agla kadam: P3 Catalog v2 (default seller migration = owner approval).

## 2026-12-13 IST — P2.5b — Location system (A52, MASTER §11): pin pushti, DEVICE_FIX / PIN / APPROACH, India boundary
Kya maanga gaya: §11 — GPS kabhi final nahi, map par pin + "यही सही जगह है", >500 m ignore, teen cheezein alag, kabhi round nahi,
  server validation (India + zone), GeoJSON sakht (khula ring reject, MultiPolygon + holes), order snapshot, approach points, admin sudhaar.
Kya kiya (takraav C69–C74):
  · DB 024 (sirf jodna): `location_fixes` (DEVICE_FIX) · addresses + `pin_source/pin_confirmed_at/by/device_fix_id` · `approach_points` ·
    `order_location_snapshots` · settings (gps_max_age_sec, gps_readings, map_tile_url/attribution, store_pin_*).
  · shared-types `geo.ts`: checkPoint, bestFix, validateGeometry (kaunsa hissa/ring/bindu galat), pointInGeometry, samePoint.
  · India boundary: Natural Earth 1:10m (`apps/api/src/data/india-boundary.geojson`, world-atlas 2.0.2 ISC) + 5 km buffer (C72) —
    sirf API me. TopoJSON apne chhote script se data ki tarah padha (package ka code nahi chalaya).
  · API: `POST /location/fixes` · address save me `pin` — source server tay karta hai (GPS par bina khiskaye = GPS_CONFIRMED,
    warna MAP_PIN bina accuracy, C70); purana app → LEGACY (C69); same pin dobara = purani pushti bani rahe · checkout
    `locationConfirmed` (false = 422) · har order ka location snapshot (placement transaction) · zone: khula ring 422 + where,
    MultiPolygon/holes save + serviceability · `/admin/store-location` (zone ke andar hi, gaon ki doori dobara, audit) ·
    `/admin/approach-points` (add/verify/reject, audit) · `/admin/locations/review` · rider ping India ke bahar reject ·
    `mapsUrl/navUrl` me DB ki value jaisi ki taisi (C74).
  · Web: GPS = watchPosition (maximumAge 0) 3 readings → best → server → map usi jagah → "यही सही जगह है"; >500 m → map gaon par;
    rounding hata; tiles + credit Global Admin se (C73), CSP host `MAP_TILE_ORIGIN`; checkout par chhota map + "इसी जगह डिलीवरी करें";
    admin `/admin/locations` (dukaan pin, jaanchne wale pin, approach points). Zone editor Feature/FeatureCollection/MultiPolygon leta hai.
  · App: bina native library chhota map (`MapPin`, `PinPreview`), Fused GPS se kai readings (`services/pin.ts`), pata form + checkout
    wahi flow, admin "Locations" screen. Maestro flow 03 naye flow par (map → "यही सही जगह है").
Files: docs/design/P2.5.md · migration 024 · shared-types geo.ts (+GEO-01..07) · api common/utils/india.ts, data/, modules/location/*,
  users, orders, service-area, tracking, zone-validate · test unit india.spec + zone.spec · int location.spec (LOC-01..09) ·
  web lib/map-tiles, client, data, MapPicker, PinPreview, AddressForm, Checkout, LocationsAdmin, ZoneEditor · app MapPin, services/pin,
  AddressForm, Checkout, Profile, AdminLocations · harness flow-location + GPS mock
DB: migration 024 — sirf CREATE TABLE / ADD COLUMN (NULL) / INSERT IGNORE settings. Purane order par koi asar nahi.
Test: shared-types 49/49 · api unit 159/159 · int 141/141 (LOC-01..09 naye) · lint/tsc api+web+app (0 error) · web build ✅ · E2E 24/24
  (checkout me map + "इसी जगह डिलीवरी" ka check chala) · harness smoke + flow-location + flow-rules + flow-rider-lang + flow-texts PASS ·
  360/1280 px: checkout, pata-map, /admin/locations — overflow 0, console error 0 · home JS 158.7 KB, HTML 24.9 KB.
  Sandbox note: `up.sh` purani copy (fb3) ka harness chalata tha — theek kiya; aaj ke saare harness flow current build par.
Kahan hai: sandbox v2-p2 · PC repo (git am) · push owner
Owner ko karna hai: push → vps-build + vps-deploy fbstaging (migration 024) → staging par Admin → Locations me dukaan ka pin
  map par pakka karna (K5) · asli gaon me phone se pin field test (sadak se door ghar).
Baaki / agla kadam: P2.6 Global Admin control plane. Rider ke do map + OSRM + self-host tiles = P5 (owner approval, C73).

## 2026-12-11 20:30 IST — P2.5a — AreaRules + PaymentRules + category/product niyam (A30/A31/A53)
Kya maanga gaya: P2.5 — ilaka, gaon ka samay picker me, min order, COD niyam, COD-band samay, category/product ka samay + dukaan ke ghante.
Kya kiya: ek niyam-engine `packages/shared-types/src/rules.ts` (web, app, API teeno ka ek sach): kram ilaka → gaon → zone → setting
  (NULL = upar se, 0 = kuch nahi); COD tabhi jab sab "haan" — global · category/product · vertical (prepaid) · ilaka/gaon · COD-band
  samay-khand (IST, aadhi raat paar) · trust/risk — pehli "nahi" ki ek wajah (hi/en) + khand khatam hone ka samay. Product → category
  → vertical → global (A53); dukaan band → cart me daal sake, checkout par "बंद — {समय} बजे खुलेगी"; dikhne wala samay = gaon ka aur
  item ka jo zyada. Server quote aur POST /orders dono me check (POST /orders wahi `build` chalata hai).
  Web: checkout COD band ho to wajah + UPI par switch, band item ki line; gaon picker me "कम से कम N मिनट · ₹X से ऊपर" (km hata,
  area page ka km card bhi); admin gaon ki "Rules" row (gaon ke niyam + ilake), category form me COD/samay/ghante, naya page
  /admin/cod-windows (nav "COD off times"); product card par "अभी दुकान बंद है — 8 बजे खुलेगी" (browser me naapa — card cached hain).
  App: picker me samay/min, checkout COD wajah + band item, admin gaon niyam, naya "COD off times" screen, product tile par band ki line.
  Concurrency fix: COD-khand ki query order ke transaction (`trx`) me — alag connection maangne se 10 saath ke order par pool bhar gaya tha.
Files: docs/design/P2.5.md · migration 023 · shared-types rules.ts (+test RULES-01..09) · api serviceability/service-area/catalog/quote ·
  test/integration/rules.spec.ts (RULE-01..07) · web Checkout, VillagePicker, area page, VillageRulesPanel, VillagesAdmin, CategoriesAdmin,
  CodWindowsAdmin, ShopClosedNote · app VillagePicker, Checkout, AdminVillages, AdminCodWindows, ProductTile
DB: migration 023 — sirf ADD COLUMN/CREATE TABLE (localities, cod_blackout_windows; NULL default = purana bartaav). Deploy backup leta hai.
Test: shared-types 42/42 · api unit 155/155 · int 132/132 · web tsc/lint/build ✅ · E2E 24/24 · harness smoke + flow-rules PASS ·
  360 + 1280 px: /admin/villages, /admin/cod-windows, /admin/categories, /sabzi — overflow 0, console error 0 · home JS 158.7 KB, HTML 24.9 KB
Kahan hai: sandbox v2-p2 · PC repo (git am) · push owner
Owner ko karna hai: push v2-p2 → vps-build + vps-deploy fbstaging (migration 023 chalegi) → staging par gaon ke niyam/COD-khand try.
Baaki / agla kadam: P2.5b location §11 (pin confirm, DEVICE_FIX / PIN / APPROACH, India boundary, Zone Editor validation).

## 2026-12-11 16:40 IST — P2.4 slice 6 — 360 px admin fixes; #418 local par nahi mila
Kya kiya: 360 px par 7 page (customer /mera, /mera/partner, /mera/orders, home; admin dashboard, reports, orders)
  har element ki right edge naapi — page scroll 0, console/hydration error 0 (browser timezone IST aur New York dono).
  #418 (P2_PLAN, purane Next 15 build par) Next 16 build me local par nahi aaya — staging par phir dekhna.
  Theek kiya: admin dashboard + reports ki 3-column tables 360 px par poori dikhti (TableWrap `compact`, pehle 640 px
  zabardasti → sirf pehla column dikhta tha) · "Villages" ginti ka galat label → "Villages with orders" · khaali list par
  "None yet" · teeno headings hi/en · header search placeholder chhota (360 par kat-ta tha): "सामान खोजें".
Test: web lint ✅ · E2E 24/24 · 360 px audit 7/7 page overflow 0, error 0
Kahan hai: sandbox → PC repo (neeche)

## 2026-12-11 17:30 IST — P2.4 slice 5 — rider panel Hindi (C28) web + app; staging 50eb6ad
Kya maanga gaya: owner ne staging deploy kiya (50eb6ad). P2.4: staff screens dono bhasha, rider default Hindi.
Kya kiya: staging jaancha — health ok (commit 50eb6ad), /content/i18n chalu, bina login PUT /admin/texts = 401; CI
  api/web ✅, emulator 03 GPS ek baar ❌ (pehle 2 baar ✅) → fail par screen ke texts table me aayenge + app ab
  override list same ho to re-render nahi karta. Rider panel: web `staffLang(role)` + toggle (`fb_staff_lang`),
  rider nav/status/table Hindi; app `useRiderDict` + rider toggle + DeliveryStack titles; app hi.ts me 33 kami lines
  jodi. Staff shell background white (C68). Emulator flow 04 ab Hindi default + EN switch bhi jaanchta hai.
Files: web/src/{lib/session.ts, lib/data.ts (getMe cache), app/api/prefs/route.ts, lib/client.ts, app/(app)/layout.tsx,
  components/admin/{StaffNav,StaffLangToggle (+)}.tsx, components/delivery/RiderPanel.tsx, app/(app)/delivery/
  {earnings,history}/page.tsx, lib/i18n/ns/staff.ts} · api i18n-keys.ts (regen) · mobile/src/{store/lang.tsx,
  services/storage.ts, i18n/{hi,en,appEn}.ts, components/LangToggle.tsx, navigation/DeliveryStack.tsx,
  screens/delivery/*.tsx} · e2e flow 04 · harness flow-rider-lang.cjs (+) · docs
DB: koi badlav nahi
Test: web lint + build ✅ · E2E 24/24 · rider web 360 px: Hindi default (lang=hi, "डैशबोर्ड"), EN toggle → "Dashboard",
  console error 0, overflow 0 · app harness flow-rider-lang PASS (Hindi → EN → हिं) · mobile tsc ✅ · api tsc ✅
Kahan hai: sandbox → PC repo (neeche) · staging 50eb6ad
Owner ko karna hai: push + staging deploy
Baaki / agla kadam: admin/supervisor screens Hindi (bada — tukdon me) · 360 px list · #418

## 2026-12-11 15:30 IST — P2.4 slice 4 — text override (A32) web + app; JS budget 160 (C66)
Kya maanga gaya: owner 12:52 — JS budget 160 KB (Next 16 + saare features). P2.4 me text override.
Kya kiya: migration 022 `i18n_overrides` (sirf naya table) · API public GET /content/i18n + owner GET/PUT/DELETE
  /admin/texts (sirf GLOBAL_ADMIN; plain text; anjaan key 404; audit set/reset) · allowlist 556 line web shabdkosh se
  generated · web: dict + pickNs dono par lagta hai, layout wahi list browser ko deta hai (hydration error 0) ·
  app: start par laata + offline copy · Text / शब्द screen web + app · measure-home hard 160 · C66 register.
Files: api/src/database/migrations/022_i18n_overrides.sql (+), api/src/modules/content/{text-overrides.service.ts (+),
  i18n-keys.ts (+, generated), content.controller.ts, content.module.ts}, api/test/integration/texts.spec.ts (+),
  web/{scripts/build-i18n-keys.mts (+), src/lib/i18n/{overrides.ts (+), pick.ts, index.ts}, src/components/
  {TextOverrides.tsx (+), admin/TextsAdmin.tsx (+)}, src/app/{layout.tsx, (app)/layout.tsx, (app)/admin/texts (+)},
  e2e/shop.spec.ts}, mobile/src/{store/lang.tsx, services/storage.ts, screens/staff/AdminTexts.tsx (+),
  navigation/StaffStack.tsx, screens/staff/Menu.tsx}, shared-types/src/text-overrides.ts (+), harness flow-texts.cjs (+)
DB: migration 022 (additive, naya table) — staging/live par deploy ke migrate se; backup pehle (deploy script)
Test: shared-types 33/33 · api unit 155/155 · int 125/125 (I18N-01..07 naye) · web lint + build ✅ · E2E 24/24
  (admin text badle + reset) · local par override → web (18 बटन) + app harness (screenshot) me dikha, console error 0 ·
  app harness flow-texts PASS (search, save, changed, reset, overflow 0) · mobile tsc ✅ · home JS 158.4 KB
Kahan hai: sandbox → PC repo (neeche) · staging f205008
Owner ko karna hai: push + staging deploy (migration 022 chalegi)
Baaki / agla kadam: rider panel Hindi (staff i18n) · 360 px · #418

## 2026-12-11 07:30 IST — P2.4 slice 3 — home JS 175 → 158 KB (C66: 150 rakhna hai)
Kya maanga gaya: owner 06:00 — home JS budget 150 KB hi (C66 tay). Staging f205008 par deploy (owner).
Kya kiya: shabdkosh 39 namespace file me (hi + en saath); browser components sirf apne namespace lete hain
  (pickNs) — pehle dono bhasha ka poora shabdkosh (17 KB gzip) home par aata tha. 6 sheets pehle tap par load.
  `import { type Lang }` → `import type` (side-effect import poora shabdkosh khinchta tha).
  Source map se naapa: framework ≈ 141 KB, apna code ≈ 15–17 KB.
Files: apps/web/src/lib/i18n/{ns/*.ts (+39), hi.ts, en.ts, widen.ts (+), pick.ts (+)}, 38 client components,
  components/{header/AddressSheet,header/ProfileSheet,BuySheet,BagSheet,RailSoonSheet,AutoLocatePrompt}.tsx (+),
  lib/cart-api.ts (+) · docs
DB: koi badlav nahi
Test: hi/en shabdkosh split se pehle/baad JSON same ✅ · web lint + tsc + build ✅ · E2E 24/24 · lazy sheets click
  test 4/4 (profile, address + gaon list, buy, bag), page error 0 · home JS 175.1 → 158.1 KB, HTML 24.8 KB
Kahan hai: sandbox → PC repo (neeche) · staging f205008 (CI api/web ✅, android chal raha tha)
Owner ko karna hai: push · 150 ke liye feature-faisla (neeche)
Baaki / agla kadam: text override (022) · rider panel Hindi · 360 px · #418

## 2026-12-11 04:30 IST — P2.4 slice 1–2 — rang ek source (page + card pure white), home halka, sitemap bug theek
Kya maanga gaya: P2.4 (design note). Owner 04:00: "website background aur card pure white" (C68).
Kya kiya: design-tokens.ts ek source (web CSS generated + Tailwind + app + colors.xml); page/card #FFFFFF; button/icon/
  product card ke lambe class → chhoti CSS class; photo ke fallback tile ab page data me nahi; sitemap + llms.txt
  dynamic (build-time 3-URL bug — staging wali shikayat yahi thi).
Files: packages/shared-types/src/design-tokens.ts (+), test/design-tokens.test.js (+), scripts/build-tokens.mjs (+),
  apps/web: styles/{tokens.css (+), globals.css}, tailwind.config.ts, components/{ui,icons,product,ProductVisual,
  ProductArt (+),SafeImg,cart-buttons,Checkout,DeliveryTimer,VillageStrip}.tsx, app/{layout,manifest,sitemap}.ts,
  llms.txt/route.ts · apps/mobile: theme/tokens.ts, colors.xml · docs (P2.4.md, C68, ENGINEERING)
DB: koi badlav nahi
Test: shared-types 32/32 · web lint + build ✅ · web E2E 24/24 (mobile 12 + desktop 12) · mobile tsc ✅ · harness smoke
  ✅ · 360/1280 screenshot khud dekhe (web + app), h-scroll 0 · home (staging data, gzip-6) 22.6 → 20.5 KB ·
  local sitemap 3 → 416 URL
Kahan hai: sandbox → PC repo (neeche commit) · push baaki · staging 1fb2a90 · live f045436
Owner ko karna hai: push · C66
Baaki / agla kadam: text override (migration 022) · rider panel Hindi · 360 px list · #418

## 2026-12-11 03:10 IST — P2.0 CI + Android emulator E2E — API/web CI pass; emulator 01–02 pass, 03–04 test ki galti theek; P2.4 design note
Kya maanga gaya: owner APK khud test nahi karega — mobile testing kisi aur tareeke se, kam token/samay (C67).
Kya kiya: GitHub Actions me Android 13 emulator + Maestro (flows 01–04 + notification channel + crash/logcat jaanch);
  nateeja commit comment + commit status `mobile-e2e` (Actions screen ke bina padhne layak). CI (lint/test/build) fail
  ho to log ki aakhri 80 line commit comment me. Purana Hostinger deploy job hataya (deploy sirf VPS se, C05).
  Pehle run (b2b653c): emulator 01 guest + 02 customer login ✅, 03 GPS ❌ (emulator ko ek hi baar location gayi; app
  taaza fix maangta hai), 04 rider ❌ (assert ki galti — Maestro poora text milata hai, rider "Off duty" par tha).
  ⚠️ Scrub step folder naam ke space par toota (exit 123) → artifact me staging test OTP reh gaya ho sakta hai.
  Owner ne dono run ke artifact delete kiye; faisla (11 Dec 03:04): OTP badalne ki zaroorat nahi (staging-only, kuch
  minute hi raha). Fix 4239ffd: scrub space wale naam par bhi chalta hai + aakhri jaanch, bacha to artifact upload nahi;
  har 2 s GPS fix; flow 03/04 assert theek. Git history scan: asli staging OTP repo me kahin nahi (sirf test fixtures).
  API CI 7da0782 par pass (b2b653c wala ek baar ka fail dobara nahi dikha).
  P2.4 design note `docs/design/P2.4.md`.
Files: .github/workflows/{deploy,mobile-e2e}.yml, apps/mobile/e2e/** , docs/design/P2.4.md
DB: koi badlav nahi
Test: CI api ✅ web ✅ (7da0782) · emulator 01 ✅ 02 ✅ 03/04 fix ke baad agla run · scrub local test (space wala path) ✅
Kahan hai: PC repo 4239ffd (push baaki) · staging 1fb2a90 · live f045436
Owner ko karna hai: `git push origin v2-p2` · Claude GitHub App sirf Fatanpur_Bazaar repo par install (tab Claude khud
  v2-* push karega) · C66 jawab
Baaki / agla kadam: emulator run ka nateeja padhna → P2.4 build

## 2026-12-10 23:55 IST — P2.0 Platform upgrade — sandbox me bana + test pass; staging + emulator baaki
Kya maanga gaya: owner (22:06) — alag security hotfix nahi, P2.0 ko prathmikta.
Kya kiya: Node 26 LTS (engines, CI, Docker `node:26-bookworm-slim`; Dockerfiles ab git me — C65) · API: NestJS 11.2.12,
  Socket.IO 4.8.4, sharp 0.35.6, zod 4.6.7 (env.ts `error` option), proxy-addr/multer/ws/engine.io aadi patched ·
  API image me `apps/api/node_modules` bhi copy (warna image me sharp hi nahi tha — Docker test me pakda) · Web: Next 16.5.1
  + React 19.2.9, `middleware.ts` → `proxy.ts` (Node runtime, `node:net` isIP), route config re-export hataya,
  `scripts/measure-home.cjs` (budget naap), E2E spec ke purane selectors theek · App: React Native 0.88.2 (New Architecture),
  React 19.3, Gradle 9.4.1/AGP 9/Kotlin 2.2, compileSdk 37 (targetSdk 36), MainApplication naye ReactHost par, GPS library
  `@react-native-community/geolocation` (`services/geo.ts`, Fused), Firebase 27 modular API, keychain 11 aur baaki libraries,
  mobile lockfile theek (`npm ci` chalta hai), mobile eslint config · harness mocks naye APIs ke liye.
  Faisle: C62 ✅ (owner: hotfix nahi) · C66 🟡 naya (home JS 146 → 175 KB, Next 16 framework — owner se sawaal).
Files: 52+ (dekho commits) — package.json/lockfiles, infra/docker/*, apps/web/src/proxy.ts, apps/mobile/android/*, apps/mobile/src/services/{geo,fcm,location}.ts,
  docs/design/P2.0.md, docs/ENGINEERING.md, docs/TEST_REPORT.md §14, apps/mobile/BUILD-ANDROID.md, docs/DECISIONS_AND_CONFLICTS.md
DB: koi migration nahi.
Test (asli, sandbox): shared-types 26/26 · api unit 155/155 · api int 118/118 · web build ✅ · web E2E 24/24 (360 Pixel 5 + desktop) ·
  home 0 h-scroll, 0 console error · harness smoke + partner + records 10/10 · release APK ✅ 35.2 MB, 16 KB 15/15 ·
  Docker API + web images build + boot ✅ · npm audit root 0. Emulator/phone + staging: ABHI NAHI (sandbox me KVM nahi).
ADMIN-GUIDE-HINDI: koi badlav nahi (admin ko dikhne wala kuch nahi badla).
Kahan hai: sandbox commits 3cf65f5 · 31cf32b · a0819dc · 31e09fc · (docs) → PC repo v2-p2 (git am/fetch) · push owner (is session ko GitHub push ki ijazat nahi).
Owner ko karna hai: (1) `git push origin v2-p2` · (2) staging: `vps-build fbstaging v2-p2` → `vps-deploy fbstaging sha-<tag>` ·
  (3) PC par APK build + emulator checklist (DEV_LOG ke neeche wali entry ke saath diya) · (4) C66 par jawab.
Baaki / agla: staging par har role test (Claude) → owner haan → production; phir P2.4.

## 2026-12-10 20:30 IST — P2.0 shuru — sync + baseline + design note; live par security bug mila
Kya maanga gaya: v3.1 ke saath kaam shuru — docs padho, PC repo se sync, baseline, status, P2.0 design note.
Kya kiya: Project Instructions, ALGORITHMS_V2, DECISIONS, CLAUDE.md, DEV_LOG, ENGINEERING, ASSUMPTIONS padhe. PC `v2-p2` (f4a99ed)
  sandbox me (git bundle). Sandbox me MariaDB/Android SDK/Playwright pehle se nahi the → MariaDB 10.11.14, Node 24.24.0 + 26.15.0,
  Chromium install kiye. Baseline chalayi. `docs/design/P2.0.md` likha. Register me C62–C65.
Status sudhaar (pichli entry purani thi): P2.3 **push ho chuka** (origin/v2-p2 = f4a99ed) aur **staging par hai**
  (staging-api health commit 0ba5557). Live = f045436 (`main`).
Mila (chhupaya nahi): (1) ⚠️ live + v2-p2 par next 15.5.4 — CVE-2025-55182/66478 RCE; `npm audit` prod: 5 critical, 16 high (C62);
  (2) `infra/docker/*`, `infra/ci/docker.yml`, `.dockerignore` PC par untracked (C65); (3) mobile `package-lock.json` package.json se
  mel nahi khata (`npm ci` fail); (4) mobile lint ka eslint config hi nahi; (5) home JS ~161 KB gzip (hard 150 se upar);
  API RSS staging 161 / live 184 MB (budget 150).
Files: docs/design/P2.0.md (+) · docs/DECISIONS_AND_CONFLICTS.md (C62–C65) · docs/DEV_LOG.md
DB: koi badlav nahi.
Test (baseline, purane versions): shared-types 26/26 · no-spread OK · api lint 0 error · api unit 155/155 · api int 118/118 ·
  web tsc + eslint + build ✅ · mobile tsc ✅ · mobile lint ❌ (config nahi) · harness smoke ✅ (0 error, 0 h-overflow) ·
  web home 360 + 1280 ✅ 0 h-overflow.
Kahan hai: sandbox commit · PC repo v2-p2 · push (v2-p2).
Owner ko karna hai: C62 (security hotfix pehle?) par jawab · P2.0 design note par "haan".
Baaki / agla: haan milte hi P2.0 slice 0/1 → … (design note §7).

## 2026-12-10 IST — Khule sawaal band — payout manual, product-level samay/COD, saare default pakke
Kya maanga gaya: owner ne bataya payout seller/worker/delivery boy/rider ko admin 24–48 h me manually bhejega; delivery samay,
  dukaan ka samay aur COD admin har category AUR har product par set kar sake; baaki sawaal Claude khud confirm kare.
Kya kiya: C60 (manual payout + ledger + 24 h yaad / 48 h alert + "भेज दिया" audit), C61 (product → category → vertical → global;
  "अभी दुकान बंद है — {समय} बजे खुलेगी"; samay = gaon aur product me jo zyada). Register ke saare purane default ✅; K1–K7 band
  (K5 = owner ka data-kaam, sawaal nahi). MASTER §3/§5.2/§7/§8/§18/§19, ALGORITHMS A41/A53, FIRST_PROMPT step 4.
Files: docs/MASTER_INSTRUCTIONS.md · docs/DECISIONS_AND_CONFLICTS.md · docs/ALGORITHMS_V2.md · docs/FIRST_PROMPT.md · docs/DEV_LOG.md
Kahan hai: sandbox commit · PC repo v2-p2 · push owner (VM me GitHub login nahi).
Owner ko karna hai: Instructions box me naya MASTER paste; PC se `git push origin v2-p2`.
Agla: P2.0 Platform upgrade design note.

## 2026-12-10 IST — Instructions v3.1 — owner ke edits jaanche, takraav hataye, 4 faisle liye
Kya maanga gaya: owner ne v3 instructions edit karke dale (Cashfree se saare online payment, customer care hub, seller ring alert,
  bada location/maps section, Node 26/Next 16/RN 0.88, image 15–20 KB, building material 8 h/24 h slot, category COD + store hours,
  referral ₹10, code ka dhancha/safai, Claude push kare) — "check karke lo".
Kya kiya: versions web se jaanche (Node 26 Oct 2026 se LTS; RN 0.82+ sirf New Architecture; Next 16 me middleware→proxy, next lint
  hata, sync cookies hata). 16 naye takraav C44–C59 register me. Owner se 4 faisle: UPI direct Cashfree live hone tak (C44) ·
  rider active order ke customer ko in-app call (C45) · upgrade ABHI, P2.4 se pehle → naya P2.0 (C47) · Claude sirf v2-pN push
  (C48). MASTER_INSTRUCTIONS v3.1 (numbering theek, owner ka maps section §11 me poora, duplicate/ulte niyam hataye),
  ALGORITHMS_V2 Part 3 (A52 location · A53 category COD + store hours · A54 category slots · A55 seller ring · A56 Cashfree ·
  A57 customer care · A58 upgrade). K1 (600×600, 15–20 KB) aur K3 (bike taxi flag) band; naye K6, K7.
Files: docs/MASTER_INSTRUCTIONS.md · docs/ALGORITHMS_V2.md · docs/DECISIONS_AND_CONFLICTS.md · docs/FIRST_PROMPT.md · docs/DEV_LOG.md
Test: docs only. Kahan hai: sandbox commit · PC repo v2-p2 · push (owner ne ab Claude ko feature branch push ki ijazat di).
Owner ko karna hai: Instructions box me v3.1 dobara paste (purana edited text hata kar); K4/K6/K7 + 🟡 faisle.
Agla: P2.0 Platform upgrade design note.

## 2026-12-08 (raat) IST — Instructions v3 — saare prompt/faisle padh kar ek takraav-mukt MASTER_INSTRUCTIONS
Kya maanga gaya: shuru se aaj tak ke saare instruction, prompt, chat padh kar ek polished end-to-end instruction; Global Admin se
  sab kuch edit/disable/remove; insaan + AI hacker se suraksha; mobile-first kam click; dev diary file; kahan kya paste karna;
  Cowork ka pehla prompt.
Kya kiya: v1 BUILD prompt, v2 instructions, 13 project docs, repo ASSUMPTIONS + LOCKED docs, current code padha → 43 takraav
  mile → `DECISIONS_AND_CONFLICTS.md` (✅ owner ke faisle, 🟡 sujhaye default). `MASTER_INSTRUCTIONS.md` (Project Instructions),
  `ALGORITHMS_V2.md` (A1–A27 ⚡v2 override ke saath + A28–A51 naye), `PROJECT_DESCRIPTION.md`, `CLAUDE.md`, yeh DEV_LOG,
  `SETUP_PASTE_GUIDE.md` + `FIRST_PROMPT.md`. Naya sub-phase P2.6 (Global Admin control plane + public number hatana).
Files: docs/MASTER_INSTRUCTIONS.md · docs/ALGORITHMS_V2.md · docs/DECISIONS_AND_CONFLICTS.md · docs/DEV_LOG.md ·
  docs/PROJECT_DESCRIPTION.md · docs/SETUP_PASTE_GUIDE.md · docs/FIRST_PROMPT.md · CLAUDE.md (sab naye) — code nahi badla.
Test: docs only — cross-check script se takraav dhoondhe (ads, km, phone, MRP, ETA formula).
Kahan hai: sandbox commit · PC repo (branch v2-p2) · push owner karega.
Owner ko karna hai: Project Instructions + Description paste (SETUP_PASTE_GUIDE), 🟡 default par haan/badlav, push.
Agla: P2.4 (FIRST_PROMPT).

## 2026-12-08 IST — Instructions update — ads hataye, gaon ka delivery samay, default seller, min order + COD niyam
Kya maanga gaya: project se ads poori tarah hatao; admin gaon ka delivery samay tay kare jo picker me gaon ke saamne dikhe;
  default seller "Fatanpur Bazaar" (saare maujooda product/stock uske); gaon/ilaka-wise min order + COD off; IST samay-khand me
  poore project me COD band (jaise 8–10 PM, 5–8 AM), us samay sirf online payment.
Kya kiya: PROJECT_INSTRUCTIONS_V2 me §1.1–1.4 + faisle; code me koi ad SDK pehle se nahi tha (grep se pakka).
Kahan hai: project doc `claude/PROJECT_INSTRUCTIONS_V2.md` (ab MASTER_INSTRUCTIONS me mila).

## 2026-12-08 IST — P2.3 Records — har write request ka activity log + audit search
Kya kiya: migration 021 (`activity_logs`, retention setting owner-only, `audit_logs.created_at` index — additive);
  `ActivityMiddleware` (response ke baad, 401/403 bhi, body scrubbed); `GET /admin/activity-logs` sirf GLOBAL admin; audit-logs me
  date/phone/role filter; cleanup cron retention; web `/admin/audit` 2 tab (phone par cards); app "Records" screen
  (tab switch crash + number-pad date + stale response theek kiye); harness `FB_API_LOCAL` + `flow-records.cjs`.
Test: API unit 155/155 · integration 118/118 (ACT-01..08 naye) · web build+lint · mobile tsc · harness 10/10 · web 8/8 (360 + 1280).
Kahan hai: sandbox b7ee65d · PC repo 0ba5557 (v2-p2) · push + staging deploy BAAKI (approval).

## 2026-12-08 IST — App parity + app-web-harness (bina APK app test)
Kya kiya: app me partner apply, Partner applications, owner Features screen, referral/partner flags; checkout ka toota Rx link
  hataya. `tools/app-web-harness` (Vite + react-native-web + Playwright, CORS proxy). Pehla flow pass (home → login → partner form).
Owner faisle (8 Dec): one product card + offers + auto best seller; weekly/monthly plan; shop-wise + dukan patti; doctor
  consultation web + app; testing har badlav par harness se, APK sirf release se pehle.
Kahan hai: PC repo 969b2ce (v2-p2).

## 2026-12-07 IST — P2.1 roles + P2.2 feature flags → staging; staging test logins
Kya kiya: SELLER/WORKER roles + `partner_applications` (migration 019); staging-only `TEST_LOGIN_*` (live par boot error);
  OTP box 6 → 6–8 ank (web + app); feature flags (migration 020, sirf global admin, OFF = 404 + sitemap se gayab);
  staging par khud browser + API test (partner flow 25/25).
Kahan hai: staging sha-5447b00. Mile issues: app/login par public phone, home 61 KB, hydration #418, 360 px cut-offs → P2.4/P2.6.

## 2026-12-07 IST — P0/P1 poore — off-site backup, monitoring, restore drill
Kya kiya (owner ne commands chalayi, Claude ne read-only verify): Google Drive encrypted off-site (roz 02:15 IST, 30 din),
  `vps-health` har 5 min, Netdata (srv2195333.hstgr.cloud), restore drill PASS. Baaki: alert mail (Gmail App Password).

## 2026-12-06 IST — VPS + migration — fatanpurbazaar.com VPS par LIVE (23:57 IST)
Kya kiya: M0 baseline; ufw, fail2ban, swap, Nginx, 3 isolated Docker stacks; data copy; DNS cutover; SSL. v2 master plan.

## 2026-11-12 IST — Pehla update live (shared hosting) + seed incident
Deploy ne `seed` chalaya (4 FAQ jude) → niyam: **deploy kabhi seed nahi**. Order alerts system live.

## 2026-11-10/11 IST — Play Store audit + fixes
RN 0.76.5 → 0.81.6, targetSdk 36, 16 KB pages (12/12 lib pass), account delete (app + `/v1/khata-band`),
  Play review login (`PLAY_REVIEW_*`, ek number, 24/24 test).

## 2026-11-02 IST — Real-time order alerts + Global Admin alert config
Rapido jaisa rider alert (accept/reject), admin info alert, escalation, 27 settings global admin se (36/36 test).

## 2026-10-23..11-01 IST — Android app rounds
Poora admin panel app me, API contract bugs, login navigator bug, bhasha toggle, gaon list se km hataya, address hints hataye (owner).

## 2026-10-17 IST — Website + API launch (Hostinger shared)

## 2026-10-02 IST — Broadcast delivery (pool) + grid
Owner faisla: order seedha rider pool me ("मैं ले रहा हूँ", race-safe), admin manual fallback; grid 3/4/5/6. Int 90/90.

## 2026-09 — v1 build (P1–P14) + design rounds
v1 BUILD prompt ke 14 phase; ASSUMPTIONS A–K: Hindi-first, warm ivory design, sirf selling price (MRP/% hataya),
  main admin (global admin) model, Cashfree keys panel me encrypted, footer chhota, pata sirf gaon list se, AI naam kahin nahi.
