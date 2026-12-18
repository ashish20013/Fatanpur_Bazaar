#!/usr/bin/env bash
# Fatanpur Bazaar — call relay (TURN) on the VPS (P6b, C137). Run by the OWNER as root, only after approval.
#   TURN_PUBLIC_IP=<vps ip> fb-turn.sh install   → /srv/fbturn: secret (once), config, firewall ports, start, check
#   fb-turn.sh status                            → running?, RAM/CPU, ports
#   fb-turn.sh rollback                          → stop + remove the container, close the firewall ports (files kept)
# Touches nothing else: no app project, DB, Nginx or Docker daemon setting. Calls fall back to direct/STUN without it.
set -euo pipefail
DIR=/srv/fbturn
SRC="$(cd "$(dirname "$0")" && pwd)/fbturn"
PORTS=("3478/udp" "3478/tcp" "49160:49200/udp")
dc() { (cd "$DIR" && docker compose "$@"); }
case "${1:-}" in
  install)
    ip="${TURN_PUBLIC_IP:?set TURN_PUBLIC_IP=<the VPS public IPv4>}"
    [[ "$ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { echo "bad TURN_PUBLIC_IP"; exit 2; }
    install -d -m 750 "$DIR"
    install -m 644 "$SRC/compose.yaml" "$DIR/compose.yaml"
    [ -s "$DIR/.secret" ] || (umask 077 && openssl rand -hex 32 > "$DIR/.secret")
    (umask 077 && sed -e "s/__PUBLIC_IP__/$ip/" -e "s/__REALM__/fatanpurbazaar.com/" -e "s/__SECRET__/$(cat "$DIR/.secret")/" \
      "$SRC/turnserver.conf.tmpl" > "$DIR/turnserver.conf")
    chmod 644 "$DIR/turnserver.conf"   # the container user must read it; the folder itself is 750 (root only)
    for p in "${PORTS[@]}"; do ufw allow "$p" comment 'fbturn' >/dev/null; done
    dc up -d; sleep 3
    dc ps --format '{{.Name}} {{.Status}}'
    echo
    echo "✓ TURN running. Global Admin → Integrations (production AND staging):"
    echo "    Call relay (TURN) URL    = turn:$ip:3478?transport=udp,turn:$ip:3478?transport=tcp"
    echo "    STUN URLs                = stun:$ip:3478"
    echo "    Call relay (TURN) secret = the line in $DIR/.secret  (see it yourself: sudo cat $DIR/.secret)"
    echo "  Hostinger panel firewall (if on): allow the same ports — 3478 udp+tcp, 49160-49200 udp." ;;
  status)
    dc ps --format '{{.Name}} {{.Status}}' 2>/dev/null || echo "not installed"
    docker stats --no-stream --format '{{.Name}} mem={{.MemUsage}} cpu={{.CPUPerc}}' fbturn-turn-1 2>/dev/null || true
    ufw status | grep fbturn || echo "no fbturn firewall rules" ;;
  rollback)
    dc down 2>/dev/null || true
    for p in "${PORTS[@]}"; do ufw delete allow "$p" >/dev/null 2>&1 || true; done
    echo "✓ TURN stopped, ports closed. Clear turn_url in Global Admin (calls then try direct/STUN only)." ;;
  *) echo "usage: TURN_PUBLIC_IP=<ip> $0 install | status | rollback"; exit 2 ;;
esac
