# Security

ThingPerch is alpha software. Only the latest commit on `main` is supported.

## Reporting a problem

Please report security problems **privately** with GitHub's "Report a vulnerability" button (Security tab of this repository), not in a public issue.
Include what you did, what you expected and what happened. You will get an answer within a few days.

## What is in scope

- The pairing between the device and a computer (`bin/thingperch-link.sh`, `image/meta-thingperch/recipes-connectivity/thingperch-ssh`): only the paired computer should get a shell on the device.
- The device API (a Unix socket of the user, reached through the SSH tunnel) and the settings app on `127.0.0.1:28751` (token, host and origin checks).
- The extension sandbox (`extensions.mjs`): a page must not reach the network or the computer except through the documented actions.
- Anything that makes the service store conversation text, tokens or keys where it should not.

## What is not

- Someone with physical access to the device: USB burn mode and the knob-at-boot reset are there on purpose, and a device in burn mode can be reflashed by anyone.
- Other software on a computer where you are already logged in as the same user.

## Please never post

Spotify Client ID/Secret, tokens, `~/.config/thingperch/` contents or private keys, in issues or anywhere else.
