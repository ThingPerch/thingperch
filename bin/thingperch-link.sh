#!/bin/sh
# Keeps the SSH reverse tunnel (device localhost:PORT -> laptop localhost:PORT) up while the device is on the USB link.
# The firewall on the laptop blocks inbound connections from the device, so the connection has to start here. Only PORT is forwarded:
# the admin GUI port is never reachable from the device.
# Pairing: this laptop keeps its own key; a device that has none paired yet accepts root with an empty password once, stores the key,
# and from then on refuses every other login. Holding the knob down while the device boots clears the pairing.
PORT="${THINGPERCH_PORT:-28750}"
HOSTS="${THINGPERCH_HOSTS:-10.42.1.74 thingperch.local}"
SOCK="${THINGPERCH_SOCK:-${XDG_RUNTIME_DIR:-$HOME/.cache}/thingperch.sock}"
DIR="${XDG_CONFIG_HOME:-$HOME/.config}/thingperch"
KEY="$DIR/device_ed25519"
[ -f "$KEY" ] || { mkdir -p "$DIR" && ssh-keygen -q -t ed25519 -N '' -C thingperch-link -f "$KEY" || exit 1; }
SSHO="-i $KEY -o IdentitiesOnly=yes -o UserKnownHostsFile=$DIR/known_hosts -o StrictHostKeyChecking=accept-new -o LogLevel=ERROR -o BatchMode=yes -o ConnectTimeout=4 -o ServerAliveInterval=5 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes"

# stores our public key on a device with nothing paired; a no-op once paired or on firmware without pairing support
pair() {
  # shellcheck disable=SC2086
  ssh $SSHO "root@$1" 'command -v thingperch-ssh-auth >/dev/null || exit 0
    f=/var/lib/thingperch/authorized_keys; [ -s "$f" ] && exit 0
    mkdir -p -m 700 /var/lib/thingperch && cat > "$f.tmp" && chmod 600 "$f.tmp" && mv "$f.tmp" "$f" && thingperch-ssh-auth >/dev/null && echo paired' < "$KEY.pub"
}

said=   # the last problem reported, so that retries do not flood the journal
while :; do
  for h in $HOSTS; do
    if ping -c1 -W2 "$h" >/dev/null 2>&1; then
      if ! out=$(pair "$h" 2>&1); then
        # only ssh's own error tells the cases apart: a device that is still booting refuses the connection, not the key
        case "$out" in
          *"Permission denied"*) why=key; wait=30
            msg="il dispositivo ($h) rifiuta la chiave di questo PC: è abbinato a un altro PC. Per abbinarlo a questo, riaccendilo tenendo premuta la manopola." ;;
          *"Host key verification failed"*|*"IDENTIFICATION HAS CHANGED"*) why=host; wait=30
            msg="l'identità del dispositivo ($h) è cambiata. Se l'hai azzerato tu, cancella $DIR/known_hosts." ;;
          *) why=notready; wait=3
            msg="il dispositivo ($h) non è ancora pronto, riprovo" ;;
        esac
        [ "$said" = "$why" ] || echo "link: $msg"
        said=$why; sleep $wait; break
      fi
      said=
      case "$out" in *paired*) echo "link: Dispositivo abbinato a questo PC" ;; esac
      echo "link: Dispositivo raggiungibile ($h), apro il tunnel sulla porta $PORT"
      # shellcheck disable=SC2086
      ssh $SSHO -N -R "$PORT:$SOCK" "root@$h"
      echo "link: tunnel chiuso (codice $?), riprovo"
      break
    fi
  done
  sleep 3
done
