# georoute — one road-routing service (all India) for every project on the VPS

Rider maps need a real road route, not a straight line. This is ONE Valhalla service in `/srv/georoute`, shared by all
projects (Fatanpur, Badshahpur, …) — C143. Tiles: OpenStreetMap, whole India.

- **Built off the VPS:** GitHub Actions (`.github/workflows/geo-tiles.yml`) builds the tiles (needs ~10 GB RAM) and publishes
  a release `geo-<date>-india`. Change `tools/geo/REGIONS` (or run the workflow) to rebuild — e.g. monthly for new roads.
- **Small on the VPS:** tiles are one memory-mapped file; only the parts a route touches are read. RAM cap 512 MB
  (`GEO_MEM`), CPU 1, cache 128 MB, routes ≤ 100 km. Disk ~5–8 GB per version (current + previous kept).
- **Private:** no public port, no domain. Projects reach it as `http://georoute:8002` on the internal docker network
  `georoute` (no internet). A project elsewhere would need a domain (e.g. `geo.shrigwal.com` behind Nginx + key) — add then.
- **Safe fallback:** if it is off or slow, the rider map shows the labelled straight line (`routing_provider` STRAIGHT).
- **Watched:** `vps-health` runs `/srv/georoute/health-check` every 5 min (down, OOM, test route fails → mail).

## Owner's steps
```
bash /srv/fbstaging/src/infra/shared/georoute/georoute.sh install      # latest geo-* release → unpack → start → test route
/srv/georoute/bin/georoute.sh attach fbstaging                          # staging API joins (restarts ~5 s)
/srv/georoute/bin/georoute.sh status
# staging Global Admin → Integrations: Road routing = VALHALLA (URL already http://georoute:8002)
/srv/georoute/bin/georoute.sh set GEO_MEM 768m                          # only if status shows RAM near the cap
/srv/georoute/bin/georoute.sh rollback | uninstall
```
Production: `attach fatanpurbazaar` only after staging is checked (owner's approval).
