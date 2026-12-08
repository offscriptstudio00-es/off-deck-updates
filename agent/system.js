// Off Deck — datos y acciones del PC (Windows)
'use strict';
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');

const IS_WIN = process.platform === 'win32';
const sys = new EventEmitter();
sys.state = { stats: null, media: { active: false }, vol: null, mic: null, helper: 'iniciando' };

// ---------- CPU, RAM, disco (Node puro) ----------
let prevCpu = cpuTimes();
function cpuTimes() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) { for (const v of Object.values(c.times)) total += v; idle += c.times.idle; }
  return { idle, total };
}
let disk = null;
function readDisk() {
  try {
    const root = IS_WIN ? (process.env.SystemDrive || 'C:') + '\\' : '/';
    const s = fs.statfsSync(root);
    const total = s.blocks * s.bsize, free = s.bavail * s.bsize;
    disk = { total, used: total - free, label: IS_WIN ? root.slice(0, 2) : '/' };
  } catch { disk = null; }
}
readDisk();
setInterval(readDisk, 60000);

let net = { rx: null, tx: null }, gpu = null;
const cpuHistory = [];
setInterval(() => {
  const now = cpuTimes();
  const dt = now.total - prevCpu.total, di = now.idle - prevCpu.idle;
  prevCpu = now;
  const cpu = dt > 0 ? Math.round(100 * (1 - di / dt)) : 0;
  cpuHistory.push(cpu); if (cpuHistory.length > 40) cpuHistory.shift();
  const total = os.totalmem(), free = os.freemem();
  sys.state.stats = {
    cpu, cpuHistory: [...cpuHistory], cores: os.cpus().length, cpuName: (os.cpus()[0] || {}).model || '',
    ram: { total, used: total - free }, disk, gpu, net, uptime: os.uptime(),
  };
  sys.emit('stats', sys.state.stats);
}, 2000);

// ---------- ayudante de PowerShell (música, volumen, red, GPU, teclas) ----------
let helper = null, helperBuf = '', nextId = 1, restarts = 0;
const pending = new Map();

function startHelper() {
  if (!IS_WIN) { sys.state.helper = 'no disponible (solo Windows)'; return; }
  const script = path.join(__dirname, 'helper.ps1');
  helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
  });
  helper.stdout.setEncoding('utf8');
  helper.stdout.on('data', chunk => {
    helperBuf += chunk;
    let i;
    while ((i = helperBuf.indexOf('\n')) >= 0) {
      const line = helperBuf.slice(0, i).trim(); helperBuf = helperBuf.slice(i + 1);
      if (line) onHelperLine(line);
    }
  });
  helper.stderr.setEncoding('utf8');
  helper.stderr.on('data', d => console.error('  [ayudante]', d.trim().slice(0, 300)));
  helper.on('exit', code => {
    helper = null;
    for (const p of pending.values()) p.reject(new Error('El ayudante se ha cerrado'));
    pending.clear();
    sys.state.helper = 'reiniciando';
    if (restarts++ < 20) setTimeout(startHelper, Math.min(30000, 2000 * restarts));
    else { sys.state.helper = 'parado'; console.error('  El ayudante de Windows falla repetidamente; música y volumen no estarán disponibles.'); }
  });
}

function onHelperLine(line) {
  let m; try { m = JSON.parse(line); } catch { return; }
  switch (m.t) {
    case 'ready': sys.state.helper = 'ok'; restarts = 0; if (!m.media) sys.state.media = { active: false, unavailable: true }; break;
    case 'net': net = { rx: m.rx, tx: m.tx }; break;
    case 'gpu': gpu = m.usage; break;
    case 'media': sys.state.media = m; sys.emit('media', m); break;
    case 'vol': sys.state.vol = { level: m.level, muted: m.muted }; sys.emit('vol', sys.state.vol); break;
    case 'fg': sys.state.fg = { name: m.name }; sys.emit('fg', sys.state.fg); break;
    case 'mic': sys.state.mic = { available: m.available, muted: m.muted, level: m.level }; sys.emit('mic', sys.state.mic); break;
    case 'log': console.log('  [ayudante]', m.msg); break;
    case 'ok': case 'err': {
      const p = pending.get(m.id); if (!p) break;
      pending.delete(m.id);
      m.t === 'ok' ? p.resolve(m.data) : p.reject(new Error(m.msg || 'Error'));
      break;
    }
  }
}

sys.command = function (cmd, timeout = 6000) {
  return new Promise((resolve, reject) => {
    if (!helper) return reject(new Error(IS_WIN ? 'El ayudante de Windows no está listo' : 'Solo funciona en Windows'));
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Sin respuesta del PC')); }, timeout);
    pending.set(id, {
      resolve: d => { clearTimeout(timer); resolve(d); },
      reject: e => { clearTimeout(timer); reject(e); },
    });
    helper.stdin.write(JSON.stringify({ id, ...cmd }) + '\n');
  });
};

// ---------- teclas: "ctrl+shift+esc" → códigos de Windows ----------
const VK = {
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5B, windows: 0x5B,
  enter: 0x0D, esc: 0x1B, escape: 0x1B, tab: 0x09, space: 0x20, espacio: 0x20, backspace: 0x08,
  delete: 0x2E, supr: 0x2E, insert: 0x2D, home: 0x24, inicio: 0x24, end: 0x23, fin: 0x23,
  pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  arriba: 0x26, abajo: 0x28, izquierda: 0x25, derecha: 0x27, printscreen: 0x2C, impr: 0x2C,
  volup: 0xAF, voldown: 0xAE, mute: 0xAD, play: 0xB3, next: 0xB0, prev: 0xB1,
};
for (let i = 1; i <= 24; i++) VK['f' + i] = 0x6F + i;   // F13–F24 no existen en el teclado: ideales para Discord
sys.parseKeys = function (text) {
  const codes = [];
  for (const raw of String(text).toLowerCase().split('+').map(s => s.trim()).filter(Boolean)) {
    if (VK[raw] != null) codes.push(VK[raw]);
    else if (/^[a-z0-9]$/.test(raw)) codes.push(raw.toUpperCase().charCodeAt(0));
    else throw new Error(`Tecla desconocida: ${raw}`);
  }
  if (!codes.length || codes.length > 5) throw new Error('Atajo no válido');
  return codes;
};

// ---------- aplicaciones instaladas (menú Inicio) ----------
let appsCache = null, appsTime = 0;
sys.listApps = function () {
  if (!IS_WIN) return Promise.resolve([]);
  if (appsCache && Date.now() - appsTime < 10 * 60000) return Promise.resolve(appsCache);
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress'],
      { windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 20000 }, (err, stdout) => {
        if (err) return resolve(appsCache || []);
        try {
          let list = JSON.parse(stdout); if (!Array.isArray(list)) list = [list];
          appsCache = list.filter(a => a && a.Name && a.AppID)
            .map(a => ({ name: a.Name, id: a.AppID }))
            .sort((a, b) => a.name.localeCompare(b.name, 'es'));
          appsTime = Date.now();
          resolve(appsCache);
        } catch { resolve(appsCache || []); }
      });
  });
};

// ---------- abrir apps, archivos, carpetas y webs ----------
// Se usa explorer.exe (sin pasar por la consola) para evitar inyectar órdenes.
sys.open = function (action) {
  if (!IS_WIN) throw new Error('Solo funciona en Windows');
  let target;
  if (action.type === 'app') {
    if (!action.appId || /[\"<>|\r\n]/.test(action.appId)) throw new Error('App no válida');
    target = 'shell:AppsFolder\\' + action.appId;
    // Apps de escritorio (sin "!" en su id, como Discord): abrir su acceso directo del menú Inicio
    // es más fiable que shell:AppsFolder
    if (!action.appId.includes('!')) {
      const lnk = findShortcut(action.appName);
      if (lnk) target = lnk;
    }
  } else if (action.type === 'url') {
    if (!/^https?:\/\//i.test(action.url || '')) throw new Error('La web debe empezar por http:// o https://');
    target = action.url;
  } else if (action.type === 'path') {
    if (!action.path || !fs.existsSync(action.path)) throw new Error('No encuentro ese archivo o carpeta');
    target = action.path;
  } else throw new Error('Tipo de acción desconocido');
  console.log('  Abriendo:', target);
  const p = spawn('explorer.exe', [target], { detached: true, stdio: 'ignore', windowsHide: false });
  p.on('error', e => console.error('  No se pudo abrir', target, e.message));
  p.unref();
};

// Busca "Nombre.lnk" en las carpetas del menú Inicio (del usuario y de todos)
let lnkCache = null, lnkTime = 0;
function findShortcut(name) {
  if (!name) return null;
  if (!lnkCache || Date.now() - lnkTime > 10 * 60000) {
    lnkCache = new Map();
    const roots = [
      path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
      path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    ];
    for (const root of roots) (function walk(dir, depth) {
      if (depth > 3) return;
      let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full, depth + 1);
        else if (/\.lnk$/i.test(e.name)) {
          const key = e.name.slice(0, -4).toLowerCase();
          if (!lnkCache.has(key)) lnkCache.set(key, full);
        }
      }
    })(root, 0);
    lnkTime = Date.now();
  }
  return lnkCache.get(String(name).toLowerCase()) || null;
}

// ---------- volumen: solo una orden en marcha; si llegan varias, se aplica la última ----------
let volBusy = false, volNext = null;
sys.setVolume = function (level) {
  volNext = Math.max(0, Math.min(1, level));
  if (sys.state.vol) sys.state.vol = { ...sys.state.vol, level: volNext, muted: false };
  if (volBusy) return Promise.resolve();
  volBusy = true;
  return (async () => {
    try {
      while (volNext != null) {
        const v = volNext; volNext = null;
        await sys.command({ cmd: 'vol', level: v });
      }
    } finally { volBusy = false; }
  })();
};

// ---------- iconos de apps (se guardan en data/icons) ----------
const crypto = require('crypto');
const iconJobs = new Map();
sys.appIcon = function (target, dir) {
  const file = path.join(dir, crypto.createHash('sha1').update(target).digest('hex').slice(0, 16) + '.png');
  if (fs.existsSync(file)) return Promise.resolve(file);
  if (iconJobs.has(file)) return iconJobs.get(file);
  const job = (async () => {
    const parsing = /^[a-z]:\\|^\\\\/i.test(target) ? target : 'shell:AppsFolder\\' + target;
    const b64 = await sys.command({ cmd: 'icon', path: parsing, size: 128 }, 15000);
    if (!b64) throw new Error('Sin icono');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, Buffer.from(b64, 'base64'));
    return file;
  })().finally(() => iconJobs.delete(file));
  iconJobs.set(file, job);
  return job;
};

// ---------- portapapeles ----------
sys.clipboardSet = text => sys.command({ cmd: 'clipset', text: String(text).slice(0, 100000) });
sys.clipboardGet = () => sys.command({ cmd: 'clipget' }).then(t => t || '');

// ---------- acciones de sistema ----------
sys.system = function (op) {
  if (!IS_WIN) throw new Error('Solo funciona en Windows');
  const run = (cmd, args) => { const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }); p.on('error', () => {}); p.unref(); };
  switch (op) {
    case 'lock': return run('rundll32.exe', ['user32.dll,LockWorkStation']);
    case 'sleep': return run('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']);
    case 'shutdown': return run('shutdown.exe', ['/s', '/t', '5']);
    case 'restart': return run('shutdown.exe', ['/r', '/t', '5']);
    default: throw new Error('Acción de sistema desconocida');
  }
};

// ---------- órdenes "última gana" (brillo y volúmenes por app): nunca se acumulan ----------
const latestJobs = new Map();
sys.latest = function (key, makeCmd) {
  let j = latestJobs.get(key);
  if (!j) { j = { busy: false, next: null }; latestJobs.set(key, j); }
  j.next = makeCmd;
  if (j.busy) return Promise.resolve();
  j.busy = true;
  return (async () => {
    try { while (j.next) { const c = j.next; j.next = null; await sys.command(c(), 10000); } }
    finally { j.busy = false; }
  })();
};

// ---------- temperaturas ----------
// 1) LibreHardwareMonitor con su "Remote Web Server" (CPU y GPU, cualquier marca)
// 2) nvidia-smi para gráficas NVIDIA (sin instalar nada)
// Windows no da la temperatura de la CPU sin un programa con permisos de administrador.
sys.state.temps = { cpu: null, gpu: null, source: '', max: { cpu: null, gpu: null } };
function parseLhm(root) {
  let cpu = null, gpu = null, cpuCores = [];
  const seen = [];
  const ex = { cpuMhz: [], gpuMhz: null, gpuLoad: null, vram: null, fan: null, cpuW: null, gpuW: null };
  (function walk(n, hw) {
    const img = String(n.ImageURL || '').toLowerCase(), text = String(n.Text || '');
    // Qué componente es: por su identificador (/gpu-amd/0, /amdcpu/0…), por el nombre o, en último caso, por el icono
    if (n.Children && n.Children.length) {
      const hid = String(n.HardwareId || n.Id || '').toLowerCase();
      if (/^\/gpu/.test(hid) || /geforce|radeon|nvidia|\barc\b|rtx|gtx|iris|uhd graphics|graphics/i.test(text) || /nvidia|ati\.png|gpu/.test(img)) hw = 'gpu';
      else if (/^\/(amdcpu|intelcpu|cpu)/.test(hid) || /ryzen|threadripper|core\(tm\)|intel core|core i\d|processor|xeon|athlon|pentium|celeron/i.test(text) || /cpu\.png/.test(img)) hw = 'cpu';
      else if (/intel\.png|amd\.png/.test(img) && !hw) hw = 'cpu';
    }
    const sidHw = String(n.SensorId || '');
    if (/^\/gpu/.test(sidHw)) hw = 'gpu'; else if (/^\/(amdcpu|intelcpu)/.test(sidHw)) hw = 'cpu';
    const isTemp = /\/temperature\//.test(n.SensorId || '') || (/°C/.test(String(n.Value || '')) && !(n.Children && n.Children.length));
    if (isTemp) {
      const v = parseFloat(String(n.Value).replace(',', '.'));
      if (Number.isFinite(v) && v > 0 && v < 130) {
        if (seen.length < 30) seen.push(`${hw || '?'}: ${text} ${Math.round(v)}°`);
        if (hw === 'cpu') { if (/package|tctl/i.test(text)) cpu = v; else if (/core|ccd|tdie/i.test(text)) cpuCores.push(v); }
        if (hw === 'gpu' && (gpu == null || /core|gpu$/i.test(text))) { if (/hot ?spot|memory/i.test(text) && gpu != null) {} else gpu = v; }
      }
    }
    // Extras para las máscaras: frecuencias, carga de la gráfica, VRAM, ventilador y consumo
    const sid = String(n.SensorId || ''), val = parseFloat(String(n.Value || '').replace(',', '.'));
    if (!(n.Children && n.Children.length) && Number.isFinite(val)) {
      if (/\/clock\//.test(sid) || / MHz$/.test(String(n.Value))) { if (hw === 'cpu' && /core #?\d/i.test(text)) ex.cpuMhz.push(val); if (hw === 'gpu' && /core/i.test(text)) ex.gpuMhz = val; }
      else if (/\/load\//.test(sid) || / %$/.test(String(n.Value))) { if (hw === 'gpu' && /^gpu core$/i.test(text)) ex.gpuLoad = val; if (hw === 'gpu' && /memory$/i.test(text) && !/controller/i.test(text)) ex.vram = val; }
      else if (/\/fan\//.test(sid) || / RPM$/.test(String(n.Value))) { if (val > 0 && ex.fan == null) ex.fan = val; }
      else if (/\/power\//.test(sid) || / W$/.test(String(n.Value))) { if (hw === 'cpu' && /package/i.test(text)) ex.cpuW = val; if (hw === 'gpu' && /package|gpu power|board/i.test(text) && ex.gpuW == null) ex.gpuW = val; }
    }
    for (const c of n.Children || []) walk(c, hw);
  })(root, '');
  if (cpu == null && cpuCores.length) cpu = Math.max(...cpuCores);
  const extra = { ...ex, cpuMhz: ex.cpuMhz.length ? Math.round(ex.cpuMhz.reduce((a, b) => a + b, 0) / ex.cpuMhz.length) : null };
  for (const k of Object.keys(extra)) if (typeof extra[k] === 'number') extra[k] = Math.round(extra[k]);
  return { cpu, gpu, extra, sensors: seen };
}
async function readTemps() {
  let t = { cpu: null, gpu: null, source: '' };
  try {
    const r = await fetch('http://127.0.0.1:8085/data.json', { signal: AbortSignal.timeout(1500) });
    if (r.ok) { t = { ...parseLhm(await r.json()), source: 'LibreHardwareMonitor' }; }
  } catch {}
  if ((t.gpu == null || !t.extra || t.extra.gpuLoad == null) && IS_WIN && nvidiaOk !== false) {
    const nv = await new Promise(res => execFile('nvidia-smi', ['--query-gpu=temperature.gpu,utilization.gpu,clocks.gr,memory.used,memory.total,power.draw,fan.speed', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 4000 }, (err, out) => {
      if (err) { nvidiaOk = false; return res(null); }
      nvidiaOk = true; res(String(out).split('\n')[0].split(',').map(x => parseFloat(x)));
    }));
    if (nv) {
      const [temp, load, mhz, mu, mt, w] = nv;
      if (t.gpu == null && Number.isFinite(temp)) t.gpu = temp;
      t.extra = t.extra || { cpuMhz: null, gpuMhz: null, gpuLoad: null, vram: null, fan: null, cpuW: null, gpuW: null };
      if (t.extra.gpuLoad == null && Number.isFinite(load)) t.extra.gpuLoad = Math.round(load);
      if (t.extra.gpuMhz == null && Number.isFinite(mhz)) t.extra.gpuMhz = Math.round(mhz);
      if (t.extra.vram == null && mt > 0) t.extra.vram = Math.round(100 * mu / mt);
      if (t.extra.gpuW == null && Number.isFinite(w)) t.extra.gpuW = Math.round(w);
      if (!t.source) t.source = 'NVIDIA';
    }
  }
  const max = sys.state.temps.max;
  const day = new Date().toDateString();
  if (max.day !== day) { max.day = day; max.cpu = null; max.gpu = null; }
  if (t.cpu != null) max.cpu = Math.max(max.cpu || 0, t.cpu);
  if (t.gpu != null) max.gpu = Math.max(max.gpu || 0, t.gpu);
  sys.state.temps = { ...t, cpu: t.cpu == null ? null : Math.round(t.cpu), gpu: t.gpu == null ? null : Math.round(t.gpu), max };
  sys.emit('temps', sys.state.temps);
}
let nvidiaOk = null;
setInterval(() => { readTemps().catch(() => {}); }, 5000);
setTimeout(() => readTemps().catch(() => {}), 1500);
setInterval(() => { if (nvidiaOk === false) nvidiaOk = null; }, 10 * 60000);   // vuelve a probar de vez en cuando

startHelper();
module.exports = sys;
