# ThingPerch

A desk dashboard for the Spotify Car Thing (codename superbird): its own firmware on the device, pages and controls served by your computer. **Work in progress (alpha): not ready to be installed by others.**

- `ui/` device page · `server.mjs`, `admin/` computer service and settings app · `image/` device system (Yocto) · guides in [English](docs/en/INSTALL.md) and [Italiano](docs/it/INSTALL.md): installation, extensions (`SDK.md`), coding agents (`AGENTS.md`)

## Install on the computer

```sh
git clone https://github.com/ThingPerch/thingperch.git
cd thingperch && ./install.sh
```

Tested only on Zorin/Ubuntu with GNOME 46 on X11. `./install.sh` installs two user services (no root) and an app launcher, and checks what is needed:

- required: Node.js 18+, `ssh` and `ssh-keygen`, `ping`, systemd
- each one only turns off a feature if missing: `wpctl` (computer volume), `busctl` (players on the computer), `jq` (coding agent page), `gh` (GitHub page)
- a Chromium-based browser opens the settings app in its own window; otherwise open `http://localhost:28751/`

## How the device and the computer talk

The device runs no app logic: its page asks the computer for everything through an SSH tunnel that the computer opens over the USB cable
(`bin/thingperch-link.sh`). The device API listens only on a Unix socket of the user (`$XDG_RUNTIME_DIR/thingperch.sock`); the settings app is on
`127.0.0.1:28751` and is never reachable from the device.

**Pairing.** A device with no paired computer lets root in over USB once: the first computer that connects stores its key (`~/.config/thingperch/device_ed25519`)
and from then on the device accepts only that key. The computer also remembers the device's own key (`~/.config/thingperch/known_hosts`).
To pair another computer, power the device on **holding the knob down** for a few seconds: the pairing is cleared and the next computer that connects pairs.

## Firmware

Build host: docker, [kas-container](https://kas.readthedocs.io), [just](https://just.systems) and [flashthing-cli](https://crates.io/crates/flashthing-cli).
The first build fetches and builds a whole Linux system (allow tens of GB of disk and a few hours, less when the public sstate mirror has the packages).

```sh
cd image
YOCTO_LOWMEM=1 just build          # copies ui/ into the image, then builds thingperch-prod-image and thingperch-dev-image
scripts/check-units.sh             # looks for systemd ordering cycles in the built image (one once kept SSH from starting)
just flash                         # writes the build to the device (see below)
```

**Updating** a running, paired device needs no buttons and no unplugging: `just flash`, **Aggiorna firmware** in the settings app, or the same item
in the device's settings (key M). `scripts/flash.sh` reboots the device into fastboot (its own bootloader), writes the last build with
`flashthing-cli -f` and boots it: about 4 minutes. It does not rewrite the bootloader.

**First install, or a device that does not start** (emergency path, also rewrites the bootloader): unplug the device, hold buttons **1 and 4**
while plugging the cable in, run `just flash-burn` (about 4 minutes), then unplug and plug the cable back in. A paired device can also be sent
to burn mode with **burn mode (emergenza)** in the settings app; unplugging the cable without flashing brings it back to normal.

Both paths go through `make-nosparse.py`, which turns off the pre-erase of the main partition: it takes minutes on the device and
flashthing-cli gives each USB command only 10 seconds.

## Before publishing
- [x] Root over SSH only with the paired key (verified on the device: other keys and no key are refused; the knob reset works)
- [x] Firmware built from `image/` in this folder
- [x] Internal names renamed (ThingPerch, `thingperch.local`, USB device name)
- [ ] Fresh install: `install.sh` and a first start tried in a clean Ubuntu container; not yet on a real second computer (services, USB network, first flash)
- [ ] Extension pages: only the bundled example has been tried
- [ ] Decide whether to distribute built images (they contain closed vendor boot blobs)
- [x] Interface and guides in English and Italian (the interface follows the language setting; English is the default)
- [ ] Other languages: copy `docs/en` to a new folder and add an entry to the dictionaries in `ui/dashboard.html`, `admin/index.html` and `admin/emulator.html`
- [x] Installation guide ([English](docs/en/INSTALL.md), [Italiano](docs/it/INSTALL.md)); not yet tried by someone who never flashed the device
- [x] Settings on the device (key M: brightness, firmware update, pairing, information)
- [x] Firmware update without buttons or unplugging (fastboot), verified on the device

## Emulator on a tablet (optional)

With USB debugging authorised: `sed "s|@DIR@|$PWD|" systemd/thingperch-tablet@.service.in > ~/.config/systemd/user/thingperch-tablet@.service`, then
`systemctl --user enable --now thingperch-tablet@<serial>` and open `http://localhost:28752/emulator?diag=<screen inches>` on the tablet.
The emulator follows changes to `ui/dashboard.html`. Its actions are real, and any app on the tablet can reach that port while the cable is connected.

---
ThingPerch is not affiliated with Spotify. Car Thing is a trademark of Spotify.
