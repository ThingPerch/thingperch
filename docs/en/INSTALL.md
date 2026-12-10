[English](INSTALL.md) · [Italiano](../it/INSTALL.md)

# Installing ThingPerch

ThingPerch is alpha software. It replaces the Spotify Car Thing's software with its own, and shows pages served by your computer. Read this once before you flash anything.

## What you need

- A **Spotify Car Thing** and a USB cable. The original Spotify firmware is replaced when you flash. This guide does not cover going back to it: if you want that option, back the original firmware up first (see [yocto-superbird](https://github.com/JoeyEamigh/yocto-superbird) and its tools).
- A **Linux computer**. Tested only on Zorin/Ubuntu with GNOME 46 on X11; other systems may need changes.
- To build the firmware: `docker`, [`kas-container`](https://kas.readthedocs.io), [`just`](https://just.systems) and [`flashthing-cli`](https://crates.io/crates/flashthing-cli), plus a lot of disk space (tens of GB) and time on the first build.

## 1. Install the computer side

```sh
git clone https://github.com/ThingPerch/thingperch.git
cd thingperch
./install.sh
```

The script checks what is needed: Node.js 18 or newer, `ssh`, `ssh-keygen`, `ping` and systemd are required; `wpctl`, `busctl`, `jq` and `gh` only turn one feature off if missing, and it tells you which. It installs two user services (no root), `thingperch-server` and `thingperch-link`, and an app launcher called **ThingPerch**.

The settings app opens in its own window from the launcher, or at `http://localhost:28751/`. The emulator, a copy of the device screen you can try without the device, is at `http://localhost:28751/emulator`.

## 2. Build the firmware

```sh
cd image
YOCTO_LOWMEM=1 just build
scripts/check-units.sh
```

The first build downloads and builds a whole Linux system. `check-units.sh` makes sure the SSH service can start: it must print "no ordering cycle". There are no ready-made images yet.

## 3. Allow flashing over USB (once)

```sh
flashthing-cli --setup
```

It installs the USB rules for the flashing tool and may ask for administrator rights. Unplug and plug the device afterwards.

## 4. First flash

1. Unplug the device.
2. Hold buttons **1 and 4** and plug the cable in.
3. Check the computer sees it: `lsusb | grep 1b8e:c003`.
4. From the `image` folder run `just flash-burn` (about 4 minutes, do not touch the cable).
5. Unplug the cable and plug it back in **without pressing any button**.

The device shows the ThingPerch interface, or "PC not connected" until the computer opens the tunnel, which usually takes under a minute.

## 5. Pairing

The first computer that connects pairs by itself. From then on only that computer can reach the device: other keys and passwords are refused. To pair a different computer, power the device on **holding the knob down** for a few seconds; the pairing is cleared and the next computer that connects pairs.

If the link does not come up, see what it says: `journalctl --user -u thingperch-link --since "-5min"`. It tells apart a device that is still starting, a device paired with another computer, and a device whose identity changed.

## 6. Everyday use

- **Settings app:** choose the pages and their order, set up quick apps, the Spotify keys and the coding agent. Changes appear on the device right away.
- **Settings on the device:** press **M** for brightness, language, firmware update, pairing and information.
- **Controls:** the knob changes page; buttons 1 and 2 are the computer volume; 3 and 4 and a knob press do the page's main actions; the back button closes what is open.
- **Spotify search** needs Spotify Premium and a Client ID and Client Secret from [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard). Set the redirect address shown in the app (`http://127.0.0.1:28751/spotify/callback`) in your Spotify app.
- **Claude Code:** in the app, under Agent, press **Connect** to log its events. Only names and numbers are saved, never conversation text. See [the coding agent page](AGENTS.md).
- **Language:** English or Italian, from the selector in the settings app or from Settings on the device.

## 7. Updating the firmware

After pulling a new version and running `just build`, press **Update firmware** in the settings app, or run `just flash` in `image`. The device reboots into its own bootloader, writes the new system and starts it again: about 4 minutes, with no buttons and no unplugging.

## If something goes wrong

| Problem | What to do |
|---|---|
| The device says "PC not connected" | Check the cable and `systemctl --user status thingperch-server thingperch-link`. |
| The link says the device refuses this computer | It is paired with another computer: power it on holding the knob down, then reconnect. |
| The link says the identity changed | You reset or reflashed the device: delete `~/.config/thingperch/known_hosts`. |
| The device does not start after a flash | Repeat step 4 (buttons 1 and 4, `just flash-burn`). |
| `flashthing-cli` cannot open the device | Run step 3 again and replug the device. |
| The settings app does not open | `journalctl --user -u thingperch-server`. |

The extension guide is [here](SDK.md).
