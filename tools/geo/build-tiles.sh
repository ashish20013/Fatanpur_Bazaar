#!/usr/bin/env bash
# Road routing tiles (Valhalla) for the SHARED geo service (C143). Runs OFF the VPS — on GitHub Actions
# (.github/workflows/geo-tiles.yml) or any box with Docker: building needs far more RAM than serving.
# Output: geo-<ver>.tar.gz (+ SHA256SUMS inside) → the VPS installs it with infra/shared/georoute/georoute.sh.
#
#   tools/geo/build-tiles.sh india                         # whole country (owner 19 Dec) — Geofabrik extract
#   tools/geo/build-tiles.sh uttar_pradesh bihar           # some states only — openstreetmap.fr extracts
#
# Data: OpenStreetMap (ODbL). Engine: the pinned Valhalla image (same one the VPS runs), so the tiles always match the
# server. Nothing here touches any server.
set -euo pipefail
[ $# -ge 1 ] || { echo "usage: $0 <state> [state…]   (e.g. uttar_pradesh)"; exit 2; }
IMAGE="ghcr.io/valhalla/valhalla:3.9.3@sha256:cf618ccafdead96829282acc81a70aa00947c2f28ddcf118f0194acf2fbc7e9d"
SRC="https://download.openstreetmap.fr/extracts/asia/india"
VER="$(date +%Y%m%d)-$(IFS=+; echo "$*")"
OUT="${GEO_OUT:-$PWD/geo-build}/$VER"
mkdir -p "$OUT/pbf" "$OUT/data"

for s in "$@"; do
  [[ "$s" =~ ^[a-z_]+$ ]] || { echo "bad state name: $s"; exit 2; }
  echo "→ download $s"
  if [ "$s" = india ]; then url="https://download.geofabrik.de/asia/india-latest.osm.pbf"; else url="$SRC/$s-latest.osm.pbf"; fi
  curl -fL --retry 3 -o "$OUT/pbf/$s.osm.pbf" "$url"
done

PBFS=$(cd "$OUT/pbf" && ls *.osm.pbf | sed 's#^#/pbf/#' | tr '\n' ' ')
# files stay owned by the build user (python edits valhalla.json below)
run() { docker run --rm -u "$(id -u):$(id -g)" -v "$OUT/pbf:/pbf:ro" -v "$OUT/data:/data" --entrypoint "" "$IMAGE" "$@"; }

echo "→ config"
# max_cache_size: tiles kept in RAM (bytes). Only tiles a route actually touches are read — the rest stay on disk.
run sh -c "valhalla_build_config --mjolnir-tile-dir /data/tiles --mjolnir-tile-extract /data/valhalla_tiles.tar \
  --mjolnir-max-cache-size 134217728 --mjolnir-concurrency 2 --mjolnir-timezone '' --mjolnir-admin '' \
  --mjolnir-traffic-extract '' > /data/valhalla.json"
# Rider routes are local: refuse very long requests instead of spending CPU on them (100 km, 2 points).
python3 - "$OUT/data/valhalla.json" <<'PY'
import json, sys
p = sys.argv[1]; c = json.load(open(p))
for k in ('motorcycle', 'motor_scooter', 'auto'):
    if k in c.get('service_limits', {}):
        c['service_limits'][k]['max_distance'] = 100000.0
        c['service_limits'][k]['max_locations'] = 2
json.dump(c, open(p, 'w'), indent=1)
PY

echo "→ build tiles (this is the slow part)"
START=$(date +%s)
run sh -c "valhalla_build_tiles -c /data/valhalla.json $PBFS" > "$OUT/build.log" 2>&1 || { tail -20 "$OUT/build.log"; exit 1; }
echo "  build took $(( $(date +%s) - START )) s"
run sh -c "valhalla_build_extract -c /data/valhalla.json -v" 2>&1 | tail -2
run rm -rf /data/tiles   # files belong to the container user — remove them from inside
rm -rf "$OUT/pbf"         # keep disk free on the build box

echo "$VER" > "$OUT/data/VERSION"
( cd "$OUT/data" && sha256sum valhalla_tiles.tar valhalla.json VERSION > SHA256SUMS )
tar -C "$OUT/data" -czf "$OUT/../geo-$VER.tar.gz" .
du -h "$OUT/data/valhalla_tiles.tar" "$OUT/../geo-$VER.tar.gz"
echo "$VER" > "${GEO_OUT:-$PWD/geo-build}/LAST_VERSION"
echo "✓ geo-$VER.tar.gz — on the VPS: georoute.sh install <release tag or file>"
