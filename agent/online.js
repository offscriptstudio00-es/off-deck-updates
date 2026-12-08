// Off Deck — cosas de internet: tiempo, estado de la conexión y test de velocidad
'use strict';
const net = require('net');
const { EventEmitter } = require('events');

const online = new EventEmitter();

// ---------- estado de internet ----------
// Mide cuánto tarda en abrirse una conexión con servidores DNS públicos (no necesita permisos de administrador).
const TARGETS = [['1.1.1.1', 443], ['8.8.8.8', 443]];
const history = [];
online.state = { online: null, latency: null, history, speed: null, testing: false };

function tcpPing(host, port, timeout = 3000) {
  return new Promise(resolve => {
    const start = process.hrtime.bigint();
    const s = net.connect({ host, port });
    const done = ok => { s.destroy(); resolve(ok ? Number(process.hrtime.bigint() - start) / 1e6 : null); };
    s.setTimeout(timeout, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
async function checkInternet() {
  let best = null;
  for (const [h, p] of TARGETS) {
    const ms = await tcpPing(h, p);
    if (ms != null && (best == null || ms < best)) best = ms;
  }
  online.state.online = best != null;
  online.state.latency = best != null ? Math.round(best) : null;
  history.push(online.state.latency); if (history.length > 36) history.shift();
  online.emit('net', online.state);
}
checkInternet();
setInterval(checkInternet, 10000);

// ---------- test de velocidad (servidores de Cloudflare) ----------
online.speedTest = async function () {
  if (online.state.testing) throw new Error('Ya hay un test en marcha');
  online.state.testing = true; online.emit('net', online.state);
  try {
    const DOWN = 20e6, UP = 5e6;
    let t = performance.now();
    const r = await fetch(`https://speed.cloudflare.com/__down?bytes=${DOWN}`, { signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error('El servidor de pruebas no responde');
    let got = 0;
    for await (const chunk of r.body) got += chunk.length;
    const down = (got * 8) / ((performance.now() - t) / 1000) / 1e6;

    t = performance.now();
    const u = await fetch('https://speed.cloudflare.com/__up', {
      method: 'POST', body: new Uint8Array(UP), signal: AbortSignal.timeout(60000),
    });
    await u.arrayBuffer();
    const up = (UP * 8) / ((performance.now() - t) / 1000) / 1e6;

    online.state.speed = { down: +down.toFixed(1), up: +up.toFixed(1), at: Date.now() };
    return online.state.speed;
  } finally {
    online.state.testing = false; online.emit('net', online.state);
  }
};

// ---------- tiempo (Open-Meteo, gratis y sin clave) ----------
async function geocode(city) {
  // Prueba "Ceuta", y si escribes "Ceuta, España" también busca solo "Ceuta"
  const tries = [city, city.split(',')[0].trim()].filter((v, i, a) => v && a.indexOf(v) === i);
  for (const name of tries) {
    for (const lang of ['es', 'en']) {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=${lang}&name=${encodeURIComponent(name)}`,
        { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('El servicio del tiempo no responde (' + r.status + ')');
      const g = await r.json();
      if (g.results && g.results[0]) return g.results[0];
    }
  }
  throw new Error(`No encuentro "${city}". Prueba solo con el nombre de la ciudad.`);
}
const weatherCache = new Map();
online.weather = async function (city) {
  city = String(city || '').trim();
  if (!city) throw new Error('Elige una ciudad en los ajustes del widget');
  const key = city.toLowerCase();
  const hit = weatherCache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60000) return hit.data;

  const place = await geocode(city);
  const q = new URLSearchParams({
    latitude: place.latitude, longitude: place.longitude, timezone: 'auto', forecast_days: '6',
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  const f = await (await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(10000) })).json();
  if (!f.current) throw new Error('No hay datos del tiempo ahora mismo');
  const data = {
    place: place.name, country: place.country,
    now: {
      temp: f.current.temperature_2m, feels: f.current.apparent_temperature, humidity: f.current.relative_humidity_2m,
      code: f.current.weather_code, wind: f.current.wind_speed_10m, day: !!f.current.is_day,
    },
    days: f.daily.time.map((d, i) => ({
      date: d, code: f.daily.weather_code[i], max: f.daily.temperature_2m_max[i], min: f.daily.temperature_2m_min[i],
      rain: f.daily.precipitation_probability_max ? f.daily.precipitation_probability_max[i] : null,
    })),
  };
  weatherCache.set(key, { at: Date.now(), data });
  return data;
};

// ---------- Claude: estado del servicio + uso de Claude Code en este PC ----------
const fs = require('fs');
const path = require('path');
const os = require('os');
let claudeStatus = null, claudeStatusAt = 0;
online.claudeStatus = async function () {
  if (claudeStatus && Date.now() - claudeStatusAt < 5 * 60000) return claudeStatus;
  const r = await fetch('https://status.claude.com/api/v2/summary.json', { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('No pude leer el estado de Claude');
  const d = await r.json();
  claudeStatus = {
    indicator: d.status && d.status.indicator, description: d.status && d.status.description,
    components: (d.components || []).filter(c => !c.group).map(c => ({ name: c.name, status: c.status })),
    incidents: (d.incidents || []).slice(0, 2).map(i => ({ name: i.name, status: i.status })),
  };
  claudeStatusAt = Date.now();
  return claudeStatus;
};

let ccCache = null, ccAt = 0;
online.claudeCode = function () {
  if (ccCache && Date.now() - ccAt < 60000) return ccCache;
  const roots = [process.env.CLAUDE_CONFIG_DIR, path.join(os.homedir(), '.claude'), path.join(os.homedir(), '.config', 'claude')]
    .filter(Boolean).map(r => path.join(r, 'projects')).filter(r => fs.existsSync(r));
  if (!roots.length) return (ccCache = { found: false });
  const now = Date.now(), dayStart = new Date().setHours(0, 0, 0, 0), win = now - 5 * 3600e3, week = now - 7 * 86400e3;
  const res = { found: true, today: { input: 0, output: 0, cache: 0, messages: 0 }, window5h: { tokens: 0, messages: 0, since: null }, week: { tokens: 0 }, last: null };
  const seen = new Set();
  const files = [];
  for (const root of roots) {
    (function walk(dir, depth) {
      if (depth > 3) return;
      let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full, depth + 1);
        else if (e.name.endsWith('.jsonl')) { try { if (fs.statSync(full).mtimeMs > week) files.push(full); } catch {} }
      }
    })(root, 0);
  }
  for (const f of files) {
    let text; try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      if (!line.includes('"usage"')) continue;
      let j; try { j = JSON.parse(line); } catch { continue; }
      const u = j.message && j.message.usage; if (!u) continue;
      const key = (j.message.id || '') + ':' + (j.requestId || j.uuid || '');
      if (seen.has(key)) continue; seen.add(key);
      const t = Date.parse(j.timestamp); if (!t) continue;
      const inp = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0), out = u.output_tokens || 0, cache = u.cache_read_input_tokens || 0;
      if (t > week) res.week.tokens += inp + out;
      if (t >= dayStart) { res.today.input += inp; res.today.output += out; res.today.cache += cache; res.today.messages++; }
      if (t >= win) { res.window5h.tokens += inp + out; res.window5h.messages++; if (!res.window5h.since || t < res.window5h.since) res.window5h.since = t; }
      if (!res.last || t > res.last) res.last = t;
    }
  }
  ccCache = res; ccAt = Date.now();
  return res;
};

// ---------- YouTube (API de datos v3; necesita una clave gratuita de Google) ----------
let ytCache = null, ytAt = 0, ytKey = '';
online.youtube = async function (cfg, historyFile) {
  if (!cfg || !cfg.apiKey || !cfg.channel) throw new Error('Configura tu canal en los ajustes del widget');
  const key = cfg.apiKey + '|' + cfg.channel;
  if (ytCache && ytKey === key && Date.now() - ytAt < 10 * 60000) return ytCache;
  const api = async (path, q) => {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...q, key: cfg.apiKey })}`, { signal: AbortSignal.timeout(10000) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error && d.error.message ? 'YouTube: ' + d.error.message.replace(/<[^>]+>/g, '') : 'YouTube no responde');
    return d;
  };
  const ch = String(cfg.channel).trim();
  const q = { part: 'snippet,statistics,contentDetails' };
  if (/^UC[\w-]{22}$/.test(ch)) q.id = ch; else q.forHandle = ch.replace(/^https?:\/\/(www\.)?youtube\.com\//, '').replace(/^@?/, '@');
  const c = (await api('channels', q)).items;
  if (!c || !c[0]) throw new Error(`No encuentro el canal "${ch}"`);
  const it = c[0];
  const out = {
    title: it.snippet.title, thumb: it.snippet.thumbnails && (it.snippet.thumbnails.medium || it.snippet.thumbnails.default).url,
    subs: it.statistics.hiddenSubscriberCount ? null : +it.statistics.subscriberCount,
    views: +it.statistics.viewCount, videos: +it.statistics.videoCount, latest: null, subsToday: null,
  };
  try {
    const up = it.contentDetails.relatedPlaylists.uploads;
    const pl = (await api('playlistItems', { part: 'snippet', maxResults: 1, playlistId: up })).items;
    if (pl && pl[0]) {
      const vid = pl[0].snippet.resourceId.videoId;
      const v = (await api('videos', { part: 'statistics', id: vid })).items[0];
      out.latest = { title: pl[0].snippet.title, views: v ? +v.statistics.viewCount : null, likes: v ? +v.statistics.likeCount : null,
        published: pl[0].snippet.publishedAt, thumb: (pl[0].snippet.thumbnails.medium || pl[0].snippet.thumbnails.default || {}).url };
    }
  } catch {}
  // Guarda el primer dato de cada día para enseñar cuánto has crecido hoy
  if (historyFile && out.subs != null) {
    let h = {}; try { h = JSON.parse(fs.readFileSync(historyFile, 'utf8')); } catch {}
    const today = new Date().toISOString().slice(0, 10);
    if (h.channel !== ch) h = { channel: ch, days: {} };
    if (h.days[today] == null) { h.days[today] = out.subs; fs.writeFileSync(historyFile, JSON.stringify(h)); }
    out.subsToday = out.subs - h.days[today];
  }
  ytCache = out; ytAt = Date.now(); ytKey = key;
  return out;
};

module.exports = online;
