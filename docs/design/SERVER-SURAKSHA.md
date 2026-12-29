# Server ki suraksha aur RAM

30 Dec 2026. Owner ne ek jagah se saare project ke liye ModSecurity (rasta A) aur RAM kam karna manzoor kiya.
Chaar script `infra/vps/` me hain. Har ek `bash <naam>.sh` se bina kuch kiye apni madad dikhati hai. Chalata owner hai.

## 1. Kram
Ek baar me ek. Har ek ke baad website, API aur Shrigwal khol kar dekhna.

| # | Kaam | Command | Wapas |
|---|---|---|---|
| 1 | Pehredar naya karo (website me anjaan program ki khabar) | `bash vps-monitor.sh install` | purani file git me |
| 2 | RAM aur container ki seema | `bash vps-ram.sh apply` | `bash vps-ram.sh undo` |
| 3 | ModSecurity | `bash vps-waf.sh install` | `vps-waf off` |
| 4 | SSH: sirf chaabi | `bash vps-ssh.sh dekho`, `band`, `pakka` | `bash vps-ssh.sh kholo` |

## 2. ModSecurity (`vps-waf`)
- Nginx ke `http` hisse me ek hi line: is Nginx ki har site par lagta hai, aage aane wali par bhi. Package Ubuntu ke apne hain (ModSecurity 3.0.14, OWASP CRS 3.3.8).
- Shuru me **sirf likhta hai**, kisi ko rokta nahi. Ek apvaad: React/Next.js se command chalane wala hamla har site par pehle din se rukta hai.
- 7 din baad `vps-waf report`. Galat pakad ho to `vps-waf allow <site> <niyam> <raasta>`, phir ek-ek site par `vps-waf block <site>`. Kram: staging, live website, live API, phir Shrigwal.
- Log me header, cookie, body nahi likhe jaate. 14 din rehta hai.

Naapa (Ubuntu 26.04, Nginx 1.28.3, server jaisa hi version): teeno Nginx process milakar 19 MB se 125 MB; paanch baar reload par bhi wahi.
App ki 19 kahaniyan aur website ke 26 test iske peeche se chale: asli istemal par **0 galat pakad**.
Ye taala naye version ka badla nahi hai: chhed ka ilaaj package badalna hi hai.

## 3. RAM (`vps-ram`)
| Kaam | Asar |
|---|---|
| Do khaali database (`shrigwal`, `badshahpurbazaar`) band; pehle ginta hai ki 0 table hain | ~165 MB |
| Netdata: ML aur bekaar plugin band, 2 second me ek naap | naapa: 122 se 86 MB, CPU aadha. Server par wo 388 MB tak badh gaya tha |
| Staging database 256 se 96 MB | ~150 MB |
| Har container ki RAM seema, health jaanch 15 ki jagah 30–60 second, website ka test `robots.txt` se | ek project doosre ki RAM nahi kha sakta |
| 2 GB swap | bheed me kuch band na ho |

Shrigwal ka chalta MySQL (559 MB) sabse bada hai. Wo us project ki apni setting hai, isliye yahan nahi chhua.

## 4. Website ke container par taala (isi script me)
- **Bahar ka internet band.** Website ko sirf API chahiye. Koi andar aa bhi jaaye to hamare server se doosron par hamla nahi kar sakta.
- `/tmp` se program nahi chalta, saare Linux adhikaar hataye, process ki ginti seemit.
- Pehredar har 5 minute dekhta hai ki website ke andar node ke siva kuch to nahi chal raha.

## 5. HTTP/3
Server ke Nginx me hissa maujood hai. `listen 443 quic`, ek header aur ufw 443/udp chahiye. Abhi nahi: alag "haan" par.
