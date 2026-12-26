# callrelay — one call relay (TURN/STUN) for every project

In-app audio/video calls need a relay when the two phones are behind mobile-network NAT (most village 4G).
This is ONE coturn service on the VPS, in its own folder `/srv/callrelay`, shared by all projects (C139).

- **Address:** `turn.shrigwal.com` (DNS A record → VPS IP), port 3478 UDP/TCP, relay ports 49160–49260 UDP (configurable).
- **Tenants:** every project AND environment has its own name + secret (`fbprod`, `fbstaging`, `<next project>`).
  Staging can never use production's secret; one can be revoked without touching the others.
- **Short-lived credentials only:** a project's server signs `expiry:tenant-user` with its secret (TURN REST scheme,
  `packages/shared-types/src/call/turn.ts`). Browsers/apps get only that pair, valid for one call. No permanent password
  ever reaches a client; the relay refuses anyone without a fresh signed pair.
- **Safety:** listens only on the public IP; never relays into private/internal networks; per-session and total bandwidth
  caps; RAM/CPU limits; no swap; separate from app containers. Docker host networking, so ufw decides what is open.
- **Watching:** `vps-health` runs `/srv/callrelay/health-check` every 5 min (mail when down, OOM, RAM ≥ 85 % of the limit,
  or incoming relay traffic ≥ 20 Mbit/s). `callrelay.sh usage` → traffic total + per tenant. Netdata shows the container.

## Owner's steps (staging first)
```
bash /srv/fbstaging/src/infra/shared/callrelay/callrelay.sh check        # compose, IP, ports free, ufw, DNS
bash /srv/fbstaging/src/infra/shared/callrelay/callrelay.sh install      # start + selftest (relay works, revoke works)
/srv/callrelay/bin/callrelay.sh loadtest 30 60                           # 30 voice-like sessions × 60 s: RAM, loss, sites
/srv/callrelay/bin/callrelay.sh add-tenant fbstaging                     # then fill staging's Global Admin → Integrations
/srv/callrelay/bin/callrelay.sh status | usage
/srv/callrelay/bin/callrelay.sh set RELAY_MEM 192m                       # if loadtest says RAM is short
/srv/callrelay/bin/callrelay.sh rollback                                 # stop + close ports + VERIFY closed
```
Hostinger panel firewall (if switched on): open the same ports there too.
