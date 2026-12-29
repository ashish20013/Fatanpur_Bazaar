# Server ki suraksha: WAF aur HTTP/3 — plan (kuch bhi nahi lagaya gaya)

29 Dec 2026. Owner ne WAF aur HTTP/3 maanga. Dono Nginx me lagte hain, aur wahi Nginx is VPS ke doosre project bhi chalata hai. Isliye alag approval.

## 1. Pehle dekhna (sirf padhta hai, kuch badalta nahi)
```
nginx -v; nginx -V 2>&1 | grep -oE 'http_v3_module|modsecurity' ; ss -tulpn | awk '{print $1,$5,$7}'; docker ps --format '{{.Names}}  {{.Ports}}'; ufw status numbered
```
Isse pata chalega: Nginx HTTP/3 jaanta hai ya nahi, bahar se kaun se port khule hain, database sirf andar hai ya nahi.

## 2. WAF
| Rasta | Kya | Faisla |
|---|---|---|
| A. ModSecurity + OWASP niyam, pehle sirf "dekho aur likho" | Muft. Lagbhag 100–200 MB RAM (naapna baaki). Galat rok ka khatra: Hindi text, photo, webhook | **Salah.** 7 din sirf likhe, phir ek-ek hissa rokne par |
| B. Cloudflare saamne | Muft plan hai, HTTP/3 saath. DNS Cloudflare par jaayega, traffic unke server se guzrega | Owner ki pasand; niji data ke liye soch kar |

Kya badlega: Nginx me module aur sirf `fatanpurbazaar*` site par ek include. Kya nahi: doosre project, API, database. Risk: sahi grahak ruk jaaye. Rollback: include hatao, `nginx -t`, reload (1 minute).

## 3. HTTP/3
Sudhaar 30 Dec: server par Nginx 1.28.3 hai. Is version me HTTP/3 ka hissa hota hai, bas dekhna hai ki Ubuntu ne use saath banaya ya nahi:
```
nginx -V 2>&1 | grep -o http_v3_module; sshd -T | grep -E 'passwordauthentication|permitrootlogin'
```
`http_v3_module` dikhe to Nginx badalna nahi padega: `fatanpurbazaar*` site par `listen 443 quic`, ek header, aur ufw me 443/udp. Na dikhe to abhi rehne dein. Fayda kamzor 3G par thoda tez pehla panna.

Jo dekha ja chuka hai: bahar se sirf 22, 80, 443, 3478 aur 49160–49260/udp khule hain; saare database andar hain.

## 4. Kram
command ka nateeja → owner "A" ya "B" chune → staging par → 7 din → live, alag "haan" par.
