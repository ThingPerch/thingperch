// What Spotify is playing on the user's other devices (phone, speakers…), through the Web API, and control of it.
// Needs the user to sign in once from the companion app. The refresh token stays in a 0600 file: never sent to the browser or the device, never logged.
import { readFileSync, writeFileSync, chmodSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes } from 'node:crypto';

export const SCOPES = 'user-read-playback-state user-modify-playback-state';
const LOOP = { off: 'None', context: 'Playlist', track: 'Track' }, REPEAT = { None: 'off', Playlist: 'context', Track: 'track' };

export function createRemote({ keys, redirect, file = process.env.SPOTIFY_USER_FILE || join(homedir(), '.config/thingperch/spotify-user.json'), fetch: get = fetch, now = Date.now }) {
  let access = null, state = null, cache = null, pause = 0, art = null;
  const refreshToken = () => { try { return JSON.parse(readFileSync(file, 'utf8')).refresh || null; } catch (e) { return null; } };
  const keep = refresh => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify({ refresh }), { mode: 0o600 }); chmodSync(file, 0o600); };
  const forget = () => { rmSync(file, { force: true }); access = cache = null; };

  async function token(params) {
    const k = keys();
    if (!k) return null;
    const r = await get('https://accounts.spotify.com/api/token', { method: 'POST', signal: AbortSignal.timeout(8000), body: new URLSearchParams(params),
      headers: { authorization: 'Basic ' + Buffer.from(k.id + ':' + k.secret).toString('base64') } });
    if (!r.ok) { if (params.grant_type === 'refresh_token' && r.status === 400) forget(); return null; }   // revoked by the user on spotify.com
    const j = await r.json();
    access = { value: j.access_token, until: now() + (j.expires_in - 60) * 1000 };
    if (j.refresh_token) keep(j.refresh_token);
    return access.value;
  }
  async function api(method, path, body) {
    let t = access && now() < access.until ? access.value : null;
    if (!t) { const refresh = refreshToken(); t = refresh && await token({ grant_type: 'refresh_token', refresh_token: refresh }); }
    if (!t) return null;
    const r = await get('https://api.spotify.com/v1' + path, { method, signal: AbortSignal.timeout(8000), body: body && JSON.stringify(body),
      headers: { authorization: 'Bearer ' + t, ...(body ? { 'content-type': 'application/json' } : {}) } });
    if (r.status === 429) pause = now() + (Number(r.headers.get('retry-after')) || 5) * 1000;
    if (r.status === 401) access = null;
    return r;
  }

  return {
    linked: () => !!refreshToken(),
    forget,
    loginUrl() {
      const k = keys();
      if (!k) return null;
      state = { value: randomBytes(16).toString('hex'), until: now() + 10 * 60_000 };
      return 'https://accounts.spotify.com/authorize?' + new URLSearchParams({ client_id: k.id, response_type: 'code', redirect_uri: redirect, scope: SCOPES, state: state.value });
    },
    async finishLogin(query) {   // the redirect back from Spotify: accepted once, only for a login started here
      const expected = state; state = null;
      if (!expected || query.get('state') !== expected.value || now() > expected.until || !query.get('code')) return false;
      return !!await token({ grant_type: 'authorization_code', code: query.get('code'), redirect_uri: redirect });
    },
    // null = nothing to show. Asked at most every 3 s; the position is carried forward in between.
    async player() {
      if (!refreshToken()) return null;
      if (!cache || (now() - cache.at > 3000 && now() > pause)) {
        let value = null;
        try {
          const r = await api('GET', '/me/player?additional_types=track,episode');
          const j = r && r.status === 200 ? await r.json() : null;
          if (j?.item) {
            const images = j.item.album?.images || j.item.images || [];
            art = images[0]?.url || null;
            value = { ok: true, remote: true, device: String(j.device?.name || 'altro dispositivo').slice(0, 40), status: j.is_playing ? 'Playing' : 'Paused', title: j.item.name,
              artist: (j.item.artists || []).map(a => a.name).join(', ') || j.item.show?.name || '', length: (j.item.duration_ms || 0) * 1000, position: (j.progress_ms || 0) * 1000,
              shuffle: !!j.shuffle_state, loop: LOOP[j.repeat_state] || 'None', canSeek: true, trackId: j.item.uri, art: art ? '/art?r=' + encodeURIComponent(j.item.id || j.item.uri) : null };
          }
        } catch (e) {}
        cache = { at: now(), value };
      }
      const v = cache.value;
      return v && { ...v, position: Math.min(v.length, v.position + (v.status === 'Playing' ? (now() - cache.at) * 1000 : 0)) };
    },
    artUrl: () => art,
    async command(cmd, q) {
      const flag = q.get('on') === 'true', paths = {
        next: ['POST', '/me/player/next'], prev: ['POST', '/me/player/previous'], shuffle: ['PUT', '/me/player/shuffle?state=' + flag],
        repeat: REPEAT[q.get('mode')] && ['PUT', '/me/player/repeat?state=' + REPEAT[q.get('mode')]],
        seek: Number.isFinite(Number(q.get('pos'))) && ['PUT', '/me/player/seek?position_ms=' + Math.max(0, Math.round(Number(q.get('pos')) * 1000))],
        'play-pause': ['PUT', '/me/player/' + (cache?.value?.status === 'Playing' ? 'pause' : 'play')],
        open: /^spotify:track:[0-9A-Za-z]{22}$/.test(q.get('uri') || '') && ['PUT', '/me/player/play', { uris: [q.get('uri')] }],
      };
      const p = Object.hasOwn(paths, cmd) && paths[cmd];
      if (!p) return { ok: false, reason: 'unknown' };
      try {
        const r = await api(...p);
        cache = null;
        return r && r.ok ? { ok: true } : { ok: false, reason: r?.status === 403 ? 'not-allowed' : 'error' };
      } catch (e) { return { ok: false, reason: 'network' }; }
    },
  };
}
