#!/bin/sh
# Claude Code hook: appends one JSON line per event, without prompt text, tool input/output or replies. Installed by the ThingPerch app.
LOG="${THINGPERCH_EVENT_LOG:-$HOME/.local/state/thingperch/events.jsonl}"
mkdir -p "$(dirname "$LOG")"
jq -c '{ts: (now | todate)} + del(.prompt, .tool_input, .tool_response, .last_assistant_message)' >> "$LOG"
