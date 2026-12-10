[English](SDK.md) · [Italiano](../it/SDK.md)

# ThingPerch extensions

An extension adds a page to the device and, if needed, connects it to programs on the computer.

## Layout

```
~/.config/thingperch/extensions/<id>/     id: lowercase letters, digits and dashes
  extension.json
  page.html
  ...                                     your scripts
```

To try the example: `cp -r examples/esempio ~/.config/thingperch/extensions/`, then reload the app and turn the page on.

## extension.json

```json
{
  "name": "Example",
  "description": "one line shown in the app",
  "data":    { "command": ["sh", "data.sh"], "every": 5 },
  "actions": { "files": ["xdg-open", "."] }
}
```

- `data` (optional): a command run at most every `every` seconds, only while the page is shown. If it prints JSON the page gets an object, otherwise the text. Limits: 5 seconds, 64 KB.
- `actions` (optional): commands the page can ask to run, by name. The page cannot pass arguments.
- Commands are lists `["program", "argument", ...]`, run without a shell, in the extension's folder.

## page.html

480×800 screen; the last 36 px at the bottom are the navigation dots. HTML, CSS and JavaScript in the same file, images and fonts as `data:`.

```js
thingperch.onData(data => { /* update the page */ });
thingperch.action('files');
```

The knob still changes page.

## Security

- The page runs in an isolated frame and **cannot use the network** or other ThingPerch functions: it only talks through `thingperch`.
- The commands, on the other hand, run on the computer **as your user**, without isolation. Install only extensions you trust.
- An extension does nothing until you turn its page on: the app shows its commands and asks for confirmation.
- The preview in the app does not show extensions.
