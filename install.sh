#!/bin/sh
# Installs the laptop side for the current user (no root): two systemd user services and an app launcher.
# NOENABLE=1 only writes the files.
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"
# required: without these nothing works
missing=""; for t in node ssh ssh-keygen ping systemctl; do command -v "$t" >/dev/null || missing="$missing $t"; done
[ -z "$missing" ] || { echo "mancano programmi indispensabili:$missing (Debian/Ubuntu: nodejs openssh-client iputils-ping systemd)" >&2; exit 1; }
NODE="$(command -v node)"
"$NODE" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)' || { echo "serve Node.js 18 o più recente" >&2; exit 1; }
# optional: each one only turns off a feature
want() { command -v "$1" >/dev/null || echo "avviso: manca $1, $2"; }
want wpctl "il volume del computer non si potrà regolare (pacchetto wireplumber)"
want busctl "la pagina Spotify non vedrà i lettori del computer (pacchetto systemd)"
want jq "la pagina dell'assistente di programmazione resterà vuota (pacchetto jq)"
want gh "la pagina GitHub resterà vuota (GitHub CLI)"
for b in brave-browser-stable chromium chromium-browser google-chrome; do BROWSER="$(command -v "$b")" && break; BROWSER=""; done
case "$DIR$NODE" in *['|&"%']*) echo "il percorso contiene caratteri non supportati: $DIR" >&2; exit 1;; esac
CFG="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"; APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$CFG" "$APPS"
fill() { sed "s|@DIR@|$DIR|g; s|@NODE@|$NODE|g; s|@BROWSER@|$BROWSER|g" "$1" > "$2"; }
fill "$DIR/systemd/thingperch-server.service.in" "$CFG/thingperch-server.service"
fill "$DIR/systemd/thingperch-link.service.in" "$CFG/thingperch-link.service"
if [ -n "$BROWSER" ]; then fill "$DIR/desktop/thingperch.desktop.in" "$APPS/thingperch.desktop"
else echo "nessun browser Chromium trovato: apri http://localhost:28751/ a mano"; fi
[ -n "${NOENABLE:-}" ] || { systemctl --user daemon-reload; systemctl --user enable --now thingperch-server thingperch-link; }
echo "fatto"
