// Extensions: a folder with extension.json and page.html in ~/.config/thingperch/extensions/<id>/ (see docs/en/SDK.md).
// Their commands run on the computer as the user, so nothing of an extension is served or run until its page is switched on.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';

export const EXT_DIR = process.env.EXT_DIR || join(homedir(), '.config/thingperch/extensions');
const isCommand = c => Array.isArray(c) && c.length > 0 && c.every(a => typeof a === 'string' && a.length > 0);

export function loadExtensions() {
  let ids = []; try { ids = readdirSync(EXT_DIR); } catch (e) {}
  const list = [];
  for (const id of ids.sort().filter(i => /^[a-z0-9-]{1,32}$/.test(i))) {
    try {
      const dir = join(EXT_DIR, id), m = JSON.parse(readFileSync(join(dir, 'extension.json'), 'utf8'));
      const actions = Object.fromEntries(Object.entries(m.actions || {}).filter(([k, c]) => /^[\w-]{1,32}$/.test(k) && isCommand(c)));
      const data = m.data && isCommand(m.data.command) ? { command: m.data.command, every: Math.max(1, Number(m.data.every) || 5) } : null;
      list.push({ id, dir, name: String(m.name || id).slice(0, 30), description: String(m.description || '').slice(0, 120), data, actions });
    } catch (e) {}
  }
  return list;
}

// injected at the top of page.html
const SDK = `<script>(()=>{const L=[];let last;
window.thingperch={onData(f){L.push(f);if(last!==undefined)f(last)},action(name){parent.postMessage({thingperch:'action',name},'*')}};
addEventListener('message',e=>{if(e.source===parent&&e.data&&e.data.thingperch==='data'){last=e.data.data;L.forEach(f=>f(last))}});
addEventListener('wheel',e=>parent.postMessage({thingperch:'wheel',delta:e.deltaX||e.deltaY},'*'),{passive:true});})()</script>`;
// the page cannot open connections of its own: it only talks to the dashboard through postMessage
export const CSP = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:";
export const extensionPage = ext => '<!doctype html><meta charset="utf-8">' + SDK + readFileSync(join(ext.dir, 'page.html'), 'utf8').replace(/^\s*<!doctype html>/i, '');

// The service can start before the desktop has published DISPLAY & co (it does at login): ask the user manager when something is launched.
const SESSION_VARS = /^(DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|XDG_CURRENT_DESKTOP|XDG_SESSION_TYPE|XDG_DATA_DIRS|DESKTOP_SESSION|LANG)=(.*)$/;
export const sessionEnv = () => new Promise(res => execFile('systemctl', ['--user', 'show-environment'], { timeout: 3000 }, (e, out) => {
  const env = { ...process.env };
  for (const line of String(out || '').split('\n')) { const m = SESSION_VARS.exec(line); if (m) env[m[1]] = m[2]; }
  res(env);
}));
const run = async (ext, command) => { const env = await sessionEnv(); return new Promise(res => execFile(command[0], command.slice(1), { cwd: ext.dir, env, timeout: 5000, maxBuffer: 65536 },
  (error, out) => res({ error, out: String(out || '') }))); };
const cache = new Map(), lastAction = new Map();
export async function extensionData(ext) {
  if (!ext.data) return { ok: true, data: null };
  const c = cache.get(ext.id);
  if (c && Date.now() - c.at < ext.data.every * 1000) return c.value;
  const value = run(ext, ext.data.command).then(({ error, out }) => {
    if (error) return { ok: false, reason: 'command-failed' };
    try { return { ok: true, data: JSON.parse(out) }; } catch (e) { return { ok: true, data: out.trim() }; }
  });
  cache.set(ext.id, { at: Date.now(), value });
  return value;
}
export async function extensionAction(ext, name) {
  const command = Object.hasOwn(ext.actions, name) ? ext.actions[name] : null;
  if (!command) return { ok: false, reason: 'unknown-action' };
  const key = ext.id + '/' + name;
  if (Date.now() - (lastAction.get(key) || 0) < 500) return { ok: true, throttled: true };
  lastAction.set(key, Date.now());
  const { error } = await run(ext, command);
  cache.delete(ext.id);
  return error ? { ok: false, reason: 'command-failed' } : { ok: true };
}
