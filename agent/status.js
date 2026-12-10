'use strict';
// Estado de servicios (Discord, Steam, LoL/TFT, Spotify…).
// Downdetector no tiene API gratuita (solo para empresas), así que:
//  - se leen las páginas de estado oficiales cuando existen (Statuspage, Riot), que dicen si hay incidencias;
//  - si no hay página oficial, se comprueba desde este PC si el servicio responde;
//  - cada servicio enlaza a su página de Downdetector para ver los reportes de la gente.
const https = require('https');
const { EventEmitter } = require('events');

const st = new EventEmitter();
const DD = slug => `https://downdetector.es/problemas/${slug}/`;
const CAT = {
  discord:    { name: 'Discord',         icon: '💬', sp: 'https://discordstatus.com', ping: 'https://discord.com/', dd: 'discord' },
  riot:       { name: 'League / TFT',    icon: '♟️', riot: true, ping: 'https://www.leagueoflegends.com/', dd: 'league-of-legends' },
  steam:      { name: 'Steam',           icon: '🎮', ping: 'https://store.steampowered.com/', dd: 'steam' },
  epic:       { name: 'Epic Games',      icon: '🎮', sp: 'https://status.epicgames.com', ping: 'https://store.epicgames.com/', dd: 'epic-games-store' },
  psn:        { name: 'PlayStation',     icon: '🎮', ping: 'https://www.playstation.com/', dd: 'playstation-network' },
  xbox:       { name: 'Xbox',            icon: '🎮', ping: 'https://www.xbox.com/', dd: 'xbox-live' },
  twitch:     { name: 'Twitch',          icon: '📺', sp: 'https://status.twitch.com', ping: 'https://www.twitch.tv/', dd: 'twitch' },
  youtube:    { name: 'YouTube',         icon: '▶️', ping: 'https://www.youtube.com/', dd: 'youtube' },
  spotify:    { name: 'Spotify',         icon: '🎵', ping: 'https://open.spotify.com/', dd: 'spotify' },
  netflix:    { name: 'Netflix',         icon: '🎬', ping: 'https://www.netflix.com/', dd: 'netflix' },
  whatsapp:   { name: 'WhatsApp',        icon: '💬', ping: 'https://web.whatsapp.com/', dd: 'whatsapp' },
  instagram:  { name: 'Instagram',       icon: '📷', ping: 'https://www.instagram.com/', dd: 'instagram' },
  x:          { name: 'X (Twitter)',     icon: '𝕏', ping: 'https://x.com/', dd: 'twitter' },
  reddit:     { name: 'Reddit',          icon: '👽', sp: 'https://www.redditstatus.com', ping: 'https://www.reddit.com/', dd: 'reddit' },
  gmail:      { name: 'Gmail',           icon: '✉️', ping: 'https://mail.google.com/', dd: 'gmail' },
  outlook:    { name: 'Outlook',         icon: '✉️', ping: 'https://outlook.live.com/', dd: 'outlook' },
  claude:     { name: 'Claude',          icon: '✳️', sp: 'https://status.claude.com', ping: 'https://claude.ai/', dd: 'claude-ai' },
  chatgpt:    { name: 'ChatGPT',         icon: '🤖', sp: 'https://status.openai.com', ping: 'https://chatgpt.com/', dd: 'openai' },
  github:     { name: 'GitHub',          icon: '🐙', sp: 'https://www.githubstatus.com', ping: 'https://github.com/', dd: 'github' },
  cloudflare: { name: 'Cloudflare',      icon: '☁️', sp: 'https://www.cloudflarestatus.com', ping: 'https://www.cloudflare.com/', dd: 'cloudflare' },
};
st.catalog = Object.fromEntries(Object.entries(CAT).map(([k, v]) => [k, { name: v.name, icon: v.icon, dd: DD(v.dd) }]));
st.DEFAULT = ['discord', 'riot', 'steam', 'spotify', 'youtube', 'whatsapp'];

function get(url, { json = true, timeout = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout, headers: { 'User-Agent': 'Mozilla/5.0 OffDeck', Accept: json ? 'application/json' : '*/*' } }, res => {
      if (!json) { res.resume(); return resolve({ status: res.statusCode }); }
      let b = ''; res.setEncoding('utf8');
      res.on('data', c => { b += c; if (b.length > 2e6) req.destroy(); });
      res.on('end', () => { if (res.statusCode >= 400) return reject(new Error('HTTP ' + res.statusCode)); try { resolve(JSON.parse(b)); } catch { reject(new Error('Respuesta no válida')); } });
    });
    req.on('timeout', () => req.destroy(new Error('Tiempo agotado')));
    req.on('error', reject);
  });
}

// level: ok | minor | major | maint | down | unknown
async function statuspage(base) {
  const d = await get(base.replace(/\/$/, '') + '/api/v2/summary.json');
  const ind = d.status && d.status.indicator;
  const live = (d.incidents || []).filter(i => i.status !== 'resolved' && i.status !== 'postmortem');
  const maint = (d.scheduled_maintenances || []).filter(m => m.status === 'in_progress');
  const level = ind === 'critical' || ind === 'major' ? 'major' : ind === 'minor' ? 'minor' : maint.length || ind === 'maintenance' ? 'maint' : live.length ? 'minor' : 'ok';
  const text = live[0] ? live[0].name : maint[0] ? 'Mantenimiento: ' + maint[0].name : (d.status && d.status.description) || '';
  return { level, text: level === 'ok' ? 'Todo funciona' : text, src: 'oficial' };
}
async function riotStatus(platform) {
  const d = await get(`https://lol.secure.dyn.riotcdn.net/channels/public/x/status/${platform}.json`);
  const t = x => { const ts = (x && x.titles) || []; const f = ts.find(y => /^es/.test(y.locale)) || ts.find(y => /^en/.test(y.locale)) || ts[0]; return f ? f.content : ''; };
  const inc = (d.incidents || []).filter(i => !i.archive_at || new Date(i.archive_at) > new Date());
  const mnt = (d.maintenances || []).filter(m => m.maintenance_status === 'in_progress');
  if (mnt.length) return { level: 'maint', text: 'Mantenimiento: ' + t(mnt[0]), src: 'oficial' };
  if (inc.length) return { level: inc.some(i => i.incident_severity === 'critical') ? 'major' : 'minor', text: t(inc[0]) || 'Hay incidencias', src: 'oficial' };
  return { level: 'ok', text: 'Todo funciona · ' + platform.toUpperCase(), src: 'oficial' };
}
async function ping(url) {
  const t0 = Date.now();
  try { const r = await get(url, { json: false }); return { level: r.status >= 500 ? 'minor' : 'ok', text: r.status >= 500 ? `Responde con error (${r.status})` : `Responde (${Date.now() - t0} ms)`, src: 'ping' }; }
  catch (e) { return { level: 'down', text: 'No responde desde tu PC', src: 'ping' }; }
}

const cache = new Map();     // id → { ...resultado, at }
const wanted = new Map();    // id → { def, until }
let platform = () => 'euw1';
st.setPlatform = fn => { platform = fn; };

function defOf(id, custom) {
  if (CAT[id]) return CAT[id];
  if (custom && custom.url && /^https:\/\//i.test(custom.url)) return { name: custom.name || custom.url, icon: '🌐', custom: true, sp: custom.url, ping: custom.url, dd: null };
  return null;
}
async function check(id, def) {
  let r = null;
  try {
    if (def.riot) r = await riotStatus(platform() || 'euw1');
    else if (def.sp) r = await statuspage(def.sp);
  } catch { r = null; }
  if (!r && def.ping) r = await ping(def.ping);
  if (!r) r = { level: 'unknown', text: 'Sin datos', src: '' };
  const out = { id, name: def.name, icon: def.icon, dd: def.dd ? (def.custom ? null : DD(def.dd)) : null, ...r, at: Date.now() };
  cache.set(id, out);
  return out;
}

async function refresh(ids, force) {
  const jobs = [];
  for (const id of ids) {
    const w = wanted.get(id); if (!w) continue;
    const c = cache.get(id);
    if (!force && c && Date.now() - c.at < 150000) continue;
    jobs.push(check(id, w.def));
  }
  if (!jobs.length) return;
  await Promise.all(jobs);
  // si no responde nada de lo que se comprueba "a mano", el problema es la conexión de este PC
  const pings = ids.map(i => cache.get(i)).filter(x => x && x.src === 'ping');
  const offline = pings.length >= 3 && pings.every(x => x.level === 'down');
  st.state = { items: [...cache.values()].filter(x => wanted.has(x.id)), offline, at: Date.now() };
  st.emit('change', st.state);
}
st.state = { items: [], offline: false, at: 0 };

// Lo que pide un widget o una automatización: se vigila durante 15 min desde la última petición
st.want = async (list, force) => {
  const ids = [];
  for (const x of list || []) {
    const id = typeof x === 'string' ? x : x && x.id; if (!id) continue;
    const def = defOf(id, typeof x === 'object' ? x : null); if (!def) continue;
    wanted.set(id, { def, until: Date.now() + 15 * 60000 }); ids.push(id);
  }
  await refresh(ids, force);
  return { items: ids.map(i => cache.get(i)).filter(Boolean), offline: st.state.offline, at: Date.now() };
};
st.start = getRuleIds => {
  setInterval(() => {
    const now = Date.now();
    for (const id of getRuleIds()) if (CAT[id]) wanted.set(id, { def: CAT[id], until: now + 15 * 60000 });
    for (const [id, w] of wanted) if (w.until < now) wanted.delete(id);
    refresh([...wanted.keys()], true).catch(() => {});
  }, 180000).unref();
};
module.exports = st;
