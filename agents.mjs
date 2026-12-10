// Which coding agent the agent page shows. Claude Code and Codex are read from their own files; any other agent can be fed by a command
// that prints JSON (docs/en/AGENTS.md). Only names, states, numbers and token counts are read.
import { readFileSync, writeFileSync, renameSync, copyFileSync, mkdirSync, readdirSync, statSync, openSync, readSync, closeSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';

export const AGENTS = { claude: { name: 'Claude', color: '#d97757' }, codex: { name: 'Codex', color: '#10a37f' }, custom: { name: 'Agente', color: '#60a5fa' } };
const home = () => process.env.AGENT_HOME || homedir();
const FILE = () => process.env.AGENT_FILE || join(homedir(), '.config/thingperch/agent.json');
const writeJson = (file, value, mode) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file + '.tmp', JSON.stringify(value, null, 2) + '\n', { mode }); renameSync(file + '.tmp', file); };

export function agentConfig() {
  let c = {}; try { c = JSON.parse(readFileSync(FILE(), 'utf8')); } catch (e) {}
  return { agent: ['auto', ...Object.keys(AGENTS)].includes(c.agent) ? c.agent : 'auto', command: Array.isArray(c.command) ? c.command : [], name: String(c.name || '') };
}
export function saveAgent({ agent, command, name }) {
  if (!['auto', ...Object.keys(AGENTS)].includes(agent)) return false;
  if (!Array.isArray(command) || command.length > 30 || !command.every(a => typeof a === 'string' && a.length > 0 && a.length <= 500)) return false;
  writeJson(FILE(), { agent, command, name: String(name || '').slice(0, 20) });
  return true;
}

// ---------- Codex: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl (format learnt from PhoneBox, MIT) ----------
const codexRoot = () => join(process.env.CODEX_HOME || join(home(), '.codex'), 'sessions');
function rollouts() {
  const out = [], walk = (dir, depth) => {
    let entries = []; try { entries = readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const x of entries) {
      const path = join(dir, x.name);
      if (x.isDirectory() && depth < 4) walk(path, depth + 1);
      else if (/^rollout-.*\.jsonl$/.test(x.name)) { try { out.push({ path, at: statSync(path).mtimeMs, size: statSync(path).size }); } catch (e) {} }
    }
  };
  walk(codexRoot(), 0);
  return out.sort((a, b) => b.at - a.at);
}
function slice(path, from, length) {
  const buf = Buffer.alloc(length), fd = openSync(path, 'r');
  try { return buf.subarray(0, readSync(fd, buf, 0, length, from)).toString('utf8'); } finally { closeSync(fd); }
}
const parse = l => { try { return JSON.parse(l); } catch (e) { return null; } };
export function readRollout(file) {
  const head = slice(file.path, 0, Math.min(file.size, 4 * 1024 * 1024)).split('\n', 1)[0];
  const out = { cwd: parse(head)?.payload?.cwd || '', model: null, tokens: null, window: null, limits: null, limitsAt: null, lifecycle: null, last: null };
  const from = Math.max(0, file.size - 1024 * 1024);
  for (const o of slice(file.path, from, file.size - from).split('\n').map(parse)) {
    const p = o?.payload;
    if (!p) continue;
    if (o.type === 'turn_context') out.model = p.model || out.model;
    if (p.type === 'token_count') {
      if (p.info?.last_token_usage) { const u = p.info.last_token_usage; out.tokens = u.input_tokens || 0; out.window = p.info.model_context_window || out.window; out.last = { cached: u.cached_input_tokens || 0, fresh: (u.input_tokens || 0) - (u.cached_input_tokens || 0), output: u.output_tokens || 0 }; }
      if (p.rate_limits) { out.limits = p.rate_limits; out.limitsAt = Date.parse(o.timestamp) || file.at; }
    }
    if (['task_started', 'task_complete', 'turn_aborted'].includes(p.type)) out.lifecycle = p.type;
  }
  return out;
}
const codex = {
  installed: () => existsSync(codexRoot()),
  activity: () => rollouts()[0]?.at || 0,
  state() {
    const file = rollouts()[0];
    if (!file) return { ok: false, reason: 'no-session' };
    const r = readRollout(file);
    if (r.tokens == null || !r.window) return { ok: false, reason: 'no-usage-yet' };
    return { ok: true, title: basename(r.cwd), cwd: r.cwd, model: r.model, tokens: r.tokens, window: r.window, windowKnown: true, pct: Math.round(r.tokens / r.window * 100), history: r.last };
  },
  plan() {
    for (const file of rollouts().slice(0, 5)) {
      const r = readRollout(file);
      if (!r.limits) continue;
      const { primary: a, secondary: b } = r.limits;
      const reset = a?.resets_at ? a.resets_at * 1000 : a?.resets_in_seconds ? r.limitsAt + a.resets_in_seconds * 1000 : null;
      return { ok: true, fiveHour: Math.round(a?.used_percent || 0), weekly: Math.round(b?.used_percent || 0), ageSec: Math.round((Date.now() - r.limitsAt) / 1000), resetInSec: reset > Date.now() ? Math.round((reset - Date.now()) / 1000) : null };
    }
    return { ok: false, reason: 'no-samples' };
  },
  sessions() {
    return { ok: true, items: rollouts().filter(f => Date.now() - f.at < 3 * 3600_000).slice(0, 8).map(f => {
      const r = readRollout(f), dir = basename(r.cwd);
      // a turn that stopped writing minutes ago was interrupted
      return { name: dir || 'codex', dir, status: r.lifecycle === 'task_started' && Date.now() - f.at < 180_000 ? 'busy' : 'idle', sinceSec: Math.round((Date.now() - f.at) / 1000) };
    }) };
  },
};

// ---------- any other agent: a command printing {"state":{…},"plan":{…},"sessions":[…]} ----------
let customCache = { at: 0, key: '', value: null };
function runCustom(command, env) {
  const key = JSON.stringify(command);
  if (customCache.key === key && Date.now() - customCache.at < 5000) return customCache.value;
  const value = new Promise(res => command.length ? execFile(command[0], command.slice(1), { env, timeout: 5000, maxBuffer: 65536 }, (e, out) => res(e ? null : parse(String(out)))) : res(null));
  customCache = { at: Date.now(), key, value };
  return value;
}
const num = v => (Number.isFinite(v) ? v : null);
export function shapeCustom(data) {
  const s = data?.state, p = data?.plan;
  return {
    state: s && num(s.tokens) != null && s.window > 0 ? { ok: true, title: String(s.title || '').slice(0, 60), model: String(s.model || ''), tokens: s.tokens, window: s.window, windowKnown: true, pct: Math.round(s.tokens / s.window * 100) } : { ok: false, reason: data ? 'no-state' : 'command-failed' },
    plan: p && (num(p.fiveHour) != null || num(p.weekly) != null) ? { ok: true, fiveHour: Math.round(p.fiveHour || 0), weekly: Math.round(p.weekly || 0), ageSec: num(p.ageSec) || 0, resetInSec: num(p.resetInSec) } : { ok: false, reason: 'no-samples' },
    sessions: { ok: true, items: (Array.isArray(data?.sessions) ? data.sessions : []).slice(0, 8).map(x => ({ name: String(x?.name || 'chat').slice(0, 60), dir: String(x?.dir || '').slice(0, 60), status: ['busy', 'idle', 'waiting'].includes(x?.status) ? x.status : 'idle', sinceSec: num(x?.sinceSec) })) },
  };
}

// ---------- Claude Code hooks: connecting means adding our log script to ~/.claude/settings.json ----------
const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop'];
const SETTINGS = () => process.env.CLAUDE_SETTINGS || join(home(), '.claude/settings.json');
const ours = c => /(^|\/)log-event\.sh["']?$/.test(String(c || ''));
function readSettings() {
  if (!existsSync(SETTINGS())) return {};
  return JSON.parse(readFileSync(SETTINGS(), 'utf8'));   // unreadable JSON throws: never overwrite what we do not understand
}
export function claudeHooks(script) {
  let s; try { s = readSettings(); } catch (e) { return 'unreadable'; }
  const commands = EVENTS.map(ev => (s.hooks?.[ev] || []).flatMap(x => x.hooks || []).map(h => h.command).filter(ours));
  if (commands.every(c => c.some(x => x.replace(/^["']|["']$/g, '') === script))) return 'connected';
  return commands.some(c => c.length) ? 'other' : 'no';
}
export function setClaudeHooks(script, on) {
  const s = readSettings();
  if (existsSync(SETTINGS())) copyFileSync(SETTINGS(), SETTINGS() + '.thingperch-bak');
  const hooks = { ...(s.hooks || {}) };
  for (const ev of EVENTS) {
    const kept = (hooks[ev] || []).map(x => ({ ...x, hooks: (x.hooks || []).filter(h => !ours(h.command)) })).filter(x => x.hooks.length);
    if (on) kept.push({ hooks: [{ type: 'command', command: /\s/.test(script) ? '"' + script + '"' : script }] });
    if (kept.length) hooks[ev] = kept; else delete hooks[ev];
  }
  const next = { ...s, hooks };
  if (!Object.keys(hooks).length) delete next.hooks;
  writeJson(SETTINGS(), next);
}

// claude = { state, plan, sessions, activity } provided by the server, which already reads Claude's files
export function createAgents({ claude, env }) {
  const sources = { claude: { ...claude, installed: () => existsSync(join(home(), '.claude')) }, codex };
  const active = () => {
    const c = agentConfig();
    if (c.agent !== 'auto') return c.agent;
    return Object.keys(sources).filter(k => sources[k].installed()).sort((a, b) => sources[b].activity() - sources[a].activity())[0] || 'claude';
  };
  const read = async what => {
    const id = active();
    const value = id === 'custom' ? shapeCustom(await runCustom(agentConfig().command, await env()))[what] : sources[id][what]();
    const name = id === 'custom' && agentConfig().name || AGENTS[id].name;
    return what === 'state' ? { ...value, agent: { id, name, color: AGENTS[id].color } } : value;
  };
  return { active, read, installed: () => Object.fromEntries(Object.keys(sources).map(k => [k, sources[k].installed()])) };
}
