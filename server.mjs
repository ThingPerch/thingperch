// Tiny local agent: serves ui/ and /state.json (context of the most recently active Claude Code session).
// State comes from the hook log (which session was last active) + the tail of that session's transcript (token usage only).
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync, copyFileSync, renameSync, readdirSync, readFileSync, openSync, readSync, closeSync, statSync, existsSync, statfsSync, chmodSync, rmSync } from 'node:fs';
import { join, extname, dirname, basename } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { homedir, cpus, networkInterfaces, uptime } from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { createRemote } from './spotify.mjs';
import { createAgents, agentConfig, saveAgent, claudeHooks, setClaudeHooks } from './agents.mjs';
import { waitingSessions, stillWaiting, contextHistory } from './claude.mjs';
import { sessionEnv, loadExtensions, extensionPage, extensionData, extensionAction, CSP } from './extensions.mjs';
import { systemAction, github, pageData, setCountdown, setNote, setList, setCity, toggleItem, weather, processes } from './extras.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const EVENTS = process.env.EVENTS || join(homedir(), '.local/state/thingperch/events.jsonl');
// Context window by model id (Anthropic's model table, November 2026). An unknown model is assumed to have the small window and is marked "~" on screen.
const MILLION = ['fable-5-2', 'fable-5-1', 'fable-5', 'mythos-5-2', 'mythos-5-1', 'opus-5-5', 'opus-5', 'opus-4-8', 'opus-4-7', 'opus-4-6', 'sonnet-5-5', 'sonnet-5', 'sonnet-4-6', 'haiku-5-5'];
const WINDOWS = { ...Object.fromEntries(MILLION.map(m => ['claude-' + m, 1_000_000])), 'claude-haiku-4-5': 200_000 };
const DEFAULT_WINDOW = 200_000;

function tailLines(path, bytes = 512 * 1024) {
  const size = statSync(path).size, start = Math.max(0, size - bytes), buf = Buffer.alloc(size - start);
  const fd = openSync(path, 'r'); readSync(fd, buf, 0, buf.length, start); closeSync(fd);
  const lines = buf.toString('utf8').split('\n');
  return start > 0 ? lines.slice(1) : lines; // first line may be cut in half
}

export function computeState(eventsPath = EVENTS) {
  if (!existsSync(eventsPath)) return { ok: false, reason: 'no-events' };
  let last = null, title = null;
  const ev = tailLines(eventsPath, 256 * 1024).map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean);
  for (let i = ev.length - 1; i >= 0; i--) {
    if (!last && ev[i].transcript_path) last = ev[i];
    if (last && !title && ev[i].session_id === last.session_id && ev[i].session_title) title = ev[i].session_title;
  }
  if (!last || !existsSync(last.transcript_path)) return { ok: false, reason: 'no-session' };
  for (const l of tailLines(last.transcript_path).reverse()) {
    let o; try { o = JSON.parse(l) } catch { continue }
    const u = o.type === 'assistant' && !o.isSidechain && o.message && o.message.usage;
    if (!u) continue;
    const tokens = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    const model = o.message.model, id = String(model).replace(/-\d{8}$/, ''), window = WINDOWS[id] || DEFAULT_WINDOW;
    return { ok: true, session: last.session_id, title, cwd: last.cwd, model, tokens, window,
             windowKnown: !!WINDOWS[id], pct: Math.round(tokens / window * 100), at: last.ts,
             history: contextHistory(last.transcript_path), waiting: sessions().items.filter(x => x.status === 'waiting').length };
  }
  return { ok: false, reason: 'no-usage-yet', session: last.session_id, title };
}




// ---------- pages (which screens the device shows, in order) ----------
// Interface language, one setting for the device, the settings app and the messages they show: 'en' (default) or 'it'.
const SETTINGS_FILE = process.env.SETTINGS_FILE || join(homedir(), '.config/thingperch/settings.json');
const LANGS = ['en', 'it'];
function getLang() { try { const l = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')).lang; return LANGS.includes(l) ? l : 'en'; } catch (e) { return 'en'; } }
function setLang(lang) {
  if (!LANGS.includes(lang)) return false;
  let s = {}; try { s = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')); } catch (e) {}
  mkdirSync(dirname(SETTINGS_FILE), { recursive: true });
  const tmp = SETTINGS_FILE + '.tmp'; writeFileSync(tmp, JSON.stringify({ ...s, lang }, null, 2)); renameSync(tmp, SETTINGS_FILE);
  return true;
}
const PAGES_FILE = process.env.PAGES_FILE || join(homedir(), '.config/thingperch/pages.json');
const BUILTIN_PAGES = ['claude', 'spotify', 'links', 'clock', 'pc', 'timer', 'weather', 'calendar', 'analog', 'progress', 'stopwatch', 'breathe', 'counter', 'note', 'checklist', 'processes', 'worldclock', 'countdown', 'pomodoro', 'water', 'wordclock', 'moon', 'home', 'system', 'music', 'focus', 'world', 'deck', 'github'];
function cleanPages(arr) {   // known ids only, no duplicates, missing ones appended as off, never all off
  const seen = new Set(), list = [], PAGE_IDS = [...BUILTIN_PAGES, ...loadExtensions().map(e => 'ext:' + e.id)];
  for (const x of Array.isArray(arr) ? arr : []) if (x && PAGE_IDS.includes(x.id) && !seen.has(x.id)) { seen.add(x.id); list.push({ id: x.id, on: x.on === true }); }
  for (const id of PAGE_IDS) if (!seen.has(id)) list.push({ id, on: false });
  if (!list.some(x => x.on)) list[0].on = true;
  return list;
}
function loadPages() {
  try { return cleanPages(JSON.parse(readFileSync(PAGES_FILE, 'utf8')).pages); }
  catch (e) { return cleanPages(['claude', 'spotify', 'links'].map(id => ({ id, on: true }))); }
}
function savePages(list) {
  mkdirSync(dirname(PAGES_FILE), { recursive: true });
  const tmp = PAGES_FILE + '.tmp'; writeFileSync(tmp, JSON.stringify({ pages: list }, null, 2)); renameSync(tmp, PAGES_FILE);
}

// ---------- open Claude sessions (name, folder and busy/idle only) ----------
const SESS_DIR = join(homedir(), '.claude/sessions');
function sessions() {
  const items = [];
  let waiting = new Map();
  try { waiting = waitingSessions(tailLines(EVENTS, 1024 * 1024).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)); } catch (e) {}
  try {
    for (const f of readdirSync(SESS_DIR).filter(f => f.endsWith('.json'))) {
      try {
        const s = JSON.parse(readFileSync(join(SESS_DIR, f), 'utf8'));
        if (!existsSync('/proc/' + Number(s.pid))) continue;
        const since = waiting.get(s.sessionId), asks = since !== undefined && stillWaiting(since, s);
        items.push({ name: String(s.name || basename(s.cwd || '') || 'chat').slice(0, 60), dir: basename(s.cwd || ''), status: asks ? 'waiting' : String(s.status || ''),
          sinceSec: asks ? Math.round((Date.now() - since) / 1000) : s.statusUpdatedAt ? Math.round((Date.now() - s.statusUpdatedAt) / 1000) : null });
      } catch (e) {}
    }
  } catch (e) {}
  const rank = x => x.status === 'idle' ? 2 : x.status === 'busy' ? 1 : 0;
  items.sort((a, b) => rank(a) - rank(b) || (a.sinceSec ?? 1e9) - (b.sinceSec ?? 1e9));
  return { ok: true, items };
}

// ---------- computer status ----------
const read = f => { try { return readFileSync(f, 'utf8').trim(); } catch (e) { return null; } };
const ls = d => { try { return readdirSync(d); } catch (e) { return []; } };
let prev = null;
function counters() {
  let busy = 0, total = 0, rx = 0, tx = 0;
  for (const c of cpus()) { const t = c.times, all = t.user + t.nice + t.sys + t.idle + t.irq; total += all; busy += all - t.idle; }
  const device = new Set(Object.entries(networkInterfaces()).filter(([, a]) => a.some(x => x.address.startsWith('10.42.1.'))).map(([n]) => n));
  for (const n of ls('/sys/class/net')) {   // physical interfaces only, without the link to the device itself
    if (device.has(n) || !existsSync('/sys/class/net/' + n + '/device')) continue;
    rx += Number(read('/sys/class/net/' + n + '/statistics/rx_bytes')) || 0; tx += Number(read('/sys/class/net/' + n + '/statistics/tx_bytes')) || 0;
  }
  return { at: Date.now(), busy, total, rx, tx };
}
// An active NVIDIA card wins; otherwise the integrated one (nvidia-smi would wake a sleeping laptop GPU, so a suspended card is left alone).
let rc6 = null;
async function integratedGpu(temp) {
  for (const card of ls('/sys/class/drm').filter(n => /^card\d+$/.test(n)).map(n => '/sys/class/drm/' + n)) {
    const busy = read(card + '/device/gpu_busy_percent');   // AMD says it directly
    if (busy !== null) return { pct: Number(busy), temp };
    const idleFile = card + '/gt/gt0/rc6_residency_ms';     // Intel: share of the time the card was not in its sleep state
    if (read(idleFile) === null) continue;
    const sample = () => ({ at: Date.now(), idle: Number(read(idleFile)) });
    if (!rc6 || Date.now() - rc6.at > 10_000) { rc6 = sample(); await new Promise(res => setTimeout(res, 250)); }
    const now = sample(), pct = 100 - (now.idle - rc6.idle) / Math.max(1, now.at - rc6.at) * 100;
    rc6 = now;
    return { pct: Math.round(Math.max(0, Math.min(100, pct))), temp, mhz: Number(read(card + '/gt_act_freq_mhz')) || null };
  }
  return null;
}
async function gpuState(chipTemp) {   // the integrated GPU shares the processor's chip, so it reports the chip's temperature
  const dev = ls('/sys/bus/pci/devices').map(d => '/sys/bus/pci/devices/' + d).find(d => read(d + '/vendor') === '0x10de' && (read(d + '/class') || '').startsWith('0x03'));
  if (dev && read(dev + '/power/runtime_status') !== 'suspended') {
    const nv = await new Promise(res => execFile('nvidia-smi', ['--query-gpu=utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'], { timeout: 1500 },
      (e, out) => { const [u, t] = String(out || '').split(',').map(Number); res(e || !Number.isFinite(u) ? null : { pct: u, temp: t }); }));
    if (nv) return nv;
  }
  return await integratedGpu(chipTemp) || (dev ? { asleep: true } : null);
}
async function pcState() {
  const now = counters(), p = prev && now.at - prev.at < 10_000 && now.total > prev.total ? prev : null; prev = now;
  const mem = read('/proc/meminfo') || '', kb = k => Number((new RegExp(k + ':\\s+(\\d+)').exec(mem) || [])[1]) || 0;
  const hw = ls('/sys/class/hwmon').map(d => '/sys/class/hwmon/' + d).find(d => read(d + '/name') === 'coretemp');
  const bat = ls('/sys/class/power_supply').find(n => /^BAT/.test(n));
  let disk = null; try { const s = statfsSync('/'); disk = { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch (e) {}
  return { ok: true, uptimeSec: Math.round(uptime()),
    cpu: { pct: p ? Math.round((now.busy - p.busy) / (now.total - p.total) * 100) : null, temp: hw ? Math.round(Number(read(hw + '/temp1_input')) / 1000) : null },
    gpu: await gpuState(hw ? Math.round(Number(read(hw + '/temp1_input')) / 1000) : null),
    ram: { used: (kb('MemTotal') - kb('MemAvailable')) * 1024, total: kb('MemTotal') * 1024 },
    disk,
    net: p ? { down: (now.rx - p.rx) / (now.at - p.at) * 1000, up: (now.tx - p.tx) / (now.at - p.at) * 1000 } : null,
    battery: bat ? { pct: Number(read('/sys/class/power_supply/' + bat + '/capacity')), status: read('/sys/class/power_supply/' + bat + '/status') } : null };
}

// ---------- Spotify search (Web API) ----------
// Client ID and secret are typed by the user in the admin GUI. They stay in this 0600 file: never sent back to the browser, never to the device, never logged.
const SPOTIFY_FILE = process.env.SPOTIFY_FILE || join(homedir(), '.config/thingperch/spotify.json');
let spToken = null;
const spKeys = () => { try { const k = JSON.parse(readFileSync(SPOTIFY_FILE, 'utf8')); return k.id && k.secret ? k : null; } catch (e) { return null; } };
async function spotifySearch(q, keys = spKeys()) {
  if (!keys) return { ok: false, reason: 'no-keys' };
  try {
    if (!spToken || spToken.id !== keys.id || spToken.secret !== keys.secret || Date.now() > spToken.until) {
      const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', signal: AbortSignal.timeout(8000), body: new URLSearchParams({ grant_type: 'client_credentials' }),
        headers: { authorization: 'Basic ' + Buffer.from(keys.id + ':' + keys.secret).toString('base64') } });
      if (!r.ok) return { ok: false, reason: 'bad-keys', status: r.status };
      const j = await r.json();
      spToken = { id: keys.id, secret: keys.secret, value: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
    }
    const r = await fetch('https://api.spotify.com/v1/search?' + new URLSearchParams({ q, type: 'track', limit: '5' }),
      { signal: AbortSignal.timeout(8000), headers: { authorization: 'Bearer ' + spToken.value } });
    if (!r.ok) return { ok: false, reason: 'search-refused', status: r.status };
    const items = ((await r.json()).tracks?.items || []).filter(Boolean).map(t => ({ uri: t.uri, title: t.name, artist: (t.artists || []).map(a => a.name).join(', ') }));
    return { ok: true, items };
  } catch (e) { return { ok: false, reason: 'network' }; }
}

// ---------- quick links ----------
// The device only ever receives {id, name, icon?}. Commands live in this file on the PC; a tap sends just the id.
const SC_FILE = process.env.SHORTCUTS_FILE || join(homedir(), '.config/thingperch/shortcuts.json');
const DEFAULT_SHORTCUTS = { shortcuts: [
  { id: 'brave',    name: 'Brave',    icon: 'brave-browser',            desktop: 'brave-browser.desktop', cmd: ['brave-browser-stable'] },
  { id: 'files',    name: 'File',     icon: 'org.gnome.Nautilus',       desktop: 'org.gnome.Nautilus.desktop', newWindow: true, cmd: ['nautilus', '--new-window'] },
  { id: 'terminal', name: 'Terminale', icon: 'org.gnome.Terminal',      desktop: 'org.gnome.Terminal.desktop', newWindow: true, cmd: ['gnome-terminal'] },
  { id: 'code',     name: 'VS Code',  icon: 'com.visualstudio.code',    desktop: 'com.visualstudio.code.desktop', cmd: ['flatpak', 'run', 'com.visualstudio.code'] },
  { id: 'spotify',  name: 'Spotify',  icon: 'com.spotify.Client',       desktop: 'com.spotify.Client.desktop', cmd: ['flatpak', 'run', 'com.spotify.Client'] },
  { id: 'discord',  name: 'Discord',  icon: 'com.discordapp.Discord',   desktop: 'com.discordapp.Discord.desktop', cmd: ['flatpak', 'run', 'com.discordapp.Discord'] },
  { id: 'claude',   name: 'Claude',   icon: 'claude-desktop',           desktop: 'com.anthropic.Claude.desktop', cmd: ['claude-desktop'] },
  { id: 'monitor',  name: 'Monitor',  icon: 'org.gnome.SystemMonitor',  desktop: 'org.gnome.SystemMonitor.desktop', cmd: ['gnome-system-monitor'] },
] };
// first run: keep only the defaults whose program is really there
export const installed = ([cmd, , app]) => cmd === 'flatpak'
  ? ['/var/lib/flatpak', join(homedir(), '.local/share/flatpak')].some(d => existsSync(join(d, 'app', app)))
  : (process.env.PATH || '').split(':').some(d => d && existsSync(join(d, cmd)));
function cleanShortcuts(arr) {
  if (!Array.isArray(arr) || arr.length > 24) return { ok: false, error: 'lista non valida (massimo 24 voci)' };
  const seen = new Set(), list = [];
  for (const x of arr) {
    if (!x || typeof x !== 'object') return { ok: false, error: 'voce non valida' };
    const id = String(x.id || ''), name = String(x.name || '').trim();
    if (!/^[\w-]{1,40}$/.test(id) || seen.has(id)) return { ok: false, error: 'id non valido o duplicato: ' + id };
    if (!name || name.length > 30) return { ok: false, error: 'nome non valido (1-30 caratteri): ' + id };
    if (!Array.isArray(x.cmd) || !x.cmd.length || x.cmd.length > 30 || !x.cmd.every(a => typeof a === 'string' && a.length > 0 && a.length <= 500))
      return { ok: false, error: 'comando non valido: ' + name };
    const e = { id, name, cmd: x.cmd };
    if (x.icon) { if (typeof x.icon !== 'string' || x.icon.length > 300) return { ok: false, error: 'icona non valida: ' + name }; e.icon = x.icon; }
    if (x.desktop) { if (!/^[\w.+-]+\.desktop$/.test(x.desktop)) return { ok: false, error: 'id .desktop non valido: ' + name }; e.desktop = x.desktop; }
    e.newWindow = x.newWindow === true;
    seen.add(id); list.push(e);
  }
  return { ok: true, list };
}
function saveShortcuts(list) {
  mkdirSync(dirname(SC_FILE), { recursive: true });
  if (existsSync(SC_FILE)) copyFileSync(SC_FILE, SC_FILE + '.bak');
  const tmp = SC_FILE + '.tmp'; writeFileSync(tmp, JSON.stringify({ shortcuts: list }, null, 2)); renameSync(tmp, SC_FILE);
}
function loadShortcuts() {
  try {
    if (!existsSync(SC_FILE)) saveShortcuts(DEFAULT_SHORTCUTS.shortcuts.filter(x => installed(x.cmd)));
    return JSON.parse(readFileSync(SC_FILE, 'utf8')).shortcuts
      .filter(x => x && /^[\w-]{1,40}$/.test(x.id) && typeof x.name === 'string' && Array.isArray(x.cmd) && x.cmd.length && x.cmd.every(a => typeof a === 'string'));
  } catch (e) { return []; }
}
// one-time, non-destructive migrations for files written by earlier versions
(function migrate() {
  try {
    let cur = loadShortcuts(), changed = false;
    const def = new Map(DEFAULT_SHORTCUTS.shortcuts.map(d => [d.id, d]));
    if (cur.some(x => !x.desktop && def.get(x.id))) { cur = cur.map(x => (!x.desktop && def.get(x.id)) ? { ...x, desktop: def.get(x.id).desktop } : x); changed = true; }
    // the file manager and the terminal used to open a new window each time, and the user wants to keep that
    if (!cur.some(x => 'newWindow' in x)) { cur = cur.map(x => ({ ...x, newWindow: !!(def.get(x.id) && def.get(x.id).newWindow) })); changed = true; }
    if (changed) saveShortcuts(cur);
  } catch (e) {}
})();

// installed applications, read from the .desktop files (for the configuration GUI)
const APP_DIRS = ['/usr/share/applications', '/usr/local/share/applications', join(homedir(), '.local/share/applications'),
  '/var/lib/flatpak/exports/share/applications', join(homedir(), '.local/share/flatpak/exports/share/applications'), '/var/lib/snapd/desktop/applications'];
export function splitArgs(str) {   // shell-like: whitespace separated, 'single' and "double" quotes, backslash escapes
  const out = []; let cur = '', q = null, has = false;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (q) { if (c === q) q = null; else if (c === '\\' && q === '"' && i + 1 < str.length) cur += str[++i]; else cur += c; }
    else if (c === '"' || c === "'") { q = c; has = true; }
    else if (/\s/.test(c)) { if (cur || has) { out.push(cur); cur = ''; has = false; } }
    else if (c === '\\' && i + 1 < str.length) cur += str[++i];
    else cur += c;
  }
  if (cur || has) out.push(cur);
  return out;
}
function parseDesktopFile(file) {
  const grp = /\[Desktop Entry\]([\s\S]*?)(?:\n\[|$)/.exec(readFileSync(file, 'utf8'));
  if (!grp) return null;
  const kv = {};
  for (const line of grp[1].split('\n')) { const m = /^([A-Za-z-]+(?:\[[^\]]+\])?)=(.*)$/.exec(line); if (m && !(m[1] in kv)) kv[m[1]] = m[2]; }
  if (kv.Type !== 'Application' || kv.NoDisplay === 'true' || kv.Hidden === 'true' || kv.Terminal === 'true' || !kv.Exec) return null;
  const lang = (process.env.LANG || '').split('.')[0];
  const name = kv['Name[' + lang + ']'] || kv['Name[' + lang.split('_')[0] + ']'] || kv.Name;
  const cmd = splitArgs(kv.Exec).map(t => t.replace(/%%/g, '\0').replace(/%[fFuUdDnNickvm]/g, '').replace(/\0/g, '%')).filter(t => t && t !== '@@' && !/^@@[a-z]$/.test(t));
  return name && cmd.length ? { desktop: basename(file), name, icon: kv.Icon || '', cmd } : null;
}
let appsCache = { at: 0, list: [] };
function scanApps() {
  if (Date.now() - appsCache.at < 30_000) return appsCache.list;
  const byId = new Map();
  for (const dir of APP_DIRS) {
    let files = []; try { files = readdirSync(dir).filter(f => f.endsWith('.desktop')); } catch (e) { continue; }
    for (const f of files) { try { const a = parseDesktopFile(join(dir, f)); if (a) byId.set(a.desktop, a); } catch (e) {} }   // later dirs (user-level) override
  }
  appsCache = { at: Date.now(), list: [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)) };
  return appsCache.list;
}
const ICON_ROOTS = ['/usr/share/icons/hicolor', '/var/lib/flatpak/exports/share/icons/hicolor', join(homedir(), '.local/share/flatpak/exports/share/icons/hicolor'),
  join(homedir(), '.local/share/icons/hicolor'), '/usr/share/icons/Zorin'];
const ICON_DIRS = ['scalable', '512x512', '256x256', '128x128', '64x64', '48x48'];
const iconCache = new Map();
function findIcon(name) {
  if (!name) return null;
  if (iconCache.has(name)) return iconCache.get(name);
  let found = null;
  if (name.startsWith('/')) found = existsSync(name) ? name : null;   // explicit path from the user's own config
  else if (/^[\w.+-]+$/.test(name)) {
    outer: for (const root of ICON_ROOTS) for (const d of ICON_DIRS) for (const ext of ['svg', 'png']) {
      const f = join(root, d, 'apps', name + '.' + ext); if (existsSync(f)) { found = f; break outer; }
    }
  }
  iconCache.set(name, found); return found;
}
const lastLaunch = new Map();
async function focusViaExtension(desktopId) {   // GNOME extension thingperch-focus: raises the app if open, starts it otherwise
  try {
    const out = await busctl(['call', 'org.thingperch.Focus', '/org/thingperch/Focus', 'org.thingperch.Focus', 'ActivateApp', 's', desktopId]);
    const m = /s "(\w+)"/.exec(out); return m ? m[1] : null;
  } catch (e) { return null; }
}
async function extensionAvailable() {
  try { return (await busctl(['list', '--no-legend'])).split('\n').some(l => l.startsWith('org.thingperch.Focus ')); } catch (e) { return false; }
}
async function launch(id) {
  const sc = loadShortcuts().find(x => x.id === id);
  if (!sc) return { ok: false, reason: 'unknown' };
  if (Date.now() - (lastLaunch.get(id) || 0) < 1500) return { ok: true, throttled: true };   // double taps
  lastLaunch.set(id, Date.now());
  if (sc.desktop && !sc.newWindow) { const r = await focusViaExtension(sc.desktop); if (r === 'focused' || r === 'launched') return { ok: true, mode: r }; }
  const env = await sessionEnv();
  return new Promise(res => {
    const c = spawn(sc.cmd[0], sc.cmd.slice(1), { detached: true, stdio: 'ignore', env });
    c.once('spawn', () => { c.unref(); res({ ok: true, mode: 'spawned' }); });
    c.once('error', e => res({ ok: false, reason: e.code || 'error' }));
  });
}

// ---------- plan limits (5 hours / weekly) ----------
// Source: the Claude desktop app's own history file; one sample ~every 15 min while the app runs: {"t": ms, "u": {"fh": 5-hour %, "sd": weekly %}}.
// Internal, undocumented format: may change with app updates. It has no reset times; the 5-hour reset is read best-effort from a record in the
// app's Local Storage (only that one number is extracted, nothing else is kept or sent).
const PLAN_FILE = process.env.PLAN_FILE || join(homedir(), '.config/Claude/plan-usage-history.json');
const LS_DIR = join(homedir(), '.config/Claude/Local Storage/leveldb');
let resetCache = { at: 0, value: null };
function fiveHourReset() {
  if (Date.now() - resetCache.at < 60_000) return resetCache.value;
  let best = null;
  try {
    for (const f of readdirSync(LS_DIR)) {
      if (!/\.(ldb|log)$/.test(f)) continue;
      const txt = readFileSync(join(LS_DIR, f)).toString('latin1');
      for (const m of txt.matchAll(/"resetsAt":(\d+),"utilization":(?:[\d.]+|null),"prevUtilization":[^,]*,"observedAt":([\d.]+)/g)) {
        if (!best || Number(m[2]) >= best.obs) best = { reset: Number(m[1]), obs: Number(m[2]) };
      }
    }
  } catch (e) {}
  const ms = best && best.reset * 1000, now = Date.now();
  resetCache = { at: now, value: ms && ms > now && ms < now + 5 * 3600_000 + 300_000 ? ms : null }; // only a still-valid 5 h window
  return resetCache.value;
}
export function planState() {
  try {
    const j = JSON.parse(readFileSync(PLAN_FILE, 'utf8')), s = j.samples && j.samples[j.samples.length - 1];
    if (!s || !s.u) return { ok: false, reason: 'no-samples' };
    const r = fiveHourReset();
    return { ok: true, fiveHour: s.u.fh, weekly: s.u.sd, ageSec: Math.round((Date.now() - s.t) / 1000), resetInSec: r ? Math.round((r - Date.now()) / 1000) : null };
  } catch (e) { return { ok: false, reason: 'unreadable' }; }
}

// ---------- media (MPRIS over D-Bus via busctl; MOCK=1 simulates a player for UI work) ----------
const MOCK = process.env.MOCK === '1';
const MP = '/org/mpris/MediaPlayer2', PI = 'org.mpris.MediaPlayer2.Player';
const busctl = args => new Promise((res, rej) => execFile('busctl', ['--user', ...args], { timeout: 3000 }, (e, out) => e ? rej(e) : res(out)));
const mock = { shuffle: false, loop: 'Playlist', playing: true, pos: 80e6, len: 215e6, vol: 0.5, t: Date.now(), trackid: '/mock/track/1' };
const mockPos = () => Math.min(mock.len, mock.pos + (mock.playing ? (Date.now() - mock.t) * 1000 : 0));
let playerCache = { name: null, at: 0 };
async function findPlayer() {
  if (Date.now() - playerCache.at < 3000) return playerCache.name;
  const names = (await busctl(['list', '--no-legend'])).split('\n').map(l => l.split(/\s+/)[0]).filter(n => n.startsWith('org.mpris.MediaPlayer2.'));
  playerCache = { name: names.find(n => /spotify/i.test(n)) || names[0] || null, at: Date.now() };
  return playerCache.name;
}
// Playback on the user's other devices (see spotify.mjs). The computer's player wins while it plays; `source` says where commands go.
const remote = createRemote({ keys: () => spKeys(), redirect: 'http://127.0.0.1:' + (Number(process.env.ADMIN_PORT) || 28751) + '/spotify/callback' });
let source = 'local';
export async function mediaState() {
  const local = await localState();
  if (MOCK || (local.ok && local.status === 'Playing')) { source = 'local'; return local; }
  const away = await remote.player();
  // stay on the other device after pausing it from here, instead of jumping back to a paused player on the computer
  if (away && (away.status === 'Playing' || !local.ok || source === 'remote')) { source = 'remote'; return away; }
  source = 'local'; return local;
}
async function localState() {
  if (MOCK) return { ok: true, mock: true, status: mock.playing ? 'Playing' : 'Paused', title: 'Brano di prova', artist: 'Artista',
    length: mock.len, position: mockPos(), volume: mock.vol, shuffle: mock.shuffle, loop: mock.loop, canSeek: true, trackId: mock.trackid, art: '/art?mock' };
  try {
    const name = await findPlayer();
    if (!name) return { ok: false, reason: 'no-player' };
    const j = JSON.parse(await busctl(['--json=short', 'call', name, MP, 'org.freedesktop.DBus.Properties', 'GetAll', 's', PI]));
    const a = j.data[0], m = (a.Metadata && a.Metadata.data) || {}, g = k => m[k] && m[k].data;
    return { ok: true, player: name, status: a.PlaybackStatus && a.PlaybackStatus.data, title: g('xesam:title'),
      artist: (g('xesam:artist') || [])[0], length: g('mpris:length') || 0, position: a.Position ? a.Position.data : 0,
      volume: a.Volume ? a.Volume.data : null, shuffle: !!(a.Shuffle && a.Shuffle.data), loop: a.LoopStatus ? a.LoopStatus.data : 'None', canSeek: !!(a.CanSeek && a.CanSeek.data), trackId: g('mpris:trackid'),
      art: g('mpris:artUrl') ? '/art?' + encodeURIComponent(g('mpris:trackid') || '') : null };
  } catch (e) { return { ok: false, reason: 'error' }; }
}
// Spotify ignores writes to the MPRIS Volume property (verified), so volume keys drive the default PipeWire sink.
const wp = args => new Promise((res, rej) => execFile('wpctl', args, { timeout: 2000 }, (e, out) => e ? rej(e) : res(out)));
// Same ceiling as the desktop: with GNOME's over-amplification on, its slider goes to +11 dB, which wpctl calls 1.53.
let ceiling = { at: 0, value: 1 };
const volumeMax = () => Date.now() - ceiling.at < 10_000 ? Promise.resolve(ceiling.value) : new Promise(res =>
  execFile('gsettings', ['get', 'org.gnome.desktop.sound', 'allow-volume-above-100-percent'], { timeout: 2000 }, (e, out) => {
    ceiling = { at: Date.now(), value: !e && String(out).trim() === 'true' ? 1.53 : 1 }; res(ceiling.value);
  }));
async function sinkVolume() {
  const m = /Volume:\s*([\d.]+)/.exec(await wp(['get-volume', '@DEFAULT_AUDIO_SINK@']));
  return m ? Number(m[1]) : null;
}
async function systemVolume(delta, set) {
  try {
    const max = await volumeMax();
    if (set != null) {
      if (!Number.isFinite(set) || set < 0 || set > max) return { ok: false, reason: 'bad-level' };
      await wp(['set-volume', '-l', String(max), '@DEFAULT_AUDIO_SINK@', set.toFixed(3)]);
    } else {
      if (!Number.isFinite(delta) || Math.abs(delta) > 0.5) return { ok: false, reason: 'bad-delta' };
      await wp(['set-volume', '-l', String(max), '@DEFAULT_AUDIO_SINK@', Math.round(Math.abs(delta) * 100) + '%' + (delta >= 0 ? '+' : '-')]);
    }
    const v = await sinkVolume();
    return v == null ? { ok: false, reason: 'parse' } : { ok: true, volume: v, max: await volumeMax() };
  } catch (e) { return { ok: false, reason: 'error' }; }
}
async function mediaCmd(cmd, q) {
  if (MOCK) {
    if (cmd === 'play-pause') { mock.pos = mockPos(); mock.t = Date.now(); mock.playing = !mock.playing; }
    else if (cmd === 'seek') { mock.pos = Math.round(Number(q.get('pos')) * 1e6); mock.t = Date.now(); }
    else if (cmd === 'volume') { mock.vol = q.has('set') ? Math.max(0, Math.min(1, Number(q.get('set')))) : Math.max(0, Math.min(1, mock.vol + Number(q.get('delta')))); return { ok: true, volume: mock.vol }; }
    else if (cmd === 'shuffle') mock.shuffle = q.get('on') === 'true';
    else if (cmd === 'repeat') mock.loop = q.get('mode');
    else if (cmd === 'next' || cmd === 'prev') { mock.pos = 0; mock.t = Date.now(); }
    return { ok: true };
  }
  // the computer's volume does not depend on any player being open
  if (cmd === 'volume') return systemVolume(Number(q.get('delta')), q.has('set') ? Number(q.get('set')) : null);
  const name = await findPlayer();
  if (source === 'remote' || (!name && remote.linked())) return remote.command(cmd, q);
  if (!name) return { ok: false, reason: 'no-player' };
  const call = (...a) => busctl(['call', name, MP, PI, ...a]);
  try {
    if (cmd === 'play-pause') await call('PlayPause');
    else if (cmd === 'next') await call('Next');
    else if (cmd === 'prev') await call('Previous');
    else if (cmd === 'shuffle') await busctl(['set-property', name, MP, PI, 'Shuffle', 'b', q.get('on') === 'true' ? 'true' : 'false']);
    else if (cmd === 'repeat') {
      const m = q.get('mode');
      if (!['None', 'Track', 'Playlist'].includes(m)) return { ok: false, reason: 'bad-mode' };
      await busctl(['set-property', name, MP, PI, 'LoopStatus', 's', m]);
    }
    else if (cmd === 'seek') {
      const st = await mediaState(), pos = Math.round(Number(q.get('pos')) * 1e6);
      if (!st.ok || !/^\/[\w\/]+$/.test(st.trackId || '') || !Number.isFinite(pos)) return { ok: false, reason: 'bad-seek' };
      await call('SetPosition', 'ox', st.trackId, String(Math.max(0, pos)));
    } else if (cmd === 'open') {   // play a search result: Spotify tracks only, and only on Spotify
      const uri = q.get('uri') || '';
      if (!/^spotify:track:[0-9A-Za-z]{22}$/.test(uri) || !/spotify/i.test(name)) return { ok: false, reason: 'bad-uri' };
      await call('OpenUri', 's', uri);
    }
    else return { ok: false, reason: 'unknown' };
    return { ok: true };
  } catch (e) { return { ok: false, reason: 'error' }; }
}
const artCache = new Map();
async function artFor(st) {
  if (MOCK) return { type: 'image/svg+xml', buf: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D97757"/><stop offset="1" stop-color="#5b2a6b"/></linearGradient></defs><rect width="400" height="400" fill="url(#g)"/><circle cx="200" cy="200" r="110" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="14"/><circle cx="200" cy="200" r="22" fill="#fff"/></svg>`) };
  let url;
  if (source === 'remote') url = /^https:\/\//.test(remote.artUrl() || '') ? remote.artUrl() : null;
  else {
    const name = await findPlayer();
    const j = JSON.parse(await busctl(['--json=short', 'get-property', name, MP, PI, 'Metadata']));
    url = j.data['mpris:artUrl'] && j.data['mpris:artUrl'].data;
  }
  if (!url) return null;
  if (artCache.has(url)) return artCache.get(url);
  let r;
  if (url.startsWith('file://')) r = { type: 'image/jpeg', buf: readFileSync(fileURLToPath(url)) };
  else if (/^https?:\/\//.test(url)) { const x = await fetch(url); r = { type: x.headers.get('content-type') || 'image/jpeg', buf: Buffer.from(await x.arrayBuffer()) }; }
  else return null;
  if (artCache.size > 20) artCache.delete(artCache.keys().next().value);
  artCache.set(url, r); return r;
}

// the agent page: Claude Code, Codex or a custom command (agents.mjs)
const HOOK_SCRIPT = join(HERE, 'hooks', 'log-event.sh');
const agents = createAgents({ env: sessionEnv, claude: { state: computeState, plan: planState, sessions,
  activity: () => { try { return statSync(EVENTS).mtimeMs; } catch (e) { return 0; } } } });

if (process.argv[2] === '--state') { console.log(JSON.stringify(computeState())); process.exit(0); }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
// Flash mode: the device reboots into the SoC's USB burn mode (what buttons 1+4 at power-on do), so flashthing-cli can write it.
// Same key and host check as the tunnel (bin/thingperch-link.sh), so only the paired computer can ask; the kernel's reboot-mode
// driver stores the reason for the bootloader. Unplugging the cable brings the device back to normal.
const DEVICE_HOST = (process.env.THINGPERCH_HOSTS || '10.42.1.74').split(/\s+/)[0];
// Runs one fixed command on the device over SSH (same key and host check as the tunnel); the output, or null on failure.
const deviceSsh = cmd => new Promise(res => {
  const cfg = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'thingperch');
  execFile('ssh', ['-i', join(cfg, 'device_ed25519'), '-o', 'IdentitiesOnly=yes', '-o', 'UserKnownHostsFile=' + join(cfg, 'known_hosts'),
    '-o', 'StrictHostKeyChecking=yes', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', 'root@' + DEVICE_HOST, cmd], { timeout: 10000 }, (e, out) => res(e ? null : String(out)));
});
const toFlashMode = async () => (await deviceSsh('(sleep 1; systemctl reboot --reboot-argument=maskrom) >/dev/null 2>&1 &')) !== null;
// Firmware update without buttons: image/scripts/flash.sh reboots the device into fastboot, writes the last build and boots it.
// One run at a time; its "step: " lines are the progress shown by the settings app and the device.
let fwJob = { state: 'idle', step: '' };
function startUpdate() {
  if (fwJob.state === 'running') return false;
  fwJob = { state: 'running', step: 'preparing' };
  const p = spawn(join(HERE, 'image', 'scripts', 'flash.sh'), [], { stdio: ['ignore', 'pipe', 'pipe'] });
  let tail = '';
  p.stdout.on('data', b => { for (const l of String(b).split('\n')) if (l.startsWith('step: ')) fwJob.step = l.slice(6); });
  p.stderr.on('data', b => { tail = (tail + b).slice(-300); });
  p.on('close', code => { fwJob = code === 0 ? { state: 'done', step: 'done' } : { state: 'error', step: fwJob.step, detail: tail.trim().split('\n').pop() || '' }; });
  p.on('error', () => { fwJob = { state: 'error', step: 'start failed' }; });
  return true;
}
// The device's settings panel (key M). Brightness levels match the bootloader's low/med/high; the backlight goes 0..160.
const BRIGHT = { low: 40, med: 100, high: 160 };
async function deviceInfo() {
  const out = await deviceSsh('. /etc/os-release; echo "$PRETTY_NAME"; cut -d" " -f1 /proc/uptime; cat /sys/class/backlight/backlight/brightness');
  if (out === null) return { ok: false };
  const [system, up, b] = out.trim().split('\n'), n = Number(b);
  return { ok: true, system, uptimeSec: Math.round(Number(up)), brightness: Object.keys(BRIGHT).find(k => BRIGHT[k] >= n) || 'high' };
}

// Device-facing API. It listens on a Unix socket only: the SSH tunnel (bin/thingperch-link.sh) forwards the device's localhost:28750 to it.
// A TCP port would be reachable by any web page open in the user's browser (a sandboxed iframe has Origin "null", like the device page).
// compat: X-Carthing is what firmware older than the ThingPerch rename sends; drop it once every device runs the new firmware.
const marked = req => req.headers['x-thingperch'] === '1' || req.headers['x-carthing'] === '1';
export const DEVICE_SOCK = process.env.THINGPERCH_SOCK || join(process.env.XDG_RUNTIME_DIR || join(homedir(), '.cache'), 'thingperch.sock');
let deviceSeen = 0;
const deviceHandler = async (req, res) => {
  const p = req.url.split('?')[0];
  // The UI shipped inside the device is a file:// page (Origin: null) calling this API through the SSH reverse tunnel.
  // Only that origin may read answers, and every action (POST) must carry X-Thingperch, which forces a preflight that other web pages fail.
  const origin = req.headers.origin;
  if (origin === 'null') {
    deviceSeen = Date.now();
    res.setHeader('Access-Control-Allow-Origin', 'null'); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  if (req.method === 'OPTIONS') {
    if (origin === 'null') { res.setHeader('Access-Control-Allow-Methods', 'GET, POST'); res.setHeader('Access-Control-Allow-Headers', 'X-Thingperch, X-Carthing'); res.setHeader('Access-Control-Max-Age', '600'); }
    res.writeHead(204); return res.end();
  }
  if (req.method === 'POST' && !marked(req)) { res.writeHead(403, { 'content-type': 'application/json' }); return res.end('{"ok":false,"reason":"header"}'); }
  if (p === '/state.json') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(await agents.read('state')));
  }
  const json = o => { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
  // the device clock is not set (no RTC): time comes from here
  if (p === '/pages.json') return json({ ok: true, pages: loadPages().filter(x => x.on).map(x => x.id), now: Date.now(), tz: new Date().getTimezoneOffset(), lang: getLang() });
  if (p === '/sessions.json') return json(await agents.read('sessions'));
  if (p === '/countdown.json') return json({ ok: true, text: pageData().countdown });
  if (p === '/world.json') return json({ ok: true, items: [['Londra', 'Europe/London'], ['New York', 'America/New_York'], ['San Francisco', 'America/Los_Angeles'], ['Tokyo', 'Asia/Tokyo'], ['Sydney', 'Australia/Sydney'], ['Dubai', 'Asia/Dubai']]
    .map(([name, timeZone]) => ({ name, time: new Intl.DateTimeFormat('it-IT', { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date()),
      day: new Intl.DateTimeFormat('it-IT', { timeZone, weekday: 'long' }).format(new Date()) })) });
  if (p === '/github.json') return json(await github());
  if (p === '/device/info') return json(await deviceInfo());
  if (p === '/device/lang' && req.method === 'POST') return json({ ok: setLang(new URL(req.url, 'http://x').searchParams.get('lang')) });
  if (p === '/device/brightness' && req.method === 'POST') {
    const lv = new URL(req.url, 'http://x').searchParams.get('level');
    if (!Object.hasOwn(BRIGHT, lv)) return json({ ok: false, reason: 'level' });
    return json({ ok: (await deviceSsh('echo ' + BRIGHT[lv] + ' > /sys/class/backlight/backlight/brightness')) !== null, level: lv });
  }
  if (p === '/device/update' && req.method === 'POST') return json({ ok: startUpdate() });
  if (p === '/action' && req.method === 'POST') return json(await systemAction(new URL(req.url, 'http://x').searchParams.get('id')));
  if (p === '/note.json') return json({ ok: true, text: pageData().note });
  if (p === '/list.json') return json({ ok: true, items: pageData().list });
  if (p === '/list' && req.method === 'POST') return json(toggleItem(Number(new URL(req.url, 'http://x').searchParams.get('i'))));
  if (p === '/weather.json') return json(await weather());
  if (p === '/processes.json') return json(await processes());
  const ext = /^\/ext\/([a-z0-9-]+)\/(page\.html|data\.json|action)$/.exec(p);
  if (ext) {   // only extensions whose page the user switched on
    const e = loadPages().some(x => x.on && x.id === 'ext:' + ext[1]) && loadExtensions().find(x => x.id === ext[1]);
    if (!e) { res.writeHead(404); return res.end('not found'); }
    if (ext[2] === 'data.json') return json(await extensionData(e));
    if (ext[2] === 'action') return req.method === 'POST' ? json(await extensionAction(e, new URL(req.url, 'http://x').searchParams.get('name'))) : json({ ok: false });
    try { const html = extensionPage(e); res.writeHead(200, { 'content-type': TYPES['.html'], 'content-security-policy': CSP, 'cache-control': 'no-store' }); return res.end(html); }
    catch (x) { res.writeHead(404); return res.end('no page.html'); }
  }
  if (p === '/pc.json') return json(await pcState());
  if (p === '/search.json') {   // the custom header forces a preflight, so other web pages cannot spend the user's search quota
    if (!marked(req)) return json({ ok: false, reason: 'header' });
    const q = (new URL(req.url, 'http://x').searchParams.get('q') || '').trim().slice(0, 80);
    return json(q ? await spotifySearch(q) : { ok: true, items: [] });
  }
  if (p === '/shortcuts.json') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, items: loadShortcuts().map(x => ({ id: x.id, name: x.name, icon: !!findIcon(x.icon) })) })); }
  if (p.startsWith('/icon/')) {
    const sc = loadShortcuts().find(x => x.id === decodeURIComponent(p.slice(6))), f = sc && findIcon(sc.icon);
    if (f) { res.writeHead(200, { 'content-type': f.endsWith('.svg') ? 'image/svg+xml' : 'image/png', 'cache-control': 'max-age=86400' }); return res.end(readFileSync(f)); }
    res.writeHead(404); return res.end('no icon');
  }
  if (p === '/launch' && req.method === 'POST') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(await launch(new URL(req.url, 'http://x').searchParams.get('id')))); }
  if (p === '/plan.json') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(await agents.read('plan'))); }
  if (p === '/volume.json') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); try { const v = MOCK ? mock.vol : await sinkVolume(); return res.end(JSON.stringify({ ok: v != null, volume: v, max: await volumeMax() })); } catch (e) { return res.end('{"ok":false}'); } }
  if (p === '/media.json') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(await mediaState())); }
  if (p.startsWith('/media/') && req.method === 'POST') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(await mediaCmd(p.slice(7), new URL(req.url, 'http://x').searchParams)));
  }
  if (p === '/art') {
    try { const a = await artFor(); if (a) { res.writeHead(200, { 'content-type': a.type, 'cache-control': 'max-age=3600' }); return res.end(a.buf); } } catch (e) {}
    res.writeHead(404); return res.end('no art');
  }
  const f = join(HERE, 'ui', p === '/' ? 'dashboard.html' : p.replace(/\.\./g, ''));
  if (!existsSync(f)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(f));
};
rmSync(DEVICE_SOCK, { force: true });
createServer(deviceHandler).listen(DEVICE_SOCK, () => { chmodSync(DEVICE_SOCK, 0o600); console.log('device API: ' + DEVICE_SOCK); });

// ---------- configuration GUI (admin) ----------
// Separate port, never forwarded to the device (only the device port is ever forwarded to it), so the device cannot reach or change the configuration.
// Defences against web pages in the user's browser: the Host header must be localhost (blocks DNS rebinding), a per-run token is embedded
// only in the page served to us (other sites cannot read it), and Origin must match when present.
const ADMIN_PORT = Number(process.env.ADMIN_PORT) || 28751;
const ADMIN_TOKEN = randomBytes(24).toString('hex');
const ADMIN_HOSTS = new Set(['localhost:' + ADMIN_PORT, '127.0.0.1:' + ADMIN_PORT]);
const ADMIN_ORIGINS = new Set(['http://localhost:' + ADMIN_PORT, 'http://127.0.0.1:' + ADMIN_PORT]);
const PREVIEW_TOKEN = randomBytes(24).toString('hex');
const EMULATOR_TOKEN = randomBytes(24).toString('hex');
const tokenOk = t => { const a = Buffer.from(String(t || '')), b = Buffer.from(ADMIN_TOKEN); return a.length === b.length && timingSafeEqual(a, b); };
const readBody = (req, max = 65536) => new Promise((res, rej) => {
  let n = 0; const chunks = [];
  req.on('data', c => { n += c.length; if (n > max) { rej(new Error('too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => res(Buffer.concat(chunks).toString('utf8'))); req.on('error', rej);
});
// The emulator: the device page with full actions, for trying things without a device. The path token is only in emulator.html, which other
// web sites cannot read, and it cannot be framed by them. Served on the settings port and, alone, on EMULATOR_PORT (for a tablet).
const RUN = randomBytes(6).toString('hex');
async function emulatorRoutes(req, res, p) {
  if (req.method === 'GET') {
    const send = (type, body, extra = {}) => { res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', ...extra }); res.end(body); return true; };
    if (p === '/emulator') return send(TYPES['.html'], readFileSync(join(HERE, 'admin', 'emulator.html'), 'utf8').replace('__EMU__', '/emu/' + EMULATOR_TOKEN).replace('__LANG__', getLang()),
      { 'content-security-policy': "frame-ancestors 'self'" });
    if (p === '/thing.css') return send('text/css', readFileSync(join(HERE, 'admin', 'thing.css')));
    if (p === '/emulator.webmanifest') return send('application/manifest+json', JSON.stringify({ name: 'ThingPerch emulatore', short_name: 'ThingPerch', start_url: '/emulator', display: 'fullscreen',
      background_color: '#0b0d11', theme_color: '#0b0d11', icons: [{ src: '/emulator-icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' }] }));
    if (p === '/emulator-icon.png') return send('image/png', readFileSync(join(HERE, 'desktop', 'thingperch-512.png')));
    // lets an open emulator follow changes: "page" = the device page, "shell" = the emulator itself or a restarted service (new token)
    if (p === '/emulator-version') return send('application/json', JSON.stringify({ page: statSync(join(HERE, 'ui', 'dashboard.html')).mtimeMs,
      shell: RUN + statSync(join(HERE, 'admin', 'emulator.html')).mtimeMs }));
  }
  const emu = '/emu/' + EMULATOR_TOKEN;
  if (!p.startsWith(emu + '/')) return false;
  req.url = req.url.slice(emu.length); delete req.headers.origin; await deviceHandler(req, res); return true;
}
// Only the emulator, never the settings: this is the port forwarded to a tablet (adb reverse), where any app could reach it.
const EMULATOR_PORT = Number(process.env.EMULATOR_PORT) || 28752;
createServer(async (req, res) => {
  try {
    if (!['localhost:' + EMULATOR_PORT, '127.0.0.1:' + EMULATOR_PORT].includes(req.headers.host)) { res.writeHead(403); return res.end('host'); }
    if (!await emulatorRoutes(req, res, new URL(req.url, 'http://x').pathname)) { res.writeHead(404); res.end('not found'); }
  } catch (e) { res.writeHead(500); res.end('error'); }
}).listen(EMULATOR_PORT, '127.0.0.1', () => console.log('emulator: http://localhost:' + EMULATOR_PORT + '/emulator'));

createServer(async (req, res) => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  try {
    if (!ADMIN_HOSTS.has(req.headers.host)) return send(403, { error: 'host' });
    const p = new URL(req.url, 'http://x').pathname, q = new URL(req.url, 'http://x').searchParams;
    if (p === '/' && req.method === 'GET')
      return send(200, readFileSync(join(HERE, 'admin', 'index.html'), 'utf8').replace('__TOKEN__', ADMIN_TOKEN).replace('__LANG__', getLang()), 'text/html; charset=utf-8');
    if (await emulatorRoutes(req, res, p)) return;
    // read-only copy of the device page for the live preview: GET only, no extensions
    const pre = '/preview/' + PREVIEW_TOKEN;
    if (p.startsWith(pre + '/') && req.method === 'GET' && !p.startsWith(pre + '/ext/') && !p.startsWith(pre + '/search')) {
      req.url = req.url.slice(pre.length); delete req.headers.origin; return await deviceHandler(req, res);
    }
    if (p === '/api/icon' && req.method === 'GET') {   // image tags cannot send headers; names only (no paths), theme directories only
      const name = q.get('name') || '', f = /^[\w.+-]+$/.test(name) ? findIcon(name) : null;
      if (!f) return send(404, 'no icon', 'text/plain');
      res.writeHead(200, { 'content-type': f.endsWith('.svg') ? 'image/svg+xml' : 'image/png', 'cache-control': 'max-age=3600' }); return res.end(readFileSync(f));
    }
    // Spotify sends the browser back here after the sign-in: no token possible, the one-time `state` protects it
    if (p === '/spotify/callback' && req.method === 'GET') {
      const done = await remote.finishLogin(q).catch(() => false);
      return send(done ? 200 : 400, '<!doctype html><meta charset="utf-8"><title>ThingPerch</title><body style="font:18px system-ui;background:#161513;color:#f5f1e6;padding:40px">'
        + (getLang() === 'it' ? (done ? 'Spotify collegato.' : 'Accesso non riuscito: riprova dall\u2019app.') + ' <a style="color:#ffcc33" href="/">Torna a ThingPerch</a>'
          : (done ? 'Spotify connected.' : 'Sign-in failed: try again from the app.') + ' <a style="color:#ffcc33" href="/">Back to ThingPerch</a>'), 'text/html; charset=utf-8');
    }
    if (!tokenOk(req.headers['x-ct-token'])) return send(403, { error: 'token' });
    if (req.headers.origin && !ADMIN_ORIGINS.has(req.headers.origin)) return send(403, { error: 'origin' });
    if (p === '/api/shortcuts' && req.method === 'GET') return send(200, { shortcuts: loadShortcuts() });
    if (p === '/api/shortcuts' && req.method === 'PUT') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'content-type' });
      let body; try { body = JSON.parse(await readBody(req)); } catch (e) { return send(400, { error: 'json non valido' }); }
      const r = cleanShortcuts(body && body.shortcuts);
      if (!r.ok) return send(400, { error: r.error });
      saveShortcuts(r.list); return send(200, { ok: true, count: r.list.length });
    }
    if (p === '/api/lang' && req.method === 'GET') return send(200, { lang: getLang(), langs: LANGS });
    if (p === '/api/lang' && req.method === 'PUT') {
      let body; try { body = JSON.parse(await readBody(req)); } catch (e) { return send(400, { error: 'json non valido' }); }
      return setLang(body && body.lang) ? send(200, { lang: getLang() }) : send(400, { error: 'lingua non valida' });
    }
    if (p === '/api/pages' && req.method === 'GET') return send(200, { pages: loadPages(),
      extensions: loadExtensions().map(e => ({ id: e.id, name: e.name, description: e.description,
        commands: [e.data?.command, ...Object.values(e.actions)].filter(Boolean).map(c => c.join(' ')) })) });
    if (p === '/api/pagedata' && req.method === 'GET') { const d = pageData(); return send(200, { countdown: d.countdown, note: d.note, list: d.list.map(x => x.text).join('\n'), city: d.city?.name || '' }); }
    if (p === '/api/pagedata' && req.method === 'PUT') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'content-type' });
      let body; try { body = JSON.parse(await readBody(req)); } catch (e) { return send(400, { error: 'json non valido' }); }
      if (typeof body?.note === 'string') setNote(body.note);
      if (typeof body?.countdown === 'string') setCountdown(body.countdown);
      if (typeof body?.list === 'string') setList(body.list);
      if (typeof body?.city === 'string') {
        let city; try { city = await setCity(body.city); } catch (e) { return send(502, { error: 'servizio meteo non raggiungibile' }); }
        if (!city) return send(404, { error: 'città non trovata' });
        return send(200, { ok: true, city: city.name || '' });
      }
      return send(200, { ok: true });
    }
    if (p === '/api/pages' && req.method === 'PUT') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'content-type' });
      let body; try { body = JSON.parse(await readBody(req)); } catch (e) { return send(400, { error: 'json non valido' }); }
      const list = cleanPages(body && body.pages); savePages(list); return send(200, { pages: list });
    }
    if (p === '/api/spotify' && req.method === 'GET') return send(200, { configured: !!spKeys(), linked: remote.linked() });
    if (p === '/api/spotify/login' && req.method === 'POST') { const url = remote.loginUrl(); return url ? send(200, { url }) : send(409, { error: 'prima salva Client ID e Client Secret' }); }
    if (p === '/api/spotify/user' && req.method === 'DELETE') { remote.forget(); return send(200, { linked: false }); }
    if (p === '/api/spotify' && req.method === 'DELETE') { rmSync(SPOTIFY_FILE, { force: true }); spToken = null; remote.forget(); return send(200, { configured: false }); }
    if (p === '/api/spotify' && req.method === 'PUT') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'content-type' });
      let body; try { body = JSON.parse(await readBody(req)); } catch (e) { return send(400, { error: 'json non valido' }); }
      const keys = { id: String(body?.id || '').trim(), secret: String(body?.secret || '').trim() };
      if (![keys.id, keys.secret].every(v => /^[0-9a-zA-Z]{20,64}$/.test(v))) return send(400, { error: 'Client ID e Client Secret sono due codici di lettere e numeri: controlla di averli copiati interi' });
      mkdirSync(dirname(SPOTIFY_FILE), { recursive: true });
      writeFileSync(SPOTIFY_FILE, JSON.stringify(keys), { mode: 0o600 }); chmodSync(SPOTIFY_FILE, 0o600); spToken = null; remote.forget();
      const t = await spotifySearch('Bohemian Rhapsody', keys);
      return send(200, { configured: true, test: { ok: t.ok, reason: t.reason, status: t.status, count: t.items?.length } });
    }
    const agentState = () => { const c = agentConfig(); return { agent: c.agent, command: c.command, name: c.name, active: agents.active(), installed: agents.installed(),
      hooks: claudeHooks(HOOK_SCRIPT), jq: ['/usr/bin/jq', '/usr/local/bin/jq', '/bin/jq'].some(f => existsSync(f)) }; };
    if (p === '/api/agent' && req.method === 'GET') return send(200, agentState());
    if (p === '/api/agent' && req.method === 'PUT') {
      if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'content-type' });
      let body; try { body = JSON.parse(await readBody(req)); } catch (e) { return send(400, { error: 'json non valido' }); }
      return saveAgent(body || {}) ? send(200, agentState()) : send(400, { error: 'scelta non valida' });
    }
    if (p === '/api/agent/claude' && (req.method === 'POST' || req.method === 'DELETE')) {
      try { setClaudeHooks(HOOK_SCRIPT, req.method === 'POST'); } catch (e) { return send(409, { error: 'le impostazioni di Claude non sono leggibili: non le ho toccate' }); }
      return send(200, agentState());
    }
    if (p === '/api/apps' && req.method === 'GET') return send(200, { apps: scanApps() });
    if (p === '/api/device/update' && req.method === 'GET') return send(200, fwJob);
    if (p === '/api/device/update' && req.method === 'POST') {
      if (Date.now() - deviceSeen > 8000) return send(409, { error: 'il dispositivo non è collegato' });
      return startUpdate() ? send(200, fwJob) : send(409, { error: 'un aggiornamento è già in corso' });
    }
    if (p === '/api/device/flashmode' && req.method === 'POST') {
      if (Date.now() - deviceSeen > 8000) return send(409, { error: 'il dispositivo non è collegato' });
      return (await toFlashMode()) ? send(200, { ok: true }) : send(502, { error: 'il dispositivo non ha accettato il comando' });
    }
    if (p === '/api/status' && req.method === 'GET') return send(200, { extension: await extensionAvailable(), device: Date.now() - deviceSeen < 8000, preview: '/preview/' + PREVIEW_TOKEN + '/' });
    return send(404, { error: 'not found' });
  } catch (e) { return send(500, { error: 'errore interno' }); }
}).listen(ADMIN_PORT, '127.0.0.1', () => console.log('settings: http://localhost:' + ADMIN_PORT + '/'));
