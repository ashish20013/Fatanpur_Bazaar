#!/usr/bin/env bash
# =============================================================================
# vps-ssh — server me password se ghusna band, sirf chaabi (SSH key) se
#
#   bash vps-ssh.sh dekho     abhi kya khula hai, kaun si chaabi se kab login hua (kuch badalta nahi)
#   bash vps-ssh.sh band      password login band. 5 minute me 'pakka' na karo to APNE AAP wapas khul jaata hai
#   bash vps-ssh.sh pakka     nayi window se chaabi wala login chal gaya, ab hamesha ke liye
#   bash vps-ssh.sh kholo     wapas password login (purani haalat)
#
# Pehle apne PC par chaabi banakar server par daalna zaroori hai; bina uske 'band' mana kar deta hai.
# Hostinger panel ka browser terminal apni chaabi se aata hai, wo chalta rehta hai (aakhri rasta).
# Chhoota hai sirf: /etc/ssh/sshd_config.d/00-vps-ssh.conf
# =============================================================================
set -euo pipefail
CONF=/etc/ssh/sshd_config.d/00-vps-ssh.conf
UNIT=vps-ssh-wapas
PANEL='169\.254\.'          # Hostinger ke browser terminal ka pata

say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m❌ %s\033[0m\n' "$*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || die "root se chalao"

logins() { journalctl -u ssh -u sshd --since "$1" --no-pager 2>/dev/null | grep -a 'Accepted ' | sed -E 's/^([A-Z][a-z]{2} [ 0-9]{2} [0-9:]{8}).*Accepted ([^ ]+) for ([^ ]+) from ([^ ]+).*/\1  \2  \3  \4/'; }
reload_ssh() { sshd -t || { rm -f "$CONF"; die "sshd config galat, badlav hata diya"; }; systemctl reload ssh 2>/dev/null || systemctl reload sshd; }
timer_off() { systemctl stop "$UNIT.timer" 2>/dev/null || true; }

case "${1:-}" in
  dekho)
    sshd -T 2>/dev/null | grep -E '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication|pubkeyauthentication) '
    echo "root ki chaabiyan:"; ssh-keygen -lf /root/.ssh/authorized_keys 2>/dev/null | sed 's/^/   /' || echo "   koi nahi"
    echo "pichhle 7 din ke login:"; logins '7 days ago' | tail -12 | sed 's/^/   /'
    ;;
  band)
    logins '1 hour ago' | grep 'publickey' | grep -qvE "  $PANEL" \
      || die "pichhle 1 ghante me aapke PC se chaabi wala login nahi dikha. Pehle PC se chaabi se login karke dekho, warna aap bahar reh jaoge."
    install -d -m 755 /etc/ssh/sshd_config.d
    printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\nMaxAuthTries 4\nLoginGraceTime 30\n' >"$CONF"
    [[ $(sshd -T 2>/dev/null | awk '$1=="passwordauthentication"{print $2}') == no ]] || { rm -f "$CONF"; die "doosri config ise dabaa rahi hai, badlav hata diya. /etc/ssh/sshd_config bhej do"; }
    timer_off
    systemd-run --quiet --unit="$UNIT" --on-active=5min /bin/sh -c "rm -f $CONF; systemctl reload ssh || systemctl reload sshd"
    reload_ssh
    say "password login band. Ye window khuli rakho. NAYI window se chaabi wala login karo; chal jaye to:  bash $0 pakka"
    say "5 minute me pakka nahi kiya to apne aap wapas khul jayega."
    ;;
  pakka) [[ -f $CONF ]] || die "pehle: bash $0 band"; timer_off; say "pakka: ab sirf chaabi se login" ;;
  kholo) timer_off; rm -f "$CONF"; reload_ssh; say "password login wapas khula" ;;
  *) sed -n '3,14p' "$0"; exit 1 ;;
esac
