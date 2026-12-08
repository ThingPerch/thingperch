// Two things read from Claude Code's own files, using only event types and token counts: which sessions wait for the user,
// and how the context of a chat grew. Message texts are never kept or sent.
import { openSync, readSync, closeSync, statSync } from 'node:fs';

// A session waits when the last thing its hooks reported is a permission prompt, or a question / plan it put to the user.
export function waitingSessions(events) {
  const last = new Map();
  for (const e of events) if (e.session_id) last.set(e.session_id, e);
  const out = new Map();
  for (const [id, e] of last) {
    const asked = (e.hook_event_name === 'Notification' && ['permission_prompt', 'elicitation_dialog'].includes(e.notification_type))
      || (e.hook_event_name === 'PreToolUse' && ['AskUserQuestion', 'ExitPlanMode'].includes(e.tool_name));
    if (asked) out.set(id, Date.parse(e.ts) || 0);
  }
  return out;
}
// answered or interrupted without a further event: the session went idle clearly after the question
export const stillWaiting = (since, session) => !(session.status === 'idle' && session.statusUpdatedAt > since + 10_000);

const inputTokens = u => (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
const seen = new Map();   // transcript path -> what was read so far; transcripts only grow, so each byte is read once
// `start` = size of the first request of the chat, or of the first one after the latest compaction
export function contextHistory(path) {
  let s = seen.get(path);
  const size = statSync(path).size;
  if (!s || size < s.offset) { s = { offset: 0, rest: Buffer.alloc(0), start: null, compactions: 0, last: null }; seen.set(path, s); }
  const fd = openSync(path, 'r');
  try {
    const chunk = Buffer.alloc(4 * 1024 * 1024);
    while (s.offset < size) {
      const n = readSync(fd, chunk, 0, chunk.length, s.offset);
      if (!n) break;
      s.offset += n;
      let data = Buffer.concat([s.rest, chunk.subarray(0, n)]), nl;
      while ((nl = data.indexOf(10)) >= 0) {
        const line = data.subarray(0, nl).toString('utf8'); data = data.subarray(nl + 1);
        if (!line.includes('"usage"') && !line.includes('compact_boundary')) continue;
        let o; try { o = JSON.parse(line); } catch { continue; }
        if (o.type === 'system' && o.subtype === 'compact_boundary') { s.start = null; s.compactions++; continue; }
        const u = o.type === 'assistant' && !o.isSidechain && o.message?.usage;
        if (!u || !inputTokens(u)) continue;
        s.start ??= inputTokens(u);
        s.last = { cached: u.cache_read_input_tokens || 0, fresh: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), output: u.output_tokens || 0 };
      }
      s.rest = Buffer.from(data);
    }
  } finally { closeSync(fd); }
  return { start: s.start, compactions: s.compactions, ...s.last };
}
