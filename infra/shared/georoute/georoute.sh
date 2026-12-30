#!/usr/bin/env bash
# =============================================================================
# georoute — shared road routing (Valhalla, India tiles) for ALL projects on this VPS (C143). OWNER runs it, as root.
# Lives in /srv/georoute; touches no app project, DB or Nginx. Projects use it as http://georoute:8002.
#
#   georoute.sh install [geo-<ver> | file.tar.gz]   → download the release built by GitHub Actions (latest if none),
#                                                      check SHA256, unpack, switch `current`, start, test route
#   georoute.sh switch                               → install/update only the map switcher (Google ↔ this setup, C253);
#                                                      the road service is not touched
#   georoute.sh status                               → version, RAM/CPU, disk, test route
#   georoute.sh test                                 → one route near Fatanpur (motorcycle) — must give road km
#   georoute.sh set GEO_MEM 768m | GEO_CPUS 1.5 | GEO_THREADS 3   → change a limit + restart
#   georoute.sh rollback                             → previous tiles back, restart, test
#   georoute.sh attach <project>                     → that project's API joins the `georoute` network
#                                                      (compose.override.yaml in /srv/<project>, API restarts ~5 s)
#   georoute.sh detach <project>                     → undo attach
#   georoute.sh health-check                         → one line + exit code (vps-health every 5 min)
#   georoute.sh uninstall                            → stop + remove container (tiles kept unless --purge)
# Without it every project keeps working: the rider map falls back to a labelled straight line.
# =============================================================================
set -euo pipefail
DIR=${GEOROUTE_DIR:-/srv/georoute}
SRC="$(cd "$(dirname "$0")" && pwd)"
REPO=${GEO_REPO:-ashish20013/Fatanpur_Bazaar}
say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m⚠️  %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"
dc() { docker compose --project-directory "$DIR" -f "$DIR/compose.yaml" "$@"; }
net() { docker network inspect georoute >/dev/null 2>&1 || docker network create --internal georoute >/dev/null; }
probe() { # Fatanpur store centre → ~2 km east, from inside the network (no host port exists)
  docker run --rm --network georoute curlimages/curl:8.11.1 -s -m 15 -X POST http://georoute:8002/route \
    -H 'content-type: application/json' \
    -d '{"locations":[{"lat":25.742,"lon":81.954},{"lat":25.742,"lon":81.974}],"costing":"motorcycle","directions_type":"none"}' \
    | grep -o '"length":[0-9.]*' | head -1 || true
}
sw_ok() { dc exec -T mapswitch node -e "fetch('http://127.0.0.1:8010/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1; }
self_copy() {
  install -d -m 750 "$DIR" "$DIR/bin" "$DIR/releases"
  if [[ $SRC != "$DIR/bin" ]]; then install -m 750 "$SRC/georoute.sh" "$DIR/bin/"; install -m 644 "$SRC/compose.yaml" "$SRC/switch.mjs" "$DIR/bin/"; fi
  install -m 644 "$DIR/bin/compose.yaml" "$DIR/compose.yaml"
  [[ -f $DIR/.env ]] || printf 'GEO_MEM=512m\nGEO_CPUS=1.0\nGEO_THREADS=2\n' > "$DIR/.env"
  install -d -m 700 -o 1000 -g 1000 "$DIR/switch-state"
  printf '#!/bin/sh\nexec %s/bin/georoute.sh health-check\n' "$DIR" > "$DIR/health-check"; chmod 750 "$DIR/health-check"
}

case "${1:-}" in
  install)
    self_copy; net
    g=$(df -BG --output=avail "$DIR" | tail -1 | tr -dc 0-9)
    (( g >= 15 )) || die "disk me ${g} GB khaali — kam se kam 15 GB chahiye (download + unpack)"
    tag=${2:-}
    if [[ -f $tag ]]; then
      file=$tag; ver=$(basename "$file" .tar.gz); ver=${ver#geo-}
    else
      [[ -n $tag ]] || tag=$(curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=30" | grep -o '"tag_name": *"geo-[^"]*"' | head -1 | sed 's/.*"\(geo-[^"]*\)"/\1/')
      [[ $tag =~ ^geo-[A-Za-z0-9._+-]+$ ]] || die "geo release nahi mila (GitHub Actions 'geo-tiles' poora hua?)"
      ver=${tag#geo-}; dl=$DIR/download/$ver; install -d "$dl"
      say "download $tag (kuch GB — thoda samay)"
      base="https://github.com/$REPO/releases/download/$tag"
      curl -fsSL -o "$dl/SHA256SUMS" "$base/SHA256SUMS"
      for p in $(awk '{print $2}' "$dl/SHA256SUMS" | grep '\.part'); do curl -fL --retry 3 -C - -o "$dl/$p" "$base/$p"; done
      (cd "$dl" && grep '\.part' SHA256SUMS | sha256sum -c --quiet) || die "download kharab (SHA256)"
      cat "$dl"/geo-"$ver".tar.gz.part* > "$dl/geo-$ver.tar.gz"; rm -f "$dl"/geo-"$ver".tar.gz.part*
      (cd "$dl" && grep -v '\.part' SHA256SUMS | sha256sum -c --quiet) || die "archive kharab (SHA256)"
      file=$dl/geo-$ver.tar.gz
    fi
    rel=$DIR/releases/$ver; rm -rf "$rel"; install -d "$rel"
    tar -C "$rel" -xzf "$file"; (cd "$rel" && sha256sum -c --quiet SHA256SUMS) || die "tiles kharab (SHA256)"
    [[ -L $DIR/current ]] && ln -sfn "$(readlink "$DIR/current")" "$DIR/previous"
    ln -sfn "releases/$ver" "$DIR/current"
    rm -rf "$DIR/download"
    set -a; . "$DIR/.env"; set +a
    dc up -d --force-recreate; sleep 10
    r=$(probe); [[ -n $r ]] && say "test route: $r km ✓ ($ver)" || { warn "test route FAILED — georoute.sh rollback"; exit 1; }
    # keep only current + previous
    for d in "$DIR"/releases/*; do n=$(basename "$d"); [[ releases/$n == "$(readlink "$DIR/current")" || releases/$n == "$(readlink "$DIR/previous" 2>/dev/null)" ]] || rm -rf "$d"; done
    say "Har project ke Global Admin → Integrations: routing provider = VALHALLA, routing URL = http://georoute:8002" ;;

  switch)
    self_copy; net
    set -a; . "$DIR/.env"; set +a
    dc up -d --no-deps --force-recreate mapswitch; sleep 4
    sw_ok && say "map switcher chalu ✓  (panel me link: http://mapswitch:8010)" || { dc logs --tail=20 mapswitch; die "map switcher nahi chala. Hataane ke liye: docker compose -f $DIR/compose.yaml rm -sf mapswitch"; } ;;

  attach|detach)
    p=${2:?project}; [[ $p =~ ^[a-z0-9_-]+$ && -f /srv/$p/compose.yaml ]] || die "/srv/$p/compose.yaml nahi mila"
    o=/srv/$p/compose.override.yaml
    if [[ $1 == attach ]]; then
      net
      if [[ -f $o ]] && grep -q '^# vps-ram.sh' "$o"; then # its memory limits stay, only the network is added
        grep -q 'georoute' "$o" || { sed -i 's/^    networks: \[front\]$/    networks: [front, georoute]/' "$o"; echo '  georoute: { external: true } # georoute-attach' >> "$o"; }
      elif [[ -f $o ]] && ! grep -q 'georoute-attach' "$o"; then die "$o pehle se hai (kisi aur kaam ka) — haath se jodein"
      else cat > "$o" <<'YML'
# georoute-attach — written by georoute.sh: the API reaches the shared road-routing service at http://georoute:8002
services:
  api:
    networks: [backend, edge, georoute]
networks:
  georoute: { external: true }
YML
      fi
    elif grep -q '^# vps-ram.sh' "$o" 2>/dev/null; then sed -i 's/\[front, georoute\]/[front]/; /# georoute-attach$/d' "$o"
    else
      grep -q 'georoute-attach' "$o" 2>/dev/null && rm -f "$o"
    fi
    (cd "/srv/$p" && docker compose --profile app up -d --no-deps api) && sleep 5
    (cd "/srv/$p" && docker compose ps api --format '{{.Name}} {{.Status}}')
    if [[ $1 == attach ]]; then
      docker exec "$(cd "/srv/$p" && docker compose ps -q api)" node -e "fetch('http://mapswitch:8010/health').then(r=>console.log('API → mapswitch:', r.status)).catch(e=>console.log('API → mapswitch band (georoute.sh switch):', e.message))"
      api=$(cd "/srv/$p" && docker compose ps -q api)
      docker exec "$api" node -e "fetch('http://georoute:8002/status').then(r=>console.log('API → georoute:', r.status)).catch(e=>console.log('API → georoute FAILED', e.message))"
    fi ;;

  test) r=$(probe); [[ -n $r ]] && echo "route length $r km" || { echo "FAILED"; exit 1; } ;;

  status)
    echo "tiles: $(readlink "$DIR/current" 2>/dev/null || echo none)  (previous: $(readlink "$DIR/previous" 2>/dev/null || echo none))"
    dc ps --format '{{.Name}} {{.Status}}' 2>/dev/null || true
    id=$(dc ps -q georoute 2>/dev/null); [[ -n $id ]] && docker stats --no-stream --format 'RAM={{.MemUsage}} CPU={{.CPUPerc}}' "$id"
    du -sh "$DIR/releases" 2>/dev/null; df -h "$DIR" | tail -1
    r=$(probe); echo "test route: ${r:-FAILED}"
    sw_ok && dc exec -T mapswitch node -e "fetch('http://127.0.0.1:8010/v1/state?project=status').then(r=>r.json()).then(s=>console.log('map:', s.mode, s.reason??'', s.usage.map(u=>u.sku+' '+u.month+'/'+u.monthLimit+' (aaj '+u.day+')').join(' · ')))" || echo "map switcher: band" ;;

  set)
    k=${2:?KEY}; v=${3:?value}
    [[ $k =~ ^(GEO_(MEM|CPUS|THREADS)|SWITCH_MEM)$ && $v =~ ^[0-9.]+[mgMG]?$ ]] || die "sirf GEO_MEM / GEO_CPUS / GEO_THREADS / SWITCH_MEM"
    grep -q "^$k=" "$DIR/.env" && sed -i "s|^$k=.*|$k=$v|" "$DIR/.env" || echo "$k=$v" >> "$DIR/.env"
    set -a; . "$DIR/.env"; set +a; dc up -d; sleep 8; "$0" test ;;

  rollback)
    [[ -L $DIR/previous ]] || die "pichhla version nahi hai"
    cur=$(readlink "$DIR/current"); ln -sfn "$(readlink "$DIR/previous")" "$DIR/current"; ln -sfn "$cur" "$DIR/previous"
    set -a; . "$DIR/.env"; set +a; dc up -d --force-recreate georoute; sleep 10; "$0" test ;;

  health-check)
    id=$(dc ps -q georoute 2>/dev/null); [[ -n $id ]] || { echo "georoute band hai"; exit 1; }
    [[ $(docker inspect -f '{{.State.Running}} {{.State.OOMKilled}}' "$id") == "true false" ]] || { echo "georoute: running/OOM problem"; exit 1; }
    r=$(probe); [[ -n $r ]] && echo "georoute OK ($(readlink "$DIR/current"))" || { echo "georoute: test route fail"; exit 1; }
    # only where it was installed
    if [[ -f $DIR/switch-state/usage.db ]]; then sw_ok || { echo "mapswitch band hai — sab project OSM par"; exit 1; }; fi ;;

  uninstall)
    dc down 2>/dev/null || true; rm -f "$DIR/health-check"
    [[ ${2:-} == --purge ]] && rm -rf "$DIR/releases" "$DIR/current" "$DIR/previous" && say "tiles bhi hataye"
    say "georoute band. Projects ab seedhi rekha dikhayenge (routing provider = STRAIGHT kar dein)" ;;

  *) sed -n '2,20p' "$0"; exit 2 ;;
esac
