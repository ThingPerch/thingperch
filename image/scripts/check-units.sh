#!/bin/sh
# After a build: let systemd look for ordering cycles among the units of the prod image (one once dropped sshd.socket,
# which locked SSH out of the device). Needs debugfs and systemd-analyze on the host.
set -eu
IMG="${1:-$(ls -t "$(dirname "$0")"/../build/tmp/deploy/images/superbird/thingperch-prod-image-superbird-2*.ext4 | head -n 1)}"
R="$(mktemp -d)"; trap 'rm -r "$R"' EXIT
mkdir -p "$R/usr/lib/systemd" "$R/etc"
debugfs -R "rdump /usr/lib/systemd/system $R/usr/lib/systemd" "$IMG" 2>/dev/null
debugfs -R "rdump /etc/systemd $R/etc" "$IMG" 2>/dev/null
out="$(systemd-analyze verify --root="$R" --man=no multi-user.target sshd.socket thingperch-ssh-auth.service 2>&1 || true)"
if echo "$out" | grep -q -i 'ordering cycle'; then echo "$out" | grep -i cycle; echo "ORDERING CYCLE FOUND in $IMG" >&2; exit 1; fi
echo "no ordering cycle among the units of $(basename "$IMG")"
