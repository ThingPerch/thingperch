#!/bin/sh
# Keeps the emulator port reachable on an Android tablet over USB (adb reverse), also after the cable is replugged.
# usage: tablet-link.sh <adb serial>      Only the emulator port is forwarded, never the settings.
PORT="${EMULATOR_PORT:-28752}"
[ -n "$1" ] || { echo "manca il seriale del tablet (adb devices)" >&2; exit 1; }
while :; do
  [ "$(adb -s "$1" get-state 2>/dev/null)" = device ] && adb -s "$1" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null 2>&1
  sleep 5
done
