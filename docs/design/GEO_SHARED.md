# Shared map + routing service ("fb-geo") — design note (18 Dec 2026)

Owner (18 Dec): one map/routing service for **all** projects (Fatanpur Bazaar, Badshahpur Bazaar, and the next ones),
covering **all of India**, that loads only what a request needs: no wasted RAM, and still smooth and accurate.

## Choice

| Part | Tech (free, open source) | Why it fits "load only what is needed" |
|---|---|---|
| Road routing (rider route, distance, ETA) | **Valhalla** (motorcycle + auto profiles) | Its road graph is stored as small geographic tiles inside one archive (tar) that is memory-mapped. A tile is read only when a route reaches it, so a Pratapgarh route touches a few tiles, not all of India. Each request picks a vehicle profile; no separate graph per profile. |
| Map pictures (website + app maps) | **PMTiles** — one India vector-tile file (Protomaps OSM build), served as a static file | MapLibre (web and app) asks for byte ranges of just the tiles on screen. No tile server, no database, almost no RAM. |
| Not used | OSRM | It loads its whole prepared dataset into RAM, unless run with `--mmap`, which is much slower once data is read from disk. One road graph also serves one vehicle profile. Valhalla avoids both. |

## Shape on the VPS

- Its own Docker Compose project `geo` (like the other projects), its own internal network `geo_net`. Each project's API joins
  `geo_net` and calls `http://geo-router:8002` — **no public port**. Map tiles go out through the shared Nginx at
  `tiles.<domain>` (or one `maps.` host), with long cache headers.
- One data volume: `india.valhalla.tar` + `india.pmtiles` + a version file. All projects read the same files; a second
  project adds **zero** extra RAM for data.
- Limits so one project cannot starve another: container memory limit (e.g. 1.5 GB to start; measured, then set),
  CPU share, request timeout and maximum route distance per request, per-project key and rate limit at the API side.
- Health check + Netdata alert; if the router is down the apps fall back to the straight-line estimate with the label
  "सीधी रेखा का अनुमान — सड़क का रास्ता नहीं मिला" (MASTER §11.8). The site never breaks because of routing.

## Building the data (not on the VPS)

Building all-India tiles needs far more RAM than serving them, so the build runs **off the VPS**: in the sandbox or on the
owner's PC, from the free Geofabrik India `.osm.pbf` extract. Only the finished files are copied to the VPS. The plan is
a monthly rebuild, with a version file and an atomic swap (new dir → symlink flip → restart), and rollback to the
previous folder.

## Accuracy

- Rural roads missing in OSM → the approach point (P2.5b) and admin road corrections stay the source of truth for the
  last metres; routing ends at the approach point and the exact pin is shown separately (§11.9).
- Coordinates always DB → screen unchanged (§11.7); routing never moves a pin.

## Steps (each one needs owner approval — infra changes, MASTER §1.1/§1.15)

1. Build the India tiles off-VPS; measure the sizes (disk) and the RAM of a test router under Pratapgarh-area load.
2. Owner approval with those numbers: new `geo` project on the VPS (disk, RAM limit, Nginx `tiles.` host, DNS record).
3. Fatanpur API: an `IRoutingProvider` for Valhalla behind a switch in the Global Admin panel (off → straight line),
   rider's two maps use it (P5b). Badshahpur and later projects use the same provider code and the same service.
