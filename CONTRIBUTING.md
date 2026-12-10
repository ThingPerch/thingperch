# Contributing

Thanks for looking. ThingPerch is alpha and moves fast, so please open an issue before a large change.

- **Try changes in the emulator**, not on a device: run the service, open `http://localhost:28751/emulator`. It follows changes to `ui/dashboard.html`. Its actions are real.
- **Keep it small.** One change per pull request; the standard library and what is already in the project before a new dependency.
- **Interface text:** the code holds Italian text and each file carries a dictionary Italian → English (`EN` in `ui/dashboard.html`, `admin/index.html`, `admin/emulator.html`). A new or changed text needs its entry there; without one it stays Italian. Code and comments are English.
- **Translations:** docs live in `docs/<lang>/` with the same file names and headings as `docs/en/`. To add a language, copy `docs/en`, translate it and open a pull request; say in the first line which version of the English page you translated.
- **No secrets, no conversation text** in code, logs or issues. Logs keep event names and counts only.
- **Firmware:** after `just build`, run `image/scripts/check-units.sh`. A systemd ordering cycle once locked SSH out of the device.
- **Pages** can also be shipped as extensions: see [`docs/en/SDK.md`](docs/en/SDK.md).

By contributing you agree that your work is released under the MIT licence of this project. "Car Thing" and "Spotify" are trademarks of Spotify; ThingPerch is not affiliated with Spotify.
