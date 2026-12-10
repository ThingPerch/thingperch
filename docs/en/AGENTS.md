[English](AGENTS.md) · [Italiano](../it/AGENTS.md)

# The coding agent page

In the app, under "Agent", choose what to show. "Automatic" follows Claude Code or Codex, whichever was used most recently.

| | context | limits 5 hours / week | sessions | "waiting for you" alert |
|---|---|---|---|---|
| Claude Code | yes | yes (from the Claude desktop app) | yes | yes |
| Codex | yes | yes | yes | no |
| Other | if provided | if provided | if provided | if the command reports `waiting` |

Codex is read from its `rollout-*.jsonl` files; it has only been tried with sample files.

## Other agent

A command (program and arguments, no shell) that prints a JSON object. It runs at most every 5 seconds, with 5 seconds to answer. Every part is optional.

```json
{
  "state":    { "tokens": 42000, "window": 200000, "title": "chat name", "model": "model" },
  "plan":     { "fiveHour": 12, "weekly": 3, "resetInSec": 5400, "ageSec": 0 },
  "sessions": [ { "name": "refactor", "dir": "api", "status": "busy", "sinceSec": 40 } ]
}
```

`status`: `busy`, `idle` or `waiting`. `fiveHour` and `weekly` are percentages.
