#!/usr/bin/env bash
# Fatanpur Bazaar — install / roll back the routing tiles (P5b, C121). Run by the OWNER on the VPS, after approval.
#   PROJECT=fbstaging fb-geo.sh …  (default fatanpurbazaar; same commands for staging)
#   fb-geo.sh install /path/geo-<ver>.tar.gz   → unpack to geo/releases/<ver>, check SHA256, switch `current`, (re)start geo, test
#   fb-geo.sh rollback                         → `current` back to the previous release, restart, test
#   fb-geo.sh status                           → version, RAM/CPU of the container, one test route
# Never touches the DB, the API or any other project. The API keeps working without it (straight-line fallback).
set -euo pipefail
PROJECT="${PROJECT:-fatanpurbazaar}"
[[ "$PROJECT" =~ ^[a-z0-9_-]+$ ]] || { echo "bad PROJECT"; exit 2; }
DIR="/srv/$PROJECT"
GEO="$DIR/geo"
cd "$DIR"
dc() { docker compose --profile geo "$@"; }
probe() {
  # Store centre → 2 km east, inside the network the API uses (no host port exists).
  docker run --rm --network ${PROJECT}_backend curlimages/curl:8.11.1 -s -m 10 -X POST http://geo:8002/route \
    -H 'content-type: application/json' \
    -d '{"locations":[{"lat":25.742,"lon":81.954},{"lat":25.742,"lon":81.974}],"costing":"motorcycle","directions_type":"none"}' \
    | grep -o '"length":[0-9.]*' | head -1 || true
}
case "${1:-}" in
  install)
    f="${2:?tar.gz path}"; ver="$(basename "$f" .tar.gz)"; ver="${ver#geo-}"
    mkdir -p "$GEO/releases/$ver"; tar -C "$GEO/releases/$ver" -xzf "$f"
    ( cd "$GEO/releases/$ver" && sha256sum -c SHA256SUMS )
    [ -L "$GEO/current" ] && ln -sfn "$(readlink "$GEO/current")" "$GEO/previous"
    ln -sfn "releases/$ver" "$GEO/current"
    dc up -d --force-recreate geo; sleep 8   # recreate: the bind mount follows `current` only at start
    r=$(probe); echo "test route: ${r:-FAILED}"
    [ -n "$r" ] || { echo "geo did not answer — rolling back"; exec "$0" rollback; }
    echo "✓ geo $ver live. Global Admin → Integrations: routing_provider=VALHALLA, routing_url=http://geo:8002" ;;
  rollback)
    if [ -L "$GEO/previous" ]; then ln -sfn "$(readlink "$GEO/previous")" "$GEO/current"; dc up -d --force-recreate geo; sleep 8; echo "test route: $(probe)"
    else dc stop geo; echo "no previous release — geo stopped (API shows the straight line)"; fi ;;
  status)
    echo "version: $(cat "$GEO/current/VERSION" 2>/dev/null || echo none)"
    docker stats --no-stream --format '{{.Name}} mem={{.MemUsage}} cpu={{.CPUPerc}}' ${PROJECT}-geo-1 2>/dev/null || echo "geo not running"
    echo "test route: $(probe)" ;;
  *) echo "usage: $0 install <geo-ver.tar.gz> | rollback | status"; exit 2 ;;
esac
