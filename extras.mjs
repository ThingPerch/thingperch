// Data behind the optional pages: note and checklist (written in the companion app), weather and top processes.
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';

const FILE = process.env.PAGEDATA_FILE || join(homedir(), '.config/thingperch/pagedata.json');
export function pageData() {
  let d = {}; try { d = JSON.parse(readFileSync(FILE, 'utf8')); } catch (e) {}
  return { countdown: String(d.countdown || ''), note: String(d.note || ''), list: Array.isArray(d.list) ? d.list : [], city: d.city || null };
}
function save(d) {
  mkdirSync(dirname(FILE), { recursive: true });
  const tmp = FILE + '.tmp'; writeFileSync(tmp, JSON.stringify(d, null, 2)); renameSync(tmp, FILE);
}
export function setNote(text) { save({ ...pageData(), note: String(text).slice(0, 600) }); }
export function setCountdown(text) { save({ ...pageData(), countdown: String(text).trim().slice(0, 60) }); }
export function setList(lines) {   // keeps the tick of the entries whose text did not change
  const d = pageData(), done = new Set(d.list.filter(x => x.done).map(x => x.text));
  save({ ...d, list: String(lines).split('\n').map(t => t.trim().slice(0, 60)).filter(Boolean).slice(0, 8).map(text => ({ text, done: done.has(text) })) });
}
export function toggleItem(i) {
  const d = pageData();
  if (!d.list[i]) return { ok: false, reason: 'unknown' };
  d.list[i].done = !d.list[i].done; save(d); return { ok: true, items: d.list };
}

// weather: Open-Meteo, no key. The city name is sent only when the user saves it; its coordinates only while the weather page is shown.
const get = async url => { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('http ' + r.status); return r.json(); };
let forecast = null;
export async function setCity(name) {
  const q = String(name).trim().slice(0, 60);
  let city = null;
  if (q) {
    const hit = (await get('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name: q, count: '1', language: 'it' }))).results?.[0];
    if (!hit) return null;
    city = { name: hit.name, lat: hit.latitude, lon: hit.longitude };
  }
  save({ ...pageData(), city }); forecast = null; return city || true;
}
export async function weather() {
  const { city } = pageData();
  if (!city) return { ok: false, reason: 'no-city' };
  if (forecast && Date.now() - forecast.at < 15 * 60_000) return forecast.value;
  try {
    const j = await get('https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({ latitude: city.lat, longitude: city.lon,
      current: 'temperature_2m,weather_code', daily: 'weather_code,temperature_2m_max,temperature_2m_min', hourly: 'temperature_2m,weather_code', forecast_hours: '12', timezone: 'auto', forecast_days: '5' }));
    const value = { ok: true, city: city.name, temp: Math.round(j.current.temperature_2m), code: j.current.weather_code,
      hours: j.hourly.time.map((t, i) => ({ time: t.slice(11, 16), temp: Math.round(j.hourly.temperature_2m[i]), code: j.hourly.weather_code[i] })).filter((_, i) => i % 2 === 0).slice(0, 6),
      days: j.daily.time.map((date, i) => ({ date, code: j.daily.weather_code[i], max: Math.round(j.daily.temperature_2m_max[i]), min: Math.round(j.daily.temperature_2m_min[i]) })) };
    forecast = { at: Date.now(), value };
    return value;
  } catch (e) { return { ok: false, reason: 'network' }; }
}

export const processes = () => new Promise(res => execFile('ps', ['-eo', 'pcpu=,rss=,comm=', '--sort=-pcpu'], { timeout: 3000 }, (e, out) => {
  if (e) return res({ ok: false });
  const by = new Map();
  for (const line of String(out).split('\n')) {
    const m = /^\s*([\d.]+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (!m || m[3] === 'ps') continue;
    const x = by.get(m[3]) || { name: m[3], cpu: 0, mem: 0 };
    x.cpu += Number(m[1]); x.mem += Number(m[2]) * 1024; by.set(m[3], x);
  }
  res({ ok: true, items: [...by.values()].sort((a, b) => b.cpu - a.cpu || b.mem - a.mem).slice(0, 8) });
}));

// the shortcut page: a fixed list of actions, nothing comes from the device but the name
const ACTIONS = {
  mute: ['wpctl', 'set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle'],
  mic: ['wpctl', 'set-mute', '@DEFAULT_AUDIO_SOURCE@', 'toggle'],
  lock: ['loginctl', 'lock-session'],
  'screen-off': ['busctl', '--user', 'set-property', 'org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', 'PowerSaveMode', 'i', '1'],
};
export const systemAction = id => new Promise(res => {
  if (!Object.hasOwn(ACTIONS, id)) return res({ ok: false, reason: 'unknown' });
  const [cmd, ...args] = ACTIONS[id];
  execFile(cmd, args, { timeout: 3000 }, e => res(e ? { ok: false, reason: 'failed' } : { ok: true }));
});

// GitHub through the gh program the user is already signed in to: ThingPerch never sees the token. Asked only while the page is shown.
const gh = args => new Promise((res, rej) => execFile('gh', ['search', 'prs', ...args, '--state=open', '--limit=10', '--json=title,number,repository,isDraft'], { timeout: 15000 },
  (e, out) => e ? rej(e) : res(JSON.parse(out).map(p => ({ title: p.title, number: p.number, repo: p.repository?.name || '', draft: !!p.isDraft })))));
let ghCache = null;
export async function github() {
  if (ghCache && Date.now() - ghCache.at < 5 * 60_000) return ghCache.value;
  try {
    const [review, mine] = await Promise.all([gh(['--review-requested=@me']), gh(['--author=@me'])]);
    ghCache = { at: Date.now(), value: { ok: true, review, mine } };
    return ghCache.value;
  } catch (e) { return { ok: false, reason: e.code === 'ENOENT' ? 'no-gh' : 'failed' }; }
}
