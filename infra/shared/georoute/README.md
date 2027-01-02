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

## mapswitch — which map is on, for every project (C253)
A second small container in the same setup (Node, 128 MB, no internet). Google's map is used first, inside Google's free share;
at 90 % of the month, or at the day's limit, every project moves to OpenStreetMap + this Valhalla, and back when Google's new
month begins (midnight in California: 12:30 or 13:30 in India).
- Google's free share belongs to the **billing account**, so all sites on that account must ask here. One that does not is not counted.
- It only counts; it never talks to Google. Each project's API asks `POST http://mapswitch:8010/v1/take` before each use. No answer = OSM.
- The count is in `switch-state/usage.db` and survives updates. Lost or new in the middle of a month: the days gone by count as used.
- A project may ask for a lower limit, never a higher one than 90 % and 2,000 a day; the lowest counts for all.
- A new project needs: `georoute.sh attach <project>`, its own project name in the calls, its own keys in the same Google Cloud project.
- Tests: `node --test switch.test.mjs` (Node 24 or newer).

## Owner's steps
```
bash /srv/fbstaging/src/infra/shared/georoute/georoute.sh install      # latest geo-* release → unpack → start → test route
/srv/georoute/bin/georoute.sh attach fbstaging                          # staging API joins (restarts ~5 s)
/srv/georoute/bin/georoute.sh status
# staging Global Admin → Integrations: Road routing = VALHALLA (URL already http://georoute:8002)
/srv/georoute/bin/georoute.sh set GEO_MEM 768m                          # only if status shows RAM near the cap
bash /srv/fbstaging/src/infra/shared/georoute/georoute.sh switch          # map counter: install or update only this one
/srv/georoute/bin/georoute.sh rollback | uninstall
```
Production: `attach fatanpurbazaar` only after staging is checked (owner's approval).
