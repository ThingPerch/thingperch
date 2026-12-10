#!/bin/sh
# Installs the laptop side for the current user (no root): two systemd user services and an app launcher.
# NOENABLE=1 only writes the files.
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"
# required: without these nothing works
missing=""; for t in node ssh ssh-keygen ping systemctl; do command -v "$t" >/dev/null || missing="$missing $t"; done
[ -z "$missing" ] || { echo "missing required programs:$missing (Debian/Ubuntu: nodejs openssh-client iputils-ping systemd)" >&2; exit 1; }
NODE="$(command -v node)"
"$NODE" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)' || { echo "Node.js 18 or newer is required" >&2; exit 1; }
# optional: each one only turns off a feature
want() { command -v "$1" >/dev/null || echo "warning: $1 is missing, $2"; }
want wpctl "the computer volume cannot be set (package wireplumber)"
want busctl "the Spotify page will not see the players on the computer (package systemd)"
want jq "the coding agent page will stay empty (package jq)"
want gh "the GitHub page will stay empty (GitHub CLI)"
for b in brave-browser-stable chromium chromium-browser google-chrome; do BROWSER="$(command -v "$b")" && break; BROWSER=""; done
case "$DIR$NODE" in *['|&"%']*) echo "the path contains unsupported characters: $DIR" >&2; exit 1;; esac
CFG="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"; APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$CFG" "$APPS"
fill() { sed "s|@DIR@|$DIR|g; s|@NODE@|$NODE|g; s|@BROWSER@|$BROWSER|g" "$1" > "$2"; }
fill "$DIR/systemd/thingperch-server.service.in" "$CFG/thingperch-server.service"
fill "$DIR/systemd/thingperch-link.service.in" "$CFG/thingperch-link.service"
if [ -n "$BROWSER" ]; then fill "$DIR/desktop/thingperch.desktop.in" "$APPS/thingperch.desktop"
else echo "no Chromium-based browser found: open http://localhost:28751/ by hand"; fi
[ -n "${NOENABLE:-}" ] || { systemctl --user daemon-reload; systemctl --user enable --now thingperch-server thingperch-link; }
echo "done"
