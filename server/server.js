#!/usr/bin/env node
/* SIGNAL//WALL relay — zero-dependency Node (>=18) server for a DigitalOcean droplet.
   - serves ../wallpaper as static files
   - one-time Spotify login (Authorization Code flow) -> stores the refresh token in ./data/tokens.json
   - GET /api/now-playing  -> normalised JSON of what you're playing (cached ~2.5s, so many viewers = 1 Spotify call)
   - GET /api/art?u=...    -> same-origin proxy for Spotify cover images (lets the canvas read pixels)
   Run behind nginx + Let's Encrypt; Spotify requires an HTTPS redirect URI (loopback IPs excepted). */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------- env ----------
loadDotEnv(path.join(__dirname, '.env'));
const PORT = +(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';                  // nginx proxies to this
const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID || '';
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET || '';
const REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI || '';    // e.g. https://wall.example.com/auth/callback
const ADMIN_KEY = process.env.ADMIN_KEY || '';                  // required to start /auth/login
const VIEW_KEY = process.env.VIEW_KEY || '';                    // optional; if set, /api/* needs ?key=
const STATIC_DIR = path.resolve(process.env.STATIC_DIR || path.join(__dirname, '..', 'wallpaper'));
const DATA_DIR = path.join(__dirname, 'data');
const TOKEN_FILE = path.join(DATA_DIR, 'tokens.json');
const configured = !!(CLIENT_ID && CLIENT_SECRET && REDIRECT_URI);

function loadDotEnv(file) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch (_) { /* no .env is fine */ }
}

// ---------- token store ----------
let tokens = readTokens();          // { refresh_token, access_token, expires_at }
function readTokens() { try { return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8')); } catch (_) { return {}; } }
function saveTokens() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokens, null, 2), { mode: 0o600 });
}

// every outbound call gets a timeout, so a hung connection can't wedge the shared in-flight promise
const fetchT = (url, opts = {}, ms = 8000) => fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });

async function tokenRequest(params) {
  const r = await fetchT('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64'),
    },
    body: new URLSearchParams(params),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`token ${r.status}: ${j.error_description || j.error || 'unknown'}`);
  return j;
}

let refreshing = null;
async function accessToken() {
  if (!tokens.refresh_token) throw Object.assign(new Error('not linked — visit /auth/login?key=ADMIN_KEY'), { code: 'NOAUTH' });
  if (tokens.access_token && Date.now() < tokens.expires_at - 60_000) return tokens.access_token;
  refreshing = refreshing || (async () => {
    const j = await tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token });
    tokens.access_token = j.access_token;
    tokens.expires_at = Date.now() + j.expires_in * 1000;
    if (j.refresh_token) tokens.refresh_token = j.refresh_token; // Spotify may rotate it
    saveTokens();
    return tokens.access_token;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

// ---------- now playing (cached) ----------
let npCache = { at: 0, body: null }, npInflight = null, backoffUntil = 0, lastError = null;
// ageMs tells the client how old the cached progress is, so its progress bar doesn't jump
const withAge = () => ({ ...(npCache.body || { isPlaying: false }), ageMs: npCache.at ? Date.now() - npCache.at : 0 });
async function nowPlaying() {
  if (Date.now() < backoffUntil) {
    if (lastError && !npCache.body) throw lastError;
    return withAge();
  }
  if (Date.now() - npCache.at < 2500) return withAge();
  npInflight = npInflight || (async () => {
    const tok = await accessToken();
    const r = await fetchT('https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode', {
      headers: { Authorization: `Bearer ${tok}` },
    });
    let body;
    if (r.status === 204) body = { isPlaying: false };
    else if (r.status === 429) { backoffUntil = Date.now() + (+(r.headers.get('retry-after') || 5)) * 1000; return withAge(); }
    else if (r.status === 401) { tokens.access_token = ''; throw new Error('spotify 401'); }
    else if (!r.ok) throw new Error('spotify ' + r.status);
    else {
      const j = await r.json();
      const it = j.item;
      if (!it) body = { isPlaying: false };
      else {
        const imgs = (it.album && it.album.images) || it.images || (it.show && it.show.images) || [];
        const art = (imgs.find(i => i.width && i.width <= 320) || imgs[0] || {}).url || '';
        body = {
          isPlaying: !!j.is_playing,
          title: it.name,
          artist: it.artists ? it.artists.map(a => a.name).join(', ') : (it.show ? it.show.name : ''),
          album: it.album ? it.album.name : (it.show ? it.show.publisher : ''),
          art, progressMs: j.progress_ms ?? null, durationMs: it.duration_ms ?? null,
          type: it.type, id: it.id,
        };
      }
    }
    npCache = { at: Date.now(), body };
    lastError = null;
    return withAge();
  })().catch(e => {
    // revoked token, Spotify 5xx, timeout: back off instead of hammering Spotify on every client poll
    lastError = e; backoffUntil = Date.now() + 15000;
    throw e;
  }).finally(() => { npInflight = null; });
  return npInflight;
}

// ---------- art proxy (allow-listed hosts only) ----------
const ART_HOSTS = new Set(['i.scdn.co', 'mosaic.scdn.co', 'image-cdn-ak.spotifycdn.com', 'image-cdn-fa.spotifycdn.com', 'seed-mix-image.spotifycdn.com']);
const artCache = new Map(); // url -> { type, buf }
async function proxyArt(u, res) {
  let url;
  try { url = new URL(u); } catch (_) { return send(res, 400, 'bad url'); }
  if (url.protocol !== 'https:' || !ART_HOSTS.has(url.hostname)) return send(res, 403, 'host not allowed');
  let hit = artCache.get(url.href);
  if (!hit) {
    const r = await fetchT(url.href);
    if (!r.ok) return send(res, 502, 'upstream ' + r.status);
    const type = r.headers.get('content-type') || 'image/jpeg';
    if (!type.startsWith('image/')) return send(res, 502, 'not an image');
    hit = { type, buf: Buffer.from(await r.arrayBuffer()) };
    artCache.set(url.href, hit);
    if (artCache.size > 64) artCache.delete(artCache.keys().next().value);
  }
  res.writeHead(200, { 'Content-Type': hit.type, 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' });
  res.end(hit.buf);
}

// ---------- static ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
function serveStatic(pathname, res, head) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (_) { return send(res, 400, 'bad path'); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(STATIC_DIR, '.' + rel);
  if (!file.startsWith(STATIC_DIR + path.sep) && file !== STATIC_DIR) return send(res, 403, 'forbidden');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': /\.(html|js|css|json)$/.test(file) ? 'no-cache' : 'public, max-age=3600' });
    if (head) return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

// ---------- http ----------
function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object';
  res.writeHead(code, { 'Content-Type': isObj ? 'application/json' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*', ...headers });
  res.end(isObj ? JSON.stringify(body) : String(body));
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const pendingStates = new Map(); // state -> expiry

const server = http.createServer(async (req, res) => {
  try {
    let url;
    try { url = new URL(req.url, 'http://local'); } catch (_) { return send(res, 400, 'bad request'); } // e.g. "GET //["
    const p = url.pathname;
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');

    if (p === '/healthz') return send(res, 200, { ok: true, configured, linked: !!tokens.refresh_token });

    if (p.startsWith('/api/')) {
      // key via ?key= (needed for Plash / Lively URLs) or an X-View-Key header (keeps it out of access logs)
      const given = req.headers['x-view-key'] || url.searchParams.get('key') || '';
      if (VIEW_KEY && !safeEq(given, VIEW_KEY)) return send(res, 401, { error: 'bad key' });
      if (p === '/api/now-playing') {
        if (!configured) return send(res, 503, { error: 'spotify not configured' });
        try { return send(res, 200, await nowPlaying()); }
        catch (e) { return send(res, e.code === 'NOAUTH' ? 503 : 502, { error: e.message }); }
      }
      if (p === '/api/art') return await proxyArt(url.searchParams.get('u') || '', res);
      return send(res, 404, { error: 'not found' });
    }

    if (p === '/auth/login') {
      if (!configured) return send(res, 503, 'Set SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET / SPOTIFY_REDIRECT_URI in server/.env');
      if (!ADMIN_KEY || !safeEq(url.searchParams.get('key') || '', ADMIN_KEY)) return send(res, 401, 'ADMIN_KEY required: /auth/login?key=...');
      const state = crypto.randomBytes(16).toString('hex');
      pendingStates.set(state, Date.now() + 10 * 60_000);
      const q = new URLSearchParams({ response_type: 'code', client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, state,
        scope: 'user-read-currently-playing user-read-playback-state' });
      res.writeHead(302, { Location: 'https://accounts.spotify.com/authorize?' + q });
      return res.end();
    }

    if (p === '/auth/callback') {
      const state = url.searchParams.get('state') || '';
      const exp = pendingStates.get(state); pendingStates.delete(state);
      if (!exp || exp < Date.now()) return send(res, 400, 'invalid or expired state — start again at /auth/login');
      if (url.searchParams.get('error')) return send(res, 400, 'spotify said: ' + url.searchParams.get('error'));
      const j = await tokenRequest({ grant_type: 'authorization_code', code: url.searchParams.get('code') || '', redirect_uri: REDIRECT_URI });
      tokens = { refresh_token: j.refresh_token, access_token: j.access_token, expires_at: Date.now() + j.expires_in * 1000 };
      saveTokens();
      return send(res, 200, 'Linked! Spotify refresh token saved on the server. You can close this tab.');
    }

    return serveStatic(p, res, req.method === 'HEAD');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`SIGNAL//WALL relay on http://${HOST}:${PORT}  static=${STATIC_DIR}`);
  console.log(configured ? (tokens.refresh_token ? 'Spotify: linked' : 'Spotify: configured, not linked — open /auth/login?key=ADMIN_KEY') : 'Spotify: not configured (demo mode only)');
  if (configured && !VIEW_KEY) console.warn('WARNING: VIEW_KEY is empty — anyone who finds this URL can see what you are listening to.');
});
