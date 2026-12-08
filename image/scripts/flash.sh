#!/bin/sh
# Updates the device with the image built in ../build, without buttons or unplugging:
# the device reboots into fastboot (its own bootloader), the image is written, the device boots it.
#   flash.sh [image]          normal path (the device must be running and paired with this computer)
#   flash.sh --burn [image]   emergency path: device already in USB burn mode (buttons 1+4 while plugging in);
#                             also rewrites the bootloader; unplug and replug the cable at the end
# Lines starting with "step: " are read by the computer service to show progress.
set -eu
BURN=; [ "${1:-}" = --burn ] && { BURN=1; shift; }
IMG="${1:-thingperch-prod-image}"
D="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$(readlink -f "$D/build/tmp/deploy/images/superbird/$IMG-superbird-flashthing.zip" || true)"
[ -f "$SRC" ] || { echo "step: nessun firmware compilato (just build)"; exit 1; }
OUT="$D/build/$IMG-nosparse.zip"
echo "step: preparazione"
python3 -I "$D/scripts/make-nosparse.py" "$SRC" "$OUT" >/dev/null

if [ -n "$BURN" ]; then
  lsusb | grep -q 1b8e:c003 || { echo "step: il dispositivo non è in burn mode"; exit 1; }
  echo "step: scrittura del firmware"; flashthing-cli "$OUT"
  echo "step: fatto, stacca e riattacca il cavo"; exit 0
fi

if ! lsusb | grep -q 18d1:fada; then
  echo "step: riavvio in fastboot"
  CFG="${XDG_CONFIG_HOME:-$HOME/.config}/thingperch"; HOSTS="${THINGPERCH_HOSTS:-10.42.1.74}"
  ssh -i "$CFG/device_ed25519" -o IdentitiesOnly=yes -o UserKnownHostsFile="$CFG/known_hosts" -o StrictHostKeyChecking=yes \
    -o BatchMode=yes -o ConnectTimeout=5 "root@${HOSTS%% *}" '(sleep 1; systemctl reboot --reboot-argument=fastboot) >/dev/null 2>&1 &'
  i=0; until lsusb | grep -q 18d1:fada; do i=$((i + 1)); [ $i -gt 30 ] && { echo "step: il dispositivo non è entrato in fastboot"; exit 1; }; sleep 2; done
fi
echo "step: scrittura del firmware"; flashthing-cli -f "$OUT"
echo "step: riavvio"; flashthing-cli --console reset >/dev/null 2>&1 || true   # the device drops off USB as it resets
echo "step: fatto"
