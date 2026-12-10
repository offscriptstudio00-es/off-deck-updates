// Off Deck — agente del PC
// Sin dependencias: solo Node.js (v20 o superior).
// Sirve el panel a la tablet, guarda la configuración y empuja datos en tiempo real.

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const VERSION = '1.14.0';   // se sincroniza con package.json: npm run sync-version
const ROOT = path.join(__dirname, '..');
const PANEL_DIR = path.join(ROOT, 'panel');
const DATA_DIR = process.env.OFFDECK_DATA_DIR || path.join(ROOT, 'data');
const F = {
  config: path.join(DATA_DIR, 'config.json'),
  layout: path.join(DATA_DIR, 'layout.json'),
  calendar: path.join(DATA_DIR, 'calendar.json'),
  notes: path.join(DATA_DIR, 'notes.json'),
  log: path.join(DATA_DIR, 'agent.log'),
  wifiTarget: path.join(DATA_DIR, 'wifi-target.json'),
  icons: path.join(DATA_DIR, 'icons'),
  images: path.join(DATA_DIR, 'images'),
};
fs.mkdirSync(DATA_DIR, { recursive: true });

// Si arranca en segundo plano (sin ventana), los mensajes van a data/agent.log
if (!process.stdout.isTTY) {
  const log = fs.createWriteStream(F.log, { flags: 'a' });
  const write = (...a) => log.write(`[${new Date().toLocaleString('es-ES')}] ${a.join(' ')}\n`);
  console.log = write; console.error = write;
}

const sys = require('./system');
const online = require('./online');
const obs = require('./obs');
const tft = require('./tft');
const offi = require('./offi');
const discord = require('./discord');
const focus = require('./focus');
const lights = require('./lights');
const riot = require('./riot');
const notifs = require('./notifs');
const ox = require('./offscript');
const auto = require('./automations');
const battery = require('./battery');
const svc = require('./status');

// ---------- datos en disco ----------
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}
const uid = () => crypto.randomBytes(6).toString('hex');

const config = readJSON(F.config, {});
if (!config.port) config.port = 7420;
if (!Array.isArray(config.tokens)) config.tokens = [];
for (const t of config.tokens) if (!t.id) t.id = uid();
writeJSON(F.config, config);
obs.configure(config.obs || {});

let pin = newPin(), failedPins = 0;
// Códigos de un solo uso para emparejar escaneando un QR (caducan a los 10 minutos)
const pairCodes = new Map();   // código → caduca (ms)
function newPairCode() {
  const now = Date.now();
  for (const [c, exp] of pairCodes) if (exp < now) pairCodes.delete(c);
  const code = crypto.randomBytes(12).toString('base64url');
  pairCodes.set(code, now + 10 * 60 * 1000);
  return code;
}
function takePairCode(code) {
  const exp = pairCodes.get(code);
  if (!exp) return false;
  pairCodes.delete(code);
  return exp >= Date.now();
}
let qrLib = null;
function qrSvg(text) {
  qrLib = qrLib || require('./vendor/qrcode.js');
  const qr = qrLib(0, 'M'); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), q = 4, size = n + q * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
function newPin() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }

// ---------- seguridad ----------
function isLocal(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';   // este PC o la tablet por USB
}
function tokenFrom(req, url) {
  const h = req.headers['authorization'] || '';
  return h.startsWith('Bearer ') ? h.slice(7) : (url.searchParams.get('k') || '');
}
function safeEqual(a, b) {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}
function isAuthorized(req, url) {
  if (isLocal(req)) return true;
  const t = tokenFrom(req, url);
  return !!t && config.tokens.some(x => safeEqual(x.token, t));
}

// ---------- HTTP ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
};
function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('Demasiado grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function serveFile(res, file, cache = 'no-store') {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: 'No existe' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cache });
    fs.createReadStream(file).pipe(res);
  });
}
function serveStatic(res, urlPath) {
  const rel = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
  const file = path.normalize(path.join(PANEL_DIR, rel));
  if (!file.startsWith(PANEL_DIR + path.sep)) return send(res, 403, { error: 'Prohibido' });
  serveFile(res, file);
}

// ---------- tiempo real (SSE) ----------
const clients = new Set();
const OFFI_FILE = path.join(DATA_DIR, 'offi-settings.json');
let offiState = { mode: 'offdeck', visible: true, pet: 'robot', ...readJSON(OFFI_FILE, {}) };
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try { if (!res.destroyed && !res.writableEnded) res.write(msg); else clients.delete(res); }
    catch { clients.delete(res); }
  }
}
setInterval(() => broadcast('ping', { t: Date.now() }), 10000);
offi.load(DATA_DIR);
discord.load(DATA_DIR);
focus.load(DATA_DIR);
lights.load(DATA_DIR);
riot.load(DATA_DIR);
notifs.start();
ox.load(DATA_DIR);
auto.load(DATA_DIR, a => runAction(a));
auto.on('fired', f => { broadcast('auto', f); console.log(`  ⚡ Automatización: ${f.name}${f.info ? ' (' + f.info + ')' : ''}`); });
auto.on('say', t => offi.say(t));
auto.onStart();
focus.on('done', d => auto.onFocus(d));
riot.on('game', g => auto.onTftGame(g));
let lastNotifId = null;
notifs.on('state', st => { const items = st.items || []; const max = items.length ? Math.max(...items.map(n => n.id)) : 0; if (lastNotifId != null) items.filter(n => n.id > lastNotifId).forEach(n => auto.onNotif(n)); lastNotifId = Math.max(lastNotifId || 0, max); });
ox.on('prior', st => broadcast('prior', st));
ox.on('hoi', st => broadcast('hoi', st));
ox.on('hoi-new', c => offi.onChat(c));
notifs.on('state', st => broadcast('notifs', st));
obs.on('clip', c => broadcast('obsclip', c));
riot.on('state', st => broadcast('tftrank', st));
riot.on('game', g => offi.onTftGame(g));
focus.on('state', st => broadcast('focus', st));
focus.on('done', d => offi.onFocus(d));
discord.on('state', st => broadcast('discord', st));
offi.on('state', st => broadcast('offi-life', st));
offi.on('react', r => broadcast('offi-react', r));
sys.on('stats', s => { broadcast('stats', s); offi.onStats(s); auto.onStats(s); });
sys.on('media', m => { broadcast('media', m); offi.onMedia(m); auto.onMedia(m); });
sys.on('vol', v => broadcast('vol', v));
sys.on('temps', t => { broadcast('temps', t); offi.onTemps(t); auto.onTemps(t); });
sys.on('mic', v => broadcast('mic', v));
sys.on('fg', v => { broadcast('fg', v); auto.onFg(v && v.name); });
online.on('net', n => broadcast('net', n));
obs.on('obs', o => broadcast('obs', o));

// ---------- fotos ----------
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const photoCache = new Map();
function defaultPhotoFolder() {
  const candidates = [path.join(os.homedir(), 'Pictures'), path.join(os.homedir(), 'OneDrive', 'Imágenes'), path.join(os.homedir(), 'OneDrive', 'Pictures')];
  return candidates.find(p => fs.existsSync(p)) || candidates[0];
}
function listPhotos(folder) {
  const hit = photoCache.get(folder);
  if (hit && Date.now() - hit.at < 5 * 60000) return hit.list;
  const list = [];
  (function walk(dir, depth) {
    if (depth > 4 || list.length >= 3000) return;
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (IMG_EXT.has(path.extname(e.name).toLowerCase())) list.push(full);
    }
  })(folder, 0);
  photoCache.set(folder, { at: Date.now(), list });
  return list;
}
function widgetById(id, display = '') {
  const file = display && /^[a-zA-Z0-9_-]{1,32}$/.test(display) ? path.join(DATA_DIR, `layout-display-${display}.json`) : F.layout;
  const l = readJSON(file, null);
  if (!l) return null;
  const all = Array.isArray(l.pages) ? l.pages.flatMap(p => p.widgets || []) : (l.widgets || []);
  return all.find(w => w.id === id) || null;
}
function allWidgets(display = '') {
  const file = display && /^[a-zA-Z0-9_-]{1,32}$/.test(display) ? path.join(DATA_DIR, `layout-display-${display}.json`) : F.layout;
  const l = readJSON(file, null) || {};
  return Array.isArray(l.pages) ? l.pages.flatMap(p => p.widgets || []) : (l.widgets || []);
}
function photoFolderFor(id, display = '') {
  const w = widgetById(id, display);
  return (w && w.cfg && w.cfg.folder) ? w.cfg.folder : defaultPhotoFolder();
}

// ---------- acciones de botones ----------
async function runAction(a, depth = 0) {
  if (!a || !a.type) throw new Error('Botón sin acción');
  // Macro: pasos en orden. "Ir a página" lo hace el panel que la pulsó (se devuelve al final).
  if (a.type === 'macro') {
    if (depth) throw new Error('Una macro no puede contener otra macro');
    let page = null;
    for (const step of (Array.isArray(a.steps) ? a.steps : []).slice(0, 20)) {
      try { const r = await runAction(step, depth + 1); if (r && r.page) page = r.page; }
      catch (e) { throw new Error(`Paso «${step.type}» de la macro: ${e.message}`); }
    }
    return { page };
  }
  if (a.type === 'brightness') return sys.latest('bright', () => ({ cmd: 'setbright', level: Math.max(0, Math.min(100, Math.round(+a.level || 0))) }));
  if (a.type === 'wait') return new Promise(r => setTimeout(r, Math.max(200, Math.min(30000, (+a.secs || 1) * 1000))));
  if (a.type === 'page') return { page: String(a.page || '') };
  if (a.type === 'audio') { if (!a.devid) throw new Error('Falta la salida de audio'); return sys.command({ cmd: 'output', devid: String(a.devid) }); }
  if (a.type === 'discord') {
    const [what, val] = String(a.op || 'mute').split('-');
    const dw = allWidgets().find(w => w.type === 'discord');
    const mode = (dw && dw.cfg.mode) || 'simple';
    if (mode === 'api' && discord.state.authorized) return val ? discord.set(what === 'deaf' ? 'deaf' : 'mute', val === 'on') : discord.toggle(what === 'deaf' ? 'deaf' : 'mute');
    if (mode !== 'keys') {
      // Sencillo: micro de Windows y audio de Discord en el mezclador
      if (what !== 'deaf') {
        const muted = !!(sys.state.mic && sys.state.mic.muted);
        if (!val || (val === 'on') !== muted) await sys.command({ cmd: 'micmute' });
        return;
      }
      const list = (await sys.command({ cmd: 'apps' })) || [];
      const d = list.find(x => /^discord/i.test(x.name));
      if (!d) throw new Error('Discord no está abierto o aún no ha sonado nada');
      if (!val || (val === 'on') !== !!d.muted) await sys.command({ cmd: 'appmute', name: d.name });
      return;
    }
    if (val) throw new Error('Con atajos de teclado solo se puede alternar (silenciar/activar)');
    const combo = what === 'deaf' ? ((dw && dw.cfg.deafKeys) || 'f14') : ((dw && dw.cfg.muteKeys) || 'f13');
    return sys.command({ cmd: 'keys', vk: sys.parseKeys(combo) });
  }
  if (a.type === 'obs') return obs.action({ op: ['scene', 'record', 'stream', 'clip'].includes(a.op) ? a.op : 'stream', scene: a.scene });
  if (a.type === 'window') { if (a.op === 'desktop') return sys.command({ cmd: 'keys', vk: sys.parseKeys('win+d') }); if (WIN_OPS.has(a.op)) return sys.command({ cmd: 'winop', op: a.op }); throw new Error('Orden de ventana no válida'); }
  if (a.type === 'webhook') {
    if (!/^https?:\/\//i.test(a.url || '')) throw new Error('Dirección no válida');
    const r = await fetch(a.url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`La web respondió ${r.status}`);
    return;
  }
  if (a.type === 'keys') return sys.command({ cmd: 'keys', vk: sys.parseKeys(a.keys) });
  if (a.type === 'media') return sys.command({ cmd: 'media', op: a.op });
  if (a.type === 'system') return sys.system(a.op);
  // Apps y programas: si ya están abiertos, traerlos al frente (o minimizarlos si ya están delante)
  if (a.type === 'app' || (a.type === 'path' && /\.(exe|lnk)$/i.test(a.path || ''))) {
    const names = windowNames(a);
    try {
      const r = await sys.command({ cmd: 'window', names });
      if (r === 'focused' || r === 'minimized') { console.log(`  ${a.appName || a.path}: ${r === 'focused' ? 'al frente' : 'minimizada'}`); return; }
    } catch (e) { console.error('  No pude buscar la ventana:', e.message); }
  }
  return sys.open(a);
}

// Posibles nombres del proceso de una app, para encontrar su ventana
function windowNames(a) {
  const names = new Set();
  if (a.appName) names.add(a.appName);
  if (a.type === 'app' && a.appId) {
    const id = a.appId.split('!')[0];                                   // 5319275A.WhatsAppDesktop_cv1g… → WhatsAppDesktop
    const last = id.replace(/_[a-z0-9]+$/i, '').split(/[.\\]/).filter(Boolean).pop();
    if (last && !/^\{/.test(last) && !/^(app|exe)$/i.test(last)) names.add(last.replace(/\.exe$/i, ''));
  }
  if (a.type === 'path') names.add(path.win32.basename(a.path).replace(/\.(exe|lnk)$/i, ''));
  return [...names];
}

// ---------- rutas ----------
const routes = [];
const route = (method, pattern, fn, opts = {}) => routes.push({ method, pattern, fn, ...opts });

route('GET', '/api/info', (req, res, url) => send(res, 200, {
  name: 'Off Deck', version: VERSION, pc: os.hostname(), authorized: isAuthorized(req, url), local: isLocal(req),
}), { open: true });

route('POST', '/api/pair', async (req, res) => {
  const body = await readBody(req);
  const byCode = body.code && takePairCode(String(body.code));
  if (body.code && !byCode) return send(res, 401, { error: 'El código QR ha caducado. Genera otro en el PC.' });
  if (!byCode && String(body.pin || '') !== pin) {
    if (++failedPins >= 5) { pin = newPin(); failedPins = 0; console.log(`  Demasiados intentos fallidos. Nuevo PIN: ${pin}`); }
    return send(res, 401, { error: 'PIN incorrecto' });
  }
  const token = crypto.randomBytes(24).toString('hex');
  const name = String(body.device || 'Dispositivo').slice(0, 60);
  config.tokens.push({ id: uid(), token, name, created: new Date().toISOString() });
  writeJSON(F.config, config);
  if (!byCode) { pin = newPin(); failedPins = 0; }
  broadcast('paired', { name }); offi.onPaired(name);
  console.log(`\n  ✔ Emparejado: ${name}\n  Nuevo PIN para otro dispositivo: ${pin}\n`);
  send(res, 200, { token });
}, { open: true });

// Solo desde este PC: PIN, direcciones y dispositivos emparejados
route('GET', '/api/pc', (req, res) => send(res, 200, {
  pin, port: config.port, version: VERSION, pc: os.hostname(),
  urls: lanAddresses().map(ip => `http://${ip}:${config.port}`),
  devices: config.tokens.map(t => ({ id: t.id, name: t.name, created: t.created })),
  helper: sys.state.helper,
}), { localOnly: true });
// QR de emparejamiento: lleva la dirección del PC y un código de un solo uso
route('GET', '/api/pair/qr', (req, res, url) => {
  const ips = lanAddresses();
  const ip = ips.includes(url.searchParams.get('ip')) ? url.searchParams.get('ip') : ips[0];
  if (!ip) return send(res, 503, { error: 'Este PC no está conectado a ninguna red' });
  const code = newPairCode();
  const link = `http://${ip}:${config.port}/?pair=${code}`;
  send(res, 200, { url: link, ip, ips, svg: qrSvg(link), expires: pairCodes.get(code) });
}, { localOnly: true });
route('DELETE', /^\/api\/devices\/(\w+)$/, (req, res, url, m) => {
  config.tokens = config.tokens.filter(t => t.id !== m[1]);
  writeJSON(F.config, config);
  send(res, 200, { ok: true });
}, { localOnly: true });

// Otra copia más nueva de Off Deck pide paso: esta se cierra (y si va en bucle, vuelve con el código nuevo)
route('POST', '/api/restart', (req, res) => { send(res, 200, { ok: true }); setTimeout(() => process.exit(75), 200); }, { localOnly: true });

function layoutFileFor(url) {
  const display = url.searchParams.get('display');
  // Sin parámetro se conserva el diseño compartido usado por el cliente WiFi.
  if (!display) return F.layout;
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(display)) return null;
  return path.join(DATA_DIR, `layout-display-${display}.json`);
}
route('GET', '/api/layout', (req, res, url) => {
  const file = layoutFileFor(url);
  if (!file) return send(res, 400, { error: 'Identificador de pantalla no válido' });
  if (!fs.existsSync(file)) {
    const base = readJSON(F.layout, null);
    if (base) writeJSON(file, JSON.parse(JSON.stringify(base)));
  }
  send(res, 200, readJSON(file, null));
});
// Cada pantalla Windows mantiene su propio archivo y su propia revisión; el panel WiFi
// sin parámetro continúa usando el diseño compartido original.
route('PUT', '/api/layout', async (req, res, url) => {
  const file = layoutFileFor(url);
  if (!file) return send(res, 400, { error: 'Identificador de pantalla no válido' });
  const body = await readBody(req);
  if (!body || (!Array.isArray(body.widgets) && !Array.isArray(body.pages))) return send(res, 400, { error: 'Diseño no válido' });
  const current = readJSON(file, null);
  const curRev = (current && current.rev) || 0;
  if (url.searchParams.has('rev') && +url.searchParams.get('rev') !== curRev) return send(res, 409, current);
  body.rev = curRev + 1;
  writeJSON(file, body);
  const display = url.searchParams.get('display') || '';
  const from = url.searchParams.get('c') || '';
  broadcast('layout', { from, rev: body.rev, display });
  // El cliente WiFi no tiene un ID de monitor Windows. Para que siga los cambios
  // del dashboard de escritorio, mantenemos una copia compartida del último diseño guardado.
  if (display) {
    writeJSON(F.wifiTarget, { display });
    const wifiLayout = { ...body, rev: ((readJSON(F.layout, {}) || {}).rev || 0) + 1 };
    writeJSON(F.layout, wifiLayout);
    broadcast('layout', { from, rev: wifiLayout.rev, display: '', wifi: true, sourceDisplay: display });
  } else {
    // Si hay un dashboard Windows asociado, los cambios hechos desde la tablet
    // también vuelven a esa pantalla. Así la sincronización WiFi es bidireccional.
    const target = readJSON(F.wifiTarget, null)?.display;
    if (target && /^[a-zA-Z0-9_-]{1,32}$/.test(target)) {
      const targetFile = path.join(DATA_DIR, `layout-display-${target}.json`);
      const targetRev = ((readJSON(targetFile, {}) || {}).rev || 0) + 1;
      writeJSON(targetFile, { ...body, rev: targetRev });
      broadcast('layout', { from, rev: targetRev, display: target, wifi: true });
    }
  }
  send(res, 200, { ok: true, rev: body.rev });
});

route('GET', '/api/offi', (req, res) => send(res, 200, { ...offiState, life: offi.state() }));
route('POST', '/api/offi/act', async (req, res) => {
  const body = await readBody(req, 1024);
  try { send(res, 200, offi.act(String(body.action || ''), body.name)); }
  catch (e) { send(res, 400, { error: e.message }); }
});
route('POST', '/api/offi', async (req, res) => {
  const body = await readBody(req, 2048);
  offiState = { ...offiState, mode: body.mode === 'desktop' ? 'desktop' : 'offdeck', visible: body.visible !== false, pet: ['robot','ghost','fox','cat','slime','dragon','penguin','frog','owl'].includes(body.pet) ? body.pet : (offiState.pet || 'robot') };
  writeJSON(OFFI_FILE, offiState);
  broadcast('offi', offiState);
  send(res, 200, { ok: true, ...offiState });
});

route('GET', '/api/stream', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate', 'Connection': 'keep-alive', 'Keep-Alive': 'timeout=60', 'X-Accel-Buffering': 'no' });
  res.flushHeaders?.();
  const w = (e, d) => { if (!res.destroyed && !res.writableEnded) res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`); };
  w('hello', { pc: os.hostname(), version: VERSION });
  w('offi', offiState);
  w('offi-life', offi.state());
  w('discord', discord.publicState());
  w('focus', focus.state());
  w('tftrank', riot.state);
  w('notifs', notifs.state);
  w('battery', battery.state);
  w('prior', ox.state.prior);
  w('hoi', ox.state.hoi);
  w('autostate', auto.state);
  w('prios', readJSON(path.join(DATA_DIR, 'prios.json'), []));
  if (sys.state.stats) w('stats', sys.state.stats);
  w('media', sys.state.media);
  if (sys.state.vol) w('vol', sys.state.vol);
  if (sys.state.temps) w('temps', sys.state.temps);
  if (sys.state.mic) w('mic', sys.state.mic);
  if (sys.state.fg) w('fg', sys.state.fg);
  w('net', online.state);
  w('obs', obs.state);
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

route('POST', '/api/media', async (req, res) => {
  const { op } = await readBody(req);
  if (!['next', 'prev', 'toggle'].includes(op)) return send(res, 400, { error: 'Orden no válida' });
  await sys.command({ cmd: 'media', op });
  send(res, 200, { ok: true });
});
route('POST', '/api/volume', async (req, res) => {
  const b = await readBody(req);
  if (b.mute) await sys.command({ cmd: 'mute' });
  else if (typeof b.level === 'number') await sys.setVolume(b.level);
  else return send(res, 400, { error: 'Falta el nivel' });
  send(res, 200, { ok: true });
});

// Solo se ejecutan botones guardados en el diseño (no acciones arbitrarias)
route('POST', '/api/action', async (req, res) => {
  const { widget, index, display } = await readBody(req);
  const w = widgetById(widget, display) || widgetById(widget);
  const b = w && w.cfg && Array.isArray(w.cfg.buttons) ? w.cfg.buttons[index] : null;
  if (!b) return send(res, 404, { error: 'Ese botón ya no existe' });
  const r = await runAction(b.action);
  send(res, 200, { ok: true, page: (r && r.page) || null });
});
route('GET', '/api/apps', async (req, res) => send(res, 200, await sys.listApps()));
route('POST', '/api/mic', async (req, res) => { await sys.command({ cmd: 'micmute' }); send(res, 200, { ok: true }); });

// Iconos de apps / archivos
route('GET', '/api/appicon', async (req, res, url) => {
  const target = url.searchParams.get('id') || '';
  if (!target || /["<>|\r\n]/.test(target)) return send(res, 400, { error: 'Falta la app' });
  try { serveFile(res, await sys.appIcon(target, F.icons), 'private, max-age=604800'); }
  catch (e) { send(res, 404, { error: e.message }); }
});

// Imágenes subidas desde la tablet (para los botones)
route('POST', '/api/images', async (req, res) => {
  const { data } = await readBody(req, 2 * 1024 * 1024);
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(data || '');
  if (!m) return send(res, 400, { error: 'Imagen no válida' });
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 1024 * 1024) return send(res, 400, { error: 'Imagen demasiado grande' });
  fs.mkdirSync(F.images, { recursive: true });
  const id = uid() + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
  fs.writeFileSync(path.join(F.images, id), buf);
  send(res, 200, { id });
});
route('GET', /^\/api\/image\/(\w+\.(?:png|jpg|webp))$/, (req, res, url, m) => serveFile(res, path.join(F.images, m[1]), 'private, max-age=604800'));

// Portapapeles del PC
route('GET', '/api/clipboard', async (req, res) => send(res, 200, { text: await sys.clipboardGet() }));
route('POST', '/api/clipboard', async (req, res) => {
  const { text } = await readBody(req);
  await sys.clipboardSet(text || '');
  send(res, 200, { ok: true });
});

// ---------- Control del PC ----------
route('GET', '/api/mixer', async (req, res) => send(res, 200, (await sys.command({ cmd: 'apps' })) || []));
route('POST', '/api/mixer', async (req, res) => {
  const b = await readBody(req);
  if (!b.name) return send(res, 400, { error: 'Falta la app' });
  if (b.mute) await sys.command({ cmd: 'appmute', name: String(b.name) });
  else await sys.latest('appvol:' + b.name, () => ({ cmd: 'appvol', name: String(b.name), level: Math.max(0, Math.min(1, +b.level || 0)) }));
  send(res, 200, { ok: true });
});
route('GET', '/api/outputs', async (req, res) => send(res, 200, (await sys.command({ cmd: 'outputs' })) || []));
route('POST', '/api/outputs', async (req, res) => {
  const { id } = await readBody(req);
  if (!id || typeof id !== 'string') return send(res, 400, { error: 'Falta el dispositivo' });
  await sys.command({ cmd: 'output', devid: id });
  send(res, 200, { ok: true });
});
route('GET', '/api/brightness', async (req, res) => send(res, 200, await sys.command({ cmd: 'bright' }, 15000)));
route('POST', '/api/brightness', async (req, res) => {
  const { level } = await readBody(req);
  await sys.latest('bright', () => ({ cmd: 'setbright', level: Math.max(0, Math.min(100, Math.round(+level || 0))) }));
  send(res, 200, { ok: true });
});
route('GET', '/api/procs', async (req, res) => send(res, 200, (await sys.command({ cmd: 'procs' }, 15000)) || []));
route('POST', '/api/kill', async (req, res) => {
  const { name } = await readBody(req);
  if (!name || !/^[\w .()+-]{1,80}$/.test(name)) return send(res, 400, { error: 'Proceso no válido' });
  await sys.command({ cmd: 'kill', name });
  console.log('  Cerrado desde la tablet:', name);
  send(res, 200, { ok: true });
});
route('POST', '/api/screenshot', async (req, res) => {
  const folder = path.join(os.homedir(), 'Pictures', 'Off Deck');
  const r = await sys.command({ cmd: 'shot', folder }, 20000);
  const i = String(r || '').lastIndexOf('|');
  if (i < 0) return send(res, 500, { error: 'No se pudo hacer la captura' });
  send(res, 200, { file: r.slice(0, i), image: 'data:image/jpeg;base64,' + r.slice(i + 1) });
});

// Atajos fijos (escritorios) o guardados en el widget (Discord): nunca combinaciones sueltas
const DESKTOP_KEYS = {
  prev: 'win+ctrl+left', next: 'win+ctrl+right', new: 'win+ctrl+d', close: 'win+ctrl+f4',
  view: 'win+tab', desktop: 'win+d', notif: 'win+n', snip: 'win+shift+s', lock: 'win+l',
};
route('POST', '/api/hotkey', async (req, res) => {
  const { widget, key, display } = await readBody(req);
  const w = widgetById(widget, display) || widgetById(widget);
  let combo = null;
  if (w && w.type === 'desktops') combo = DESKTOP_KEYS[key];
  if (w && w.type === 'screenshot' && key === 'snip') combo = DESKTOP_KEYS.snip;
  if (w && w.type === 'discord') combo = key === 'mute' ? (w.cfg.muteKeys || 'f13') : key === 'deafen' ? (w.cfg.deafKeys || 'f14') : null;
  if (!combo) return send(res, 404, { error: 'Atajo no disponible' });
  if (key === 'lock') { sys.system('lock'); return send(res, 200, { ok: true }); }   // Win+L no se puede simular
  await sys.command({ cmd: 'keys', vk: sys.parseKeys(combo) });
  send(res, 200, { ok: true });
});

// ---------- Luces (Home Assistant) ----------
route('GET', '/api/lights', async (req, res) => {
  if (!lights.info().configured) return send(res, 200, { ...lights.info(), lights: [] });
  try { send(res, 200, { ...lights.info(), lights: await lights.list() }); } catch (e) { send(res, 200, { ...lights.info(), lights: [], error: e.message }); }
});
route('POST', '/api/lights/config', async (req, res) => {
  try { send(res, 200, await lights.configure(await readBody(req, 4096))); } catch (e) { send(res, 400, { error: e.message }); }
}, { localOnly: true });   // el token solo se escribe desde el propio PC
route('POST', '/api/lights', async (req, res) => {
  try { send(res, 200, await lights.act(await readBody(req, 1024))); } catch (e) { send(res, 400, { error: e.message }); }
});

// ---------- Apps de Offscript: Prior y Hoi ----------
route('GET', /^\/api\/ox\/(prior|hoi)$/, (req, res, url, m) => send(res, 200, ox.state[m[1]]));
route('POST', /^\/api\/ox\/(prior|hoi)\/login$/, async (req, res, url, m) => {
  const b = await readBody(req, 2048);
  try { send(res, 200, await ox.login(m[1], b.email, b.password)); }
  catch (e) { console.error(`  ${m[1]}: no se pudo entrar (${e.message})`); send(res, 400, { error: e.message }); }
});   // desde el PC o desde un dispositivo emparejado; la contraseña no se guarda
route('POST', /^\/api\/ox\/(prior|hoi)\/logout$/, (req, res, url, m) => { ox.logout(m[1]); send(res, 200, { ok: true }); });
route('POST', /^\/api\/ox\/(prior|hoi)$/, async (req, res, url, m) => {
  const b = await readBody(req, 8192);
  try { send(res, 200, m[1] === 'prior' ? await ox.priorAct(b) : await ox.hoiAct(b)); } catch (e) { send(res, 400, { error: e.message }); }
});

// ---------- Automatizaciones ----------
route('GET', '/api/automations', (req, res) => send(res, 200, auto.list()));
route('PUT', '/api/automations', async (req, res) => { try { send(res, 200, auto.set(await readBody(req, 512 * 1024))); } catch (e) { send(res, 400, { error: e.message }); } });
route('POST', '/api/automations/test', async (req, res) => { const { id } = await readBody(req, 512); try { await auto.test(String(id)); send(res, 200, { ok: true }); } catch (e) { send(res, 400, { error: e.message }); } });

// ---------- Prioridades ----------
route('GET', '/api/prios', (req, res) => send(res, 200, readJSON(path.join(DATA_DIR, 'prios.json'), [])));
route('PUT', '/api/prios', async (req, res) => {
  const list = await readBody(req, 256 * 1024);
  if (!Array.isArray(list)) return send(res, 400, { error: 'Lista no válida' });
  // Las hechas hace más de 2 días se archivan solas
  const keep = list.filter(t => !t.done || Date.now() - (t.doneAt || 0) < 2 * 86400e3).slice(0, 200)
    .map(t => ({ id: +t.id || Date.now(), text: String(t.text || '').slice(0, 120), project: String(t.project || '').slice(0, 30), prio: [1, 2, 3].includes(+t.prio) ? +t.prio : 2, done: !!t.done, doneAt: +t.doneAt || 0, at: +t.at || Date.now() }));
  writeJSON(path.join(DATA_DIR, 'prios.json'), keep);
  broadcast('prios', keep);
  send(res, 200, { ok: true });
});
route('GET', '/api/notifs', (req, res) => send(res, 200, notifs.state));

// ---------- Batería de periféricos ----------
route('GET', '/api/battery', (req, res) => send(res, 200, battery.state));
route('POST', '/api/battery/refresh', (req, res) => { battery.refresh(); send(res, 200, { ok: true }); });
battery.on('change', s => { broadcast('battery', s); auto.onBattery(s.devices); });
battery.on('low', d => {
  const what = { mouse: 'El ratón', keyboard: 'El teclado', headset: 'Los auriculares', gamepad: 'El mando' }[d.kind] || d.name;
  broadcast('alert', { text: `🔋 ${d.name}: ${d.pct}%`, t: Date.now() });
  offi.say(`${what} está al ${d.pct}%… ¡a cargar! 🔋`);
});
battery.start();

// ---------- Estado de servicios ----------
svc.setPlatform(() => { const a = riot.account && riot.account(); return (a && a.platform) || 'euw1'; });
route('GET', '/api/svc/catalog', (req, res) => send(res, 200, { catalog: svc.catalog, defaults: svc.DEFAULT }));
route('POST', '/api/svc', async (req, res) => {
  const { items, force } = await readBody(req, 8192);
  send(res, 200, await svc.want(Array.isArray(items) ? items.slice(0, 30) : svc.DEFAULT, !!force));
});
route('POST', '/api/svc/open', async (req, res) => {
  const { url } = await readBody(req, 1024);
  if (!/^https:\/\/downdetector\.es\//.test(url || '')) return send(res, 400, { error: 'Enlace no válido' });
  sys.open({ type: 'url', url }); send(res, 200, { ok: true });
});
svc.on('change', s => { broadcast('svc', s); auto.onServices(s.items); });
svc.start(() => auto.ruleServices());

// ---------- Gestor de ventanas ----------
const WIN_OPS = new Set(['next', 'left', 'right', 'max', 'min', 'center', 'close']);
route('POST', '/api/window', async (req, res) => {
  const { op } = await readBody(req, 256);
  if (op === 'desktop') { await sys.command({ cmd: 'keys', vk: sys.parseKeys('win+d') }); return send(res, 200, { ok: true }); }
  if (!WIN_OPS.has(op)) return send(res, 400, { error: 'Orden no válida' });
  send(res, 200, { ok: true, title: (await sys.command({ cmd: 'winop', op })) || '' });
});

// ---------- Pomodoro ----------
route('GET', '/api/focus', (req, res) => send(res, 200, focus.state()));
route('POST', '/api/focus', async (req, res) => {
  const b = await readBody(req, 1024);
  try { send(res, 200, focus.op(String(b.op || ''), b)); } catch (e) { send(res, 400, { error: e.message }); }
});

// ---------- Discord (API oficial) ----------
route('GET', '/api/discord', (req, res) => send(res, 200, discord.publicState()));
route('POST', '/api/discord/config', async (req, res) => {
  try { discord.configure(await readBody(req, 2048)); send(res, 200, discord.publicState()); }
  catch (e) { send(res, 400, { error: e.message }); }
}, { localOnly: true });   // el Client Secret solo se escribe desde el propio PC
route('POST', '/api/discord/authorize', async (req, res) => {
  try { send(res, 200, await discord.authorize()); } catch (e) { send(res, 400, { error: e.message }); }
});
route('POST', '/api/discord/toggle', async (req, res) => {
  const { what } = await readBody(req, 256);
  try { send(res, 200, await discord.toggle(what === 'deaf' ? 'deaf' : 'mute')); } catch (e) { send(res, 400, { error: e.message }); }
});
route('POST', '/api/discord/disconnect', (req, res) => { discord.disconnect(); send(res, 200, { ok: true }); }, { localOnly: true });

// ---------- OBS ----------
route('GET', '/api/obs', (req, res) => send(res, 200, { ...obs.state, host: obs.cfg.host, port: obs.cfg.port, hasPassword: !!obs.cfg.password }));
route('POST', '/api/obs/config', async (req, res) => {
  const b = await readBody(req);
  const cur = config.obs || {};
  config.obs = {
    host: String(b.host || cur.host || '127.0.0.1').slice(0, 100), port: +b.port || cur.port || 4455,
    password: typeof b.password === 'string' && b.password !== '' ? b.password : (b.clearPassword ? '' : cur.password || ''),
    enabled: b.enabled !== false,
  };
  writeJSON(F.config, config);
  obs.configure(config.obs);
  send(res, 200, { ok: true });
});
route('POST', '/api/obs', async (req, res) => send(res, 200, (await obs.action(await readBody(req))) || { ok: true }));

// ---------- YouTube ----------
route('GET', '/api/youtube/config', (req, res) => send(res, 200, { channel: (config.youtube || {}).channel || '', hasKey: !!(config.youtube || {}).apiKey }));
route('POST', '/api/youtube/config', async (req, res) => {
  const b = await readBody(req);
  const cur = config.youtube || {};
  config.youtube = { channel: String(b.channel || '').trim().slice(0, 100), apiKey: typeof b.apiKey === 'string' && b.apiKey.trim() ? b.apiKey.trim() : cur.apiKey || '' };
  writeJSON(F.config, config);
  send(res, 200, { ok: true });
});
route('GET', '/api/youtube', async (req, res) => send(res, 200, await online.youtube(config.youtube, path.join(DATA_DIR, 'youtube-history.json'))));

// ---------- TFT: datos del set y mis composiciones ----------
route('GET', '/api/tft', async (req, res, url) => send(res, 200, await tft.get(DATA_DIR, { refresh: url.searchParams.has('refresh') })));
route('POST', '/api/tft/set', async (req, res) => {
  const b = await readBody(req);
  send(res, 200, await tft.get(DATA_DIR, b.auto ? { auto: true, choose: null } : { choose: { key: String(b.key), mutator: String(b.mutator || '') } }));
});
// Importar / exportar códigos del planificador de equipos (MetaTFT y similares)
route('POST', '/api/tft/import', async (req, res) => {
  const { code } = await readBody(req, 4096);
  try {
    const r = await tft.decodeTeam(DATA_DIR, code, riot.plannerTable);
    const data = await tft.get(DATA_DIR).catch(() => null);
    const champs = (data && data.champions) || [];
    const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
    r.units = r.units.map(u => {
      if (!u.id) return { code: u.code, known: false };
      const c = champs.find(c => c.id === u.id) || champs.find(c => tft.coreId(c.id) === tft.coreId(u.id)) || (u.name && champs.find(c => norm(c.name) === norm(u.name)));
      return { id: c ? c.id : u.id, name: c ? c.name : u.name, code: u.code, known: !!c };
    });
    send(res, 200, r);
  } catch (e) { send(res, 400, { error: e.message }); }
});
route('POST', '/api/tft/export', async (req, res) => {
  const { ids } = await readBody(req, 8192);
  try {
    const data = await tft.get(DATA_DIR);
    const n = +((String(data.setName).match(/Set (\d+)/) || [])[1]) || 0;
    send(res, 200, { code: await tft.encodeTeam(DATA_DIR, (Array.isArray(ids) ? ids : []).map(String), n, riot.plannerTable) });
  } catch (e) { send(res, 400, { error: e.message }); }
});
route('GET', '/api/tft/rank', (req, res) => send(res, 200, { ...riot.state, debug: riot.debug, accountCfg: riot.account() }));
route('POST', '/api/tft/account', async (req, res) => {
  try { send(res, 200, riot.setAccount(await readBody(req, 1024))); } catch (e) { send(res, 400, { error: e.message }); }
});
route('POST', '/api/tft/learn', async (req, res) => {
  const b = await readBody(req, 8192);
  try { send(res, 200, tft.learn(DATA_DIR, String(b.set || ''), b.version === '01' ? '01' : '02', b.map)); } catch (e) { send(res, 400, { error: e.message }); }
});
route('GET', '/api/comps', (req, res) => send(res, 200, readJSON(path.join(DATA_DIR, 'comps.json'), [])));
route('PUT', '/api/comps', async (req, res, url) => {
  const list = await readBody(req, 2 * 1024 * 1024);
  if (!Array.isArray(list)) return send(res, 400, { error: 'Lista no válida' });
  writeJSON(path.join(DATA_DIR, 'comps.json'), list);
  broadcast('comps', { from: url.searchParams.get('c') || '' });
  send(res, 200, { ok: true });
});

// Claude
route('GET', '/api/claude', async (req, res) => {
  let status = null, statusError = null;
  try { status = await online.claudeStatus(); } catch (e) { statusError = e.message; }
  send(res, 200, { status, statusError, code: online.claudeCode() });
});

route('GET', '/api/weather', async (req, res, url) => send(res, 200, await online.weather(url.searchParams.get('city'))));
route('POST', '/api/speedtest', async (req, res) => send(res, 200, await online.speedTest()));

// Calendario
route('GET', '/api/calendar', (req, res) => send(res, 200, readJSON(F.calendar, [])));
route('POST', '/api/calendar', async (req, res) => {
  const b = await readBody(req);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '') || !String(b.title || '').trim()) return send(res, 400, { error: 'Falta fecha o título' });
  const list = readJSON(F.calendar, []);
  const ev = { id: uid(), date: b.date, time: /^\d{2}:\d{2}$/.test(b.time || '') ? b.time : '', title: String(b.title).trim().slice(0, 120) };
  list.push(ev);
  writeJSON(F.calendar, list);
  broadcast('calendar', {});
  send(res, 200, ev);
});
route('DELETE', /^\/api\/calendar\/(\w+)$/, (req, res, url, m) => {
  writeJSON(F.calendar, readJSON(F.calendar, []).filter(e => e.id !== m[1]));
  broadcast('calendar', {});
  send(res, 200, { ok: true });
});

// Posdata
route('GET', '/api/notes', (req, res) => send(res, 200, readJSON(F.notes, [])));
route('POST', '/api/notes', async (req, res) => {
  const b = await readBody(req);
  const text = String(b.text || '').trim();
  if (!text) return send(res, 400, { error: 'La nota está vacía' });
  const list = readJSON(F.notes, []);
  const note = { id: uid(), text: text.slice(0, 2000), from: String(b.from || '').slice(0, 40), created: new Date().toISOString(), done: false };
  list.unshift(note);
  writeJSON(F.notes, list);
  broadcast('notes', {}); offi.onNote();
  send(res, 200, note);
});
route('PATCH', /^\/api\/notes\/(\w+)$/, async (req, res, url, m) => {
  const b = await readBody(req);
  const list = readJSON(F.notes, []);
  const n = list.find(x => x.id === m[1]);
  if (!n) return send(res, 404, { error: 'No existe' });
  if (typeof b.done === 'boolean') n.done = b.done;
  writeJSON(F.notes, list);
  broadcast('notes', {});
  send(res, 200, n);
});
route('DELETE', /^\/api\/notes\/(\w+)$/, (req, res, url, m) => {
  writeJSON(F.notes, readJSON(F.notes, []).filter(n => n.id !== m[1]));
  broadcast('notes', {});
  send(res, 200, { ok: true });
});

// Fotos
route('GET', '/api/photos', (req, res, url) => {
  const folder = photoFolderFor(url.searchParams.get('w'), url.searchParams.get('display') || '');
  if (!fs.existsSync(folder)) return send(res, 404, { error: `No encuentro la carpeta ${folder}` });
  send(res, 200, { folder, count: listPhotos(folder).length });
});
route('GET', '/api/photo', (req, res, url) => {
  const list = listPhotos(photoFolderFor(url.searchParams.get('w'), url.searchParams.get('display') || ''));
  const i = parseInt(url.searchParams.get('i'), 10);
  if (!list.length || !(i >= 0)) return send(res, 404, { error: 'Sin fotos' });
  serveFile(res, list[i % list.length], 'private, max-age=3600');
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = typeof r.pattern === 'string' ? (r.pattern === p ? [p] : null) : p.match(r.pattern);
      if (!m) continue;
      if (r.localOnly && !isLocal(req)) return send(res, 403, { error: 'Solo desde el propio PC' });
      if (!r.open && !r.localOnly && !isAuthorized(req, url)) return send(res, 401, { error: 'No emparejado' });
      return await r.fn(req, res, url, m);
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'No existe' });
    if (req.method === 'GET') return serveStatic(res, p);
    send(res, 405, { error: 'Método no permitido' });
  } catch (e) {
    if (!res.headersSent) send(res, 500, { error: e.message || 'Error' });
  }
});

// ---------- arranque ----------
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  return out;
}

// ---------- reinicio automático al actualizar el código ----------
if (process.env.OFFDECK_LOOP) {
  let t = 0;
  const watch = dir => fs.watch(dir, (ev, name) => {
    if (!name || !/\.(js|ps1)$/.test(name)) return;
    clearTimeout(t);
    t = setTimeout(() => { console.log('  Código actualizado: reiniciando Off Deck…'); process.exit(75); }, 1500);
  });
  try { watch(__dirname); } catch {}
}

let listenTries = 0;
server.on('error', async e => {
  if (e.code === 'EADDRINUSE') {
    // ¿Hay otra copia abierta? Si es de otra versión, le pedimos que se cierre y ocupamos su sitio.
    if (listenTries === 0) {
      try {
        const info = await (await fetch(`http://127.0.0.1:${config.port}/api/info`, { signal: AbortSignal.timeout(2000) })).json();
        if (info.version !== VERSION) {
          console.log(`  Había otra versión abierta (${info.version}). La cierro…`);
          await fetch(`http://127.0.0.1:${config.port}/api/restart`, { method: 'POST', signal: AbortSignal.timeout(2000) }).catch(() => {});
        }
      } catch {}
    }
    if (++listenTries <= 12) return setTimeout(() => server.listen(config.port, '0.0.0.0'), 600);
    console.error(`\n  Off Deck ya está funcionando (el puerto ${config.port} está ocupado).`);
    console.error(`  Si es una versión antigua, usa "Detener Off Deck.bat" y vuelve a abrirlo.`);
    console.error(`  Para ver el PIN y las direcciones abre: http://localhost:${config.port}/pc.html\n`);
  } else console.error(e);
  process.exit(1);
});

server.on('listening', () => {
  console.log(`\n  ── Off Deck ${VERSION} ──────────────────────────`);
  console.log(`  En este PC:     http://localhost:${config.port}/pc.html`);
  for (const ip of lanAddresses()) console.log(`  En la tablet:   http://${ip}:${config.port}`);
  console.log(`  Por USB:        adb reverse tcp:${config.port} tcp:${config.port}  →  http://localhost:${config.port}`);
  console.log(`\n  PIN de emparejamiento: ${pin}\n`);
  console.log('  Deja esta ventana abierta mientras uses el panel.\n');
});
server.listen(config.port, '0.0.0.0');
