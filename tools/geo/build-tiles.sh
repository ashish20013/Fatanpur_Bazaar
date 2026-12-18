#!/usr/bin/env bash
# Fatanpur Bazaar — road routing tiles (Valhalla) for ONE project's states. Runs OFF the VPS (owner's PC / build box):
# building needs far more RAM than serving. Output: geo-<date>.tar.gz → copy to the VPS, then `fb-geo.sh install`.
#
#   tools/geo/build-tiles.sh uttar_pradesh                 # Fatanpur Bazaar (owner 18 Dec: sirf UP)
#   tools/geo/build-tiles.sh uttar_pradesh bihar           # a project near a state border: both states, one tile set
#
# Data: OpenStreetMap state extracts (download.openstreetmap.fr, ODbL). Engine: the pinned Valhalla image (same one the
# VPS runs), so the tiles always match the server. Needs Docker. Nothing here touches any server.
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
  curl -fL --retry 3 -o "$OUT/pbf/$s.osm.pbf" "$SRC/$s-latest.osm.pbf"
done

PBFS=$(cd "$OUT/pbf" && ls *.osm.pbf | sed 's#^#/pbf/#' | tr '\n' ' ')
run() { docker run --rm -v "$OUT/pbf:/pbf:ro" -v "$OUT/data:/data" --entrypoint "" "$IMAGE" "$@"; }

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
rm -rf "$OUT/data/tiles"

echo "$VER" > "$OUT/data/VERSION"
( cd "$OUT/data" && sha256sum valhalla_tiles.tar valhalla.json VERSION > SHA256SUMS )
tar -C "$OUT/data" -czf "$OUT/../geo-$VER.tar.gz" .
du -h "$OUT/data/valhalla_tiles.tar" "$OUT/../geo-$VER.tar.gz"
echo "✓ geo-$VER.tar.gz — copy to the VPS and run: fb-geo.sh install geo-$VER.tar.gz"
