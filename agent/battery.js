'use strict';
// Batería de los periféricos:
//  - Bluetooth (auriculares, ratones, teclados, mandos…): la propiedad de batería que Windows
//    guarda para cada dispositivo Bluetooth (la misma que se ve en Configuración → Bluetooth).
//  - Logitech G HUB: su servidor local (ws://localhost:9010) da la batería de ratones,
//    teclados y cascos inalámbricos de Logitech (Lightspeed, no solo Bluetooth).
const { execFile } = require('child_process');
const http = require('http');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const IS_WIN = process.platform === 'win32';
const bat = new EventEmitter();
bat.state = { devices: [], at: 0, sources: { bt: null, ghub: null } };

const bt = new Map();    // id → dispositivo (Bluetooth)
const gh = new Map();    // id → dispositivo (G HUB)

function kindOf(name, type) {
  const t = String(type || '').toLowerCase(), n = String(name || '').toLowerCase();
  if (/mouse/.test(t) || /mouse|rat[oó]n|mx master|mx anywhere|g ?pro|g30[45]|g50[2-9]|g70[03]|viper|deathadder|basilisk|aerox|rival|pulsar|zowie/.test(n)) return 'mouse';
  if (/keyboard/.test(t) || /keyboard|teclado|keys|k[0-9]{3}|g91[05]|apex|huntsman|blackwidow/.test(n)) return 'keyboard';
  if (/headset|headphone|speaker/.test(t) || /headset|headphone|auricular|cascos|buds|airpods|wh-|wf-|jbl|arctis|cloud|g[0-9]{3}x? ?lightspeed|g733|g935|g535|astro|kraken|barracuda|bose|sony|beats|soundcore|freebuds/.test(n)) return 'headset';
  if (/controller|gamepad/.test(t) || /controller|mando|xbox|dualsense|dualshock|gamepad|8bitdo|joy-con|pro controller/.test(n)) return 'gamepad';
  if (/watch|reloj|band/.test(n)) return 'watch';
  return 'other';
}

function publish() {
  const list = [...gh.values(), ...bt.values()];
  // si el mismo aparato sale por G HUB y por Bluetooth, nos quedamos con G HUB
  const seen = new Set(), out = [];
  for (const d of list) { const k = d.name.toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(d); }
  out.sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101));
  bat.state = { ...bat.state, devices: out, at: Date.now() };
  bat.emit('change', bat.state);
  checkLow(out);
}

// Avisa una sola vez cuando un aparato baja del 20 % (y otra vez al 10 %)
const warned = new Map();
function checkLow(list) {
  for (const d of list) {
    if (d.pct == null) continue;
    if (d.charging || d.pct > 25) { warned.delete(d.id); continue; }
    const lvl = d.pct <= 10 ? 10 : d.pct <= 20 ? 20 : 0;
    if (!lvl || (warned.get(d.id) || 100) <= lvl) continue;
    warned.set(d.id, lvl);
    bat.emit('low', d);
  }
}

// ---------------- Bluetooth (PowerShell) ----------------
const BT_PS = `$ErrorActionPreference='SilentlyContinue'
$k='{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2'
$out=@()
Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match '^(BTHENUM|BTHLE|BTHLEDEVICE)\\\\' } | ForEach-Object {
  $p = Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName $k
  if ($p -and $p.Data -ne $null -and "$($p.Data)" -ne '') {
    $out += [pscustomobject]@{ n = $_.FriendlyName; id = $_.InstanceId; pct = [int]$p.Data; st = "$($_.Status)" }
  }
}
ConvertTo-Json -Compress -InputObject @($out)`;

function pollBt() {
  if (!IS_WIN) return;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', BT_PS], { windowsHide: true, timeout: 45000, maxBuffer: 1024 * 1024 }, (err, out) => {
    if (err) { bat.state.sources.bt = 'error'; return; }
    let rows = []; try { rows = JSON.parse(String(out).trim() || '[]'); } catch {}
    if (!Array.isArray(rows)) rows = [rows];
    // un mismo aparato puede tener varios nodos (uno por servicio): se agrupa por nombre
    const byName = new Map();
    for (const r of rows) {
      if (!r || !r.n || !(r.pct >= 0 && r.pct <= 100)) continue;
      const name = String(r.n).replace(/\s*(Hands-Free|Avrcp Transport|Stereo|LE)\s*(AG)?\s*$/i, '').trim() || r.n;
      const cur = byName.get(name.toLowerCase());
      if (!cur || r.pct > cur.pct) byName.set(name.toLowerCase(), { id: 'bt:' + name.toLowerCase(), name, pct: r.pct, charging: false, src: 'Bluetooth', kind: kindOf(name) });
    }
    bt.clear(); for (const [k, v] of byName) bt.set(k, v);
    bat.state.sources.bt = 'ok';
    publish();
  });
}

// ---------------- Logitech G HUB (WebSocket local) ----------------
// Cliente WebSocket mínimo (solo texto), para no añadir dependencias.
function wsConnect({ host, port, path, headers }, onText, onOpen, onClose) {
  const key = crypto.randomBytes(16).toString('base64');
  let sock = null, buf = Buffer.alloc(0), frag = [], closed = false;
  const done = () => { if (closed) return; closed = true; try { sock && sock.destroy(); } catch {} onClose(); };
  const req = http.request({ host, port, path, timeout: 5000, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13', ...headers } });
  req.on('upgrade', (res, s, head) => {
    sock = s; s.setNoDelay(true);
    s.on('data', d => { buf = Buffer.concat([buf, d]); parse(); });
    s.on('close', done); s.on('error', done);
    if (head && head.length) { buf = Buffer.concat([buf, head]); parse(); }
    onOpen(api);
  });
  req.on('response', () => done());
  req.on('timeout', () => { req.destroy(); done(); });
  req.on('error', done);
  req.end();
  function frame(op, payload) {
    const p = Buffer.from(payload), mask = crypto.randomBytes(4);
    let h;
    if (p.length < 126) { h = Buffer.alloc(2); h[1] = 0x80 | p.length; }
    else if (p.length < 65536) { h = Buffer.alloc(4); h[1] = 0x80 | 126; h.writeUInt16BE(p.length, 2); }
    else { h = Buffer.alloc(10); h[1] = 0x80 | 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
    h[0] = 0x80 | op;
    for (let i = 0; i < p.length; i++) p[i] ^= mask[i & 3];
    return Buffer.concat([h, mask, p]);
  }
  function parse() {
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const mk = masked ? buf.slice(off, off + 4) : null; if (masked) off += 4;
      if (buf.length < off + len) return;
      const data = Buffer.from(buf.slice(off, off + len)); buf = buf.slice(off + len);
      if (mk) for (let i = 0; i < data.length; i++) data[i] ^= mk[i & 3];
      if (op === 8) return done();
      if (op === 9) { try { sock.write(frame(0xA, data)); } catch {} continue; }
      if (op === 1 || op === 0) { frag.push(data); if (fin) { const t = Buffer.concat(frag).toString('utf8'); frag = []; try { onText(t); } catch {} } }
    }
  }
  const api = { send: t => { try { sock.write(frame(1, t)); } catch {} }, close: done };
  return api;
}

let ghub = null, ghubNames = new Map(), ghubTypes = new Map();
function ghubConnect() {
  if (!IS_WIN || ghub) return;
  ghub = wsConnect({ host: '127.0.0.1', port: 9010, path: '/', headers: { Origin: 'file://', 'Sec-WebSocket-Protocol': 'json', Pragma: 'no-cache', 'Cache-Control': 'no-cache' } },
    text => onGhub(JSON.parse(text)),
    api => {
      bat.state.sources.ghub = 'ok';
      const msg = (verb, path) => api.send(JSON.stringify({ msgId: '', verb, path }));
      msg('SUBSCRIBE', '/devices/state/changed');
      msg('SUBSCRIBE', '/battery/state/changed');
      msg('GET', '/devices/list');
      ghub.msg = msg;
    },
    () => { ghub = null; if (bat.state.sources.ghub === 'ok') { gh.clear(); publish(); } bat.state.sources.ghub = 'off'; });
}
function onGhub(m) {
  if (!m || !m.path) return;
  const p = m.payload || {};
  if (m.path === '/devices/list') {
    for (const d of p.deviceInfos || []) {
      if (!d || !d.id) continue;
      ghubNames.set(d.id, d.displayName || d.extendedDisplayName || d.id); ghubTypes.set(d.id, d.deviceType || '');
      if (!d.capabilities || d.capabilities.hasBatteryStatus !== false) ghub.msg('GET', `/battery/${d.id}/state`);
    }
    return;
  }
  if (m.path === '/devices/state/changed') { ghub.msg('GET', '/devices/list'); return; }
  const mm = m.path.match(/^\/battery\/([^/]+)\/state$/);
  if (mm || m.path === '/battery/state/changed') {
    const id = p.deviceId || (mm && mm[1]); if (!id || p.percentage == null) return;
    const name = ghubNames.get(id) || p.displayName || 'Logitech';
    gh.set(id, { id: 'gh:' + id, name, pct: Math.round(+p.percentage), charging: !!p.charging, src: 'Logitech G HUB', kind: kindOf(name, ghubTypes.get(id)) });
    publish();
  }
}

bat.start = () => {
  if (!IS_WIN) return;
  setTimeout(pollBt, 6000);
  setInterval(pollBt, 120000).unref();
  ghubConnect();
  setInterval(ghubConnect, 60000).unref();
};
bat.refresh = () => { pollBt(); if (ghub && ghub.msg) ghub.msg('GET', '/devices/list'); else ghubConnect(); };
bat._kindOf = kindOf;

module.exports = bat;
