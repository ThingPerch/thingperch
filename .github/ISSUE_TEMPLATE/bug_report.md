---
name: Bug report
about: Something does not work
labels: bug
---

**What happened**

**What you expected**

**Steps to reproduce**

**Where it happens** (check the box that applies)
- [ ] on the device
- [ ] in the emulator
- [ ] in the settings app
- [ ] while building or flashing the firmware

**Your system:** distribution and desktop, Node version, ThingPerch commit (`git rev-parse --short HEAD`), firmware version (Settings, key M → Informazioni).

**Logs** (do not paste keys or tokens): `journalctl --user -u thingperch-server -u thingperch-link --since "-10min"`
