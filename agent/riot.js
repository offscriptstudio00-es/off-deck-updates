// Off Deck — rango y partidas de TFT leyendo el cliente de Riot que está abierto en este PC (API local del cliente).
// No necesita clave de Riot ni cuenta: solo que el cliente de League/TFT esté abierto.
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFile } = require('child_process');
const { EventEmitter } = require('events');

const riot = new EventEmitter();
const IS_WIN = process.platform === 'win32';
const insecure = new https.Agent({ rejectUnauthorized: false });   // el cliente usa un certificado propio, solo en 127.0.0.1
let file = null, store = { history: [], lastRank: {} };
let creds = null, phase = '', lastPhase = '', liveTimer = null, riotClient = null, tftRunning = false;
riot.state = { connected: false, phase: '', inGame: false, queues: {}, history: [], live: null, error: '' };

function save() { try { fs.writeFileSync(file, JSON.stringify(store, null, 2)); } catch {} }
function emit() { riot.state.history = store.history.slice(0, 20); riot.emit('state', riot.state); }

function get(port, p, auth) {
  return new Promise((resolve, reject) => {
    const req = https.request({ host: '127.0.0.1', port, path: p, method: 'GET', agent: insecure, timeout: 4000,
      headers: auth ? { Authorization: 'Basic ' + Buffer.from('riot:' + auth).toString('base64'), Accept: 'application/json' } : { Accept: 'application/json' } }, res => {
      let d = ''; res.setEncoding('utf8'); res.on('data', c => d += c);
      res.on('end', () => { if (res.statusCode >= 400) return reject(new Error('HTTP ' + res.statusCode)); try { resolve(JSON.parse(d)); } catch { resolve(d); } });
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject); req.end();
  });
}
const lcu = p => get(creds.port, p, creds.password);

// Busca el cliente de League o el cliente nuevo de TFT (TFTClient, desde el parche 18.6):
// 1) línea de comandos con --app-port y --remoting-auth-token; 2) archivo "lockfile" junto al ejecutable
// o en las carpetas de Riot Games. Se prueban todos los candidatos hasta que uno responda.
riot.debug = { processes: [], lockfiles: [], tried: [], at: 0 };
function findCandidates() {
  return new Promise(resolve => {
    if (!IS_WIN) return resolve([]);
    const ps = "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(LeagueClient|TFT|Teamfight)' -or $_.CommandLine -match '--remoting-auth-token' } | ForEach-Object { [pscustomobject]@{ n=$_.Name; p=$_.ExecutablePath; c=$_.CommandLine } } | ConvertTo-Json -Compress";
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
      let procs = []; try { procs = JSON.parse(String(out || '').trim() || '[]'); if (!Array.isArray(procs)) procs = [procs]; } catch {}
      const cands = [], dirs = new Set();
      riot.debug.processes = procs.map(p => p.n).filter(n => !/^powershell/i.test(n));
      riotClient = null; tftRunning = false;
      for (const p of procs) {
        if (/^powershell/i.test(p.n)) continue;
        if (/^TFT/i.test(p.n)) tftRunning = true;
        const line = String(p.c || '');
        const port = +(line.match(/--app-port=(\d+)/) || [])[1], password = (line.match(/--remoting-auth-token=([\w-]+)/) || [])[1];
        // El lanzador de Riot no tiene rangos, pero sabe tu Riot ID y tu región
        if (/^Riot ?Client/i.test(p.n)) { if (port && password) riotClient = { port, password }; continue; }
        if (port && password) cands.push({ port, password, from: p.n });
        if (p.p) { let d = path.dirname(p.p); for (let i = 0; i < 4; i++) { dirs.add(d); d = path.dirname(d); } }
      }
      for (const drive of ['C:', 'D:', 'E:', 'F:']) {
        const root = drive + '\\Riot Games';
        try { for (const sub of fs.readdirSync(root)) { dirs.add(path.join(root, sub)); try { for (const sub2 of fs.readdirSync(path.join(root, sub))) dirs.add(path.join(root, sub, sub2)); } catch {} } } catch {}
      }
      riot.debug.lockfiles = [];
      for (const d of dirs) {
        const f = path.join(d, 'lockfile');
        try {
          const parts = fs.readFileSync(f, 'utf8').trim().split(':');
          riot.debug.lockfiles.push(f);
          if (/^RiotClient|^Riot Client/i.test(parts[0])) continue;
          if (+parts[2] && parts[3]) cands.push({ port: +parts[2], password: parts[3], from: f });
        } catch {}
      }
      resolve(cands);
    });
  });
}
async function findCreds() {
  riot.debug.tried = []; riot.debug.at = Date.now();
  for (const c of await findCandidates()) {
    try { await get(c.port, '/lol-gameflow/v1/gameflow-phase', c.password); riot.debug.tried.push(c.from + ': ok'); return c; }
    catch (e) { riot.debug.tried.push(c.from + ': ' + e.message); }
  }
  return null;
}

const TIER_ES = { IRON: 'Hierro', BRONZE: 'Bronce', SILVER: 'Plata', GOLD: 'Oro', PLATINUM: 'Platino', EMERALD: 'Esmeralda', DIAMOND: 'Diamante', MASTER: 'Maestro', GRANDMASTER: 'Gran Maestro', CHALLENGER: 'Aspirante',
  GRAY: 'Gris', GREEN: 'Verde', BLUE: 'Azul', PURPLE: 'Morado', ORANGE: 'Naranja' };
async function readRanked() {
  const r = await lcu('/lol-ranked/v1/current-ranked-stats');
  const map = r && (r.queueMap || {});
  const out = {};
  for (const q of ['RANKED_TFT', 'RANKED_TFT_DOUBLE_UP', 'RANKED_TFT_TURBO']) {
    const e = map[q]; if (!e) continue;
    const tier = String(e.tier || e.ratedTier || '').toUpperCase();
    out[q] = { tier: tier && tier !== 'NONE' ? tier : '', tierEs: TIER_ES[tier] || '', division: e.division && e.division !== 'NA' ? e.division : '',
      lp: e.leaguePoints != null ? e.leaguePoints : (e.ratedRating != null ? e.ratedRating : null), wins: e.wins || 0, losses: e.losses || 0,
      rated: q === 'RANKED_TFT_TURBO' };
  }
  return out;
}
// Puntos totales para comparar antes/después (cada división son 100 LP)
const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
const DIV = { IV: 0, III: 1, II: 2, I: 3 };
const score = e => e && e.tier ? (Math.max(0, TIERS.indexOf(e.tier)) * 400 + (DIV[e.division] || 0) * 100 + (e.lp || 0)) : null;

function findPlacement(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 5) return null;
  if (o.localPlayer && typeof o.localPlayer === 'object') { for (const k of ['rank', 'placement', 'standing', 'ffaStanding']) if (+o.localPlayer[k] >= 1 && +o.localPlayer[k] <= 8) return +o.localPlayer[k]; }
  for (const v of Object.values(o)) { const p = findPlacement(v, depth + 1); if (p) return p; }
  return null;
}

async function onGameEnd() {
  let placement = null, queue = '';
  try { const eog = await lcu('/lol-end-of-game/v1/tft-eog-stats'); placement = findPlacement(eog); queue = (eog && (eog.queueType || eog.queueId)) || ''; } catch {}
  // Los LP tardan unos segundos en actualizarse
  const before = JSON.parse(JSON.stringify(store.lastRank || {}));
  await new Promise(r => setTimeout(r, 12000));
  let after = {}; try { after = await readRanked(); } catch {}
  let lpDelta = null, q = 'RANKED_TFT';
  for (const k of Object.keys(after)) {
    const a = score(after[k]), b = score(before[k]);
    if (a != null && b != null && a !== b) { lpDelta = a - b; q = k; break; }
  }
  const game = { at: Date.now(), placement, lpDelta, queue: lpDelta != null ? q : String(queue || '') };
  store.history.unshift(game); store.history = store.history.slice(0, 30);
  store.lastRank = after; riot.state.queues = after;
  save(); emit();
  riot.emit('game', game);
}

async function pollLive() {
  try {
    const d = await get(2999, '/liveclientdata/allgamedata');
    const ap = d && d.activePlayer, gd = d && d.gameData;
    riot.state.live = { level: ap && ap.level != null ? ap.level : null, gold: ap && ap.currentGold != null ? Math.floor(ap.currentGold) : null, time: gd ? Math.round(gd.gameTime || 0) : null, mode: gd && gd.gameMode };
  } catch { riot.state.live = null; }
  emit();
}

async function tick() {
  if (!creds) {
    creds = await findCreds();
    if (!creds) { await metatftTick(); return; }
  }
  try {
    phase = String(await lcu('/lol-gameflow/v1/gameflow-phase') || '');
    riot.state.connected = true; riot.state.error = '';
    riot.state.phase = phase; riot.state.inGame = phase === 'InProgress';
    if (!riot.state.inGame || !Object.keys(riot.state.queues).length) {
      const q = await readRanked().catch(() => null);
      if (q) { riot.state.queues = q; if (!riot.state.inGame) store.lastRank = q; }
    }
    if (lastPhase === 'InProgress' && phase !== 'InProgress' && phase) onGameEnd().catch(() => {});
    if (phase === 'InProgress' && !liveTimer) liveTimer = setInterval(pollLive, 5000);
    if (phase !== 'InProgress' && liveTimer) { clearInterval(liveTimer); liveTimer = null; riot.state.live = null; }
    lastPhase = phase;
  } catch {
    creds = null; riot.state.connected = false; riot.state.inGame = false; riot.state.phase = '';
    if (liveTimer) { clearInterval(liveTimer); liveTimer = null; riot.state.live = null; }
  }
  emit();
}

// ---------- Cliente nuevo de TFT: no tiene API local, así que el rango se lee de MetaTFT con tu Riot ID ----------
const PLATFORM = { EUW: 'euw1', EUNE: 'eun1', NA: 'na1', LAN: 'la1', LAS: 'la2', BR: 'br1', OCE: 'oc1', TR: 'tr1', RU: 'ru', JP: 'jp1', KR: 'kr', PH: 'ph2', SG: 'sg2', TH: 'th2', TW: 'tw2', VN: 'vn2', ME: 'me1' };
let lastMeta = 0, metaBusy = false;
async function accountFromClient() {
  if (!riotClient) return null;
  const rc = p => get(riotClient.port, p, riotClient.password);
  let name = '', tag = '', platform = '';
  for (const p of ['/player-account/aliases/v1/active', '/riot-client-auth/v1/userinfo']) {
    try { const d = await rc(p); const a = (d && (d.acct || d)) || {}; name = a.game_name || a.gameName || name; tag = a.tag_line || a.tagLine || tag; if (d && d.lol && d.lol.cpid) platform = String(d.lol.cpid).toLowerCase(); if (name && tag) break; } catch {}
  }
  if (!platform) { try { const r = await rc('/riotclient/region-locale'); platform = PLATFORM[String(r.region || r.webRegion || '').toUpperCase()] || ''; } catch {} }
  return name && tag ? { name, tag, platform } : null;
}
// Busca en la respuesta de MetaTFT, sin depender de su formato exacto
function deepFind(o, test, out = [], depth = 0) {
  if (!o || typeof o !== 'object' || depth > 7) return out;
  if (!Array.isArray(o) && test(o)) out.push(o);
  for (const v of Object.values(o)) deepFind(v, test, out, depth + 1);
  return out;
}
function parseMeta(d) {
  const ranks = deepFind(d, x => typeof x.tier === 'string' && ('rank' in x || 'division' in x || 'lp' in x || 'leaguePoints' in x || 'league_points' in x));
  const queues = {};
  // MetaTFT también da el rango como texto: "GOLD II 45 LP" (rating_text) en ranked / ranked_doubleup
  const TXT = /(IRON|BRONZE|SILVER|GOLD|PLATINUM|EMERALD|DIAMOND|MASTER|GRANDMASTER|CHALLENGER)\s*(IV|III|II|I)?\s*(\d+)?\s*LP?/i;
  for (const [key, src] of [['RANKED_TFT', d && d.ranked], ['RANKED_TFT_DOUBLE_UP', d && d.ranked_doubleup]]) {
    if (!src || typeof src !== 'object') continue;
    const strs = [];
    (function walk(o, depth) { if (!o || depth > 4) return; if (typeof o === 'string') strs.push(o); else if (typeof o === 'object') for (const v of Object.values(o)) walk(v, depth + 1); })(src, 0);
    const hit = strs.map(x => x.match(TXT)).find(Boolean);
    if (hit) {
      const tier = hit[1].toUpperCase();
      const n = v => (typeof v === 'number' ? v : null);
      queues[key] = { tier, tierEs: TIER_ES[tier] || tier, division: (hit[2] || '').toUpperCase(), lp: hit[3] != null ? +hit[3] : null,
        wins: n(src.num_wins) || n(src.wins) || 0, losses: n(src.num_losses) || n(src.losses) || 0, games: n(src.num_games) || n(src.games) || null, rated: false };
    }
  }
  for (const r of ranks) {
    const qt = String(r.queue || r.queueType || r.queue_type || r.queue_id || 'RANKED_TFT');
    const key = /double/i.test(qt) || qt === '1160' ? 'RANKED_TFT_DOUBLE_UP' : /turbo|hyper/i.test(qt) ? 'RANKED_TFT_TURBO' : 'RANKED_TFT';
    if (queues[key]) continue;
    const tier = String(r.tier).toUpperCase();
    queues[key] = { tier, tierEs: TIER_ES[tier] || tier, division: String(r.rank || r.division || '').replace(/^NA$/, ''), lp: r.lp != null ? +r.lp : r.leaguePoints != null ? +r.leaguePoints : r.league_points != null ? +r.league_points : null,
      wins: +(r.wins || 0), losses: +(r.losses || 0), rated: key === 'RANKED_TFT_TURBO' };
  }
  const matches = deepFind(d, x => Number.isInteger(+x.placement) && +x.placement >= 1 && +x.placement <= 8)
    .map(m => ({ id: String(m.match_id || m.matchId || m.riot_match_id || m.match_id_ext || m.id || ''), at: (typeof m.match_timestamp === 'number' ? m.match_timestamp : Date.parse(m.match_timestamp || m.timestamp || m.game_datetime || m.created_at || '')) || +m.game_datetime || 0,
      placement: +m.placement, lpDelta: m.lp_diff != null ? +m.lp_diff : m.lp_change != null ? +m.lp_change : m.lpChange != null ? +m.lpChange : null, queue: String(m.queue_id || m.queueId || '') }))
    .filter((m, i, arr) => !m.id || arr.findIndex(x => x.id === m.id) === i)      // una vez por partida (no las de los rivales)
    .sort((a, b) => b.at - a.at);
  return { queues, matches };
}
async function metatftTick() {
  riot.state.connected = false; riot.state.phase = '';
  const every = tftRunning ? 3 * 60000 : 15 * 60000;
  if (metaBusy || Date.now() - lastMeta < every) { emit(); return; }
  metaBusy = true; lastMeta = Date.now();
  try {
    let acc = store.account && store.account.manual ? store.account : (await accountFromClient()) || store.account;
    if (!acc || !acc.name || !acc.tag || !acc.platform) { riot.state.source = ''; riot.state.needAccount = true; riot.debug.meta = 'Falta tu Riot ID o la región'; return; }
    if (!store.account || !store.account.manual) store.account = { ...acc, manual: false };
    riot.state.needAccount = false; riot.state.account = `${acc.name}#${acc.tag}`;
    const url = `https://api.metatft.com/public/profile/lookup_by_riotid/${encodeURIComponent(acc.platform)}/${encodeURIComponent(acc.name)}/${encodeURIComponent(acc.tag)}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'OffDeck (panel personal)' }, signal: AbortSignal.timeout(20000) });
    riot.debug.meta = `MetaTFT ${r.status} (${acc.platform})`;
    if (!r.ok) throw new Error(r.status === 404 ? 'MetaTFT no encuentra tu perfil (revisa el Riot ID y la región)' : 'MetaTFT respondió ' + r.status);
    const d = await r.json();
    riot.debug.metaKeys = Object.keys(d || {}).slice(0, 12);
    // Muestra corta (sin datos sensibles) de cómo viene el rango, para el diagnóstico
    try { riot.debug.metaRanked = JSON.stringify(d.ranked).slice(0, 400); riot.debug.metaMatch = JSON.stringify((d.matches || [])[0] || null).slice(0, 400); } catch {}
    try { fs.writeFileSync(path.join(path.dirname(file), 'tft-metatft-ultimo.json'), JSON.stringify(d, null, 1)); } catch {}
    const { queues, matches } = parseMeta(d);
    if (Object.keys(queues).length) riot.state.queues = queues;
    // Partidas nuevas desde la última vez → reacción de OFFI
    const known = new Set(store.history.map(h => h.id).filter(Boolean));
    const fresh = matches.filter(m => m.id && !known.has(m.id));
    const before = store.lastRank && store.lastRank.RANKED_TFT, after = queues.RANKED_TFT;
    if (fresh.length && store.metaSeen) {
      const g = fresh[0];
      if (g.lpDelta == null && fresh.length === 1 && score(before) != null && score(after) != null) g.lpDelta = score(after) - score(before);
      riot.emit('game', { at: g.at || Date.now(), placement: g.placement, lpDelta: g.lpDelta });
    }
    store.history = matches.slice(0, 30).map(m => ({ id: m.id, at: m.at, placement: m.placement, lpDelta: m.lpDelta, queue: '' }));
    store.lastRank = queues; store.metaSeen = true;
    riot.state.source = 'MetaTFT'; riot.state.error = '';
    save();
  } catch (e) { riot.state.error = e.message; riot.debug.meta = (riot.debug.meta || '') + ' · ' + e.message; }
  finally { metaBusy = false; emit(); }
}
riot.setAccount = function ({ riotId, platform }) {
  const m = String(riotId || '').trim().match(/^(.+)#([^#]+)$/);
  if (!m) throw new Error('Escribe tu Riot ID como Nombre#TAG');
  if (!/^[a-z]{2,4}\d?$/.test(String(platform || ''))) throw new Error('Elige tu región');
  store.account = { name: m[1].trim(), tag: m[2].trim(), platform, manual: true };
  lastMeta = 0; save(); metatftTick();
  return { ok: true };
};
riot.account = () => store.account || null;
riot._parseMeta = parseMeta;

riot.load = function (dataDir) {
  file = path.join(dataDir, 'tft-games.json');
  try { store = { history: [], lastRank: {}, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  riot.state.queues = store.lastRank || {};
  riot.state.history = store.history.slice(0, 20);
  if (!IS_WIN) return;
  const loop = async () => { try { await tick(); } catch {} setTimeout(loop, riot.state.connected ? 10000 : 30000).unref(); };
  setTimeout(loop, 3000).unref();
};
// El cliente incluye la tabla de códigos del planificador de su set (aunque CommunityDragon aún no la tenga)
riot.plannerTable = async function () {
  if (!creds) return null;
  for (const p of ['/lol-game-data/assets/v1/tftchampions-teamplanner.json', '/lol-game-data/assets/v1/tftchampions.json']) {
    try { const d = await lcu(p); if (d && typeof d === 'object') return d; } catch {}
  }
  return null;
};
riot.TIER_ES = TIER_ES;
module.exports = riot;
