# Map + road routing — design note (18 Dec 2026, owner decision C121)

## Owner's decision (18 Dec)
- **Now:** routing lives **inside each project's own stack** (no separate shared project). Fatanpur Bazaar loads **only
  Uttar Pradesh**. Each later project (Badshahpur Bazaar, …) loads **only its own state(s)**.
- **All-India** only if a separate shared container is made later, which all projects would then use.
- Rule: whatever is fast, smooth and reliable.

## What we run (per project)
| Part | Choice | Why |
|---|---|---|
| Road route (rider map) | **Valhalla 3.9.3** (image pinned by digest), `motorcycle` costing | Road graph is stored as small tiles in one memory-mapped archive; a route reads only the tiles it passes through. RAM is capped by `max_cache_size` (128 MB of tiles). One graph serves every vehicle profile. |
| Map picture | unchanged: raster tiles from `map_tile_url` (Global Admin) | The app has no map SDK (light for 2–4 GB phones); vector tiles (PMTiles) would need one. Revisit in P12. |
| Not chosen | OSRM | It loads its whole prepared dataset into RAM; with `--mmap` it slows once data comes from disk. One graph per profile. |

## Shape
- `geo` service in `infra/vps/fatanpurbazaar/compose.yaml`, **profile `geo`** = off until installed. Internal `backend`
  network only (no host port, no internet), `read_only`, `no-new-privileges`, `mem_limit` (768 MB until measured), 1 CPU.
- API calls `http://geo:8002/route` when Global Admin sets `routing_provider=VALHALLA`, `routing_url=http://geo:8002`.
  Timeout, 10-min cache; any failure → straight-line estimate with its label (§11.8). The site never depends on it.
- Requests are limited to 2 points and 100 km (`service_limits`), so one bad call cannot eat the CPU.
- Deploys keep it: `vps-setup.sh` adds `--profile geo` only for a project that has tiles installed.

## Data (built OFF the VPS)
- `tools/geo/build-tiles.sh uttar_pradesh` — OSM state extract (download.openstreetmap.fr) → Valhalla tiles with the same
  pinned image → `geo-<date>-uttar_pradesh.tar.gz` (+ SHA256SUMS, VERSION). A border project: `build-tiles.sh up bihar`.
- `infra/vps/fb-geo.sh install <tar.gz>` (owner, on the VPS): checksum → `geo/releases/<ver>` → `current` symlink →
  start → test route; no answer → automatic rollback. `fb-geo.sh rollback`, `fb-geo.sh status` (RAM/CPU + test route).
- Monthly rebuild is enough (roads change slowly); rural roads OSM lacks are handled by approach points + admin fixes.

## Later: one shared all-India container
Same image and scripts with `india` instead of a state, one `geo` stack joined by every project's API network. Only if the
owner decides it — the per-project setup above does not need to change for that (only `routing_url`).

## Approvals still needed
1. Running the Valhalla build in the sandbox to measure UP tile size and serving RAM (auto mode stopped it: running a
   downloaded package's programs).
2. VPS: copy the tiles, install `fb-geo.sh` + the updated `vps-setup.sh`, `fb-geo.sh install` (staging first).
