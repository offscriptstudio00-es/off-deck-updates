// Off Deck — OFFI 2.0: necesidades, ánimo, experiencia y reacciones a lo que pasa en el PC.
// El estado vive en el PC (offi-state.json), así la tablet, las pantallas y el escritorio ven la misma mascota.
'use strict';
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const offi = new EventEmitter();
const clamp = v => Math.max(0, Math.min(100, Math.round(v * 10) / 10));
const STAGES = [
  { level: 1, name: 'Bebé', xp: 0 },
  { level: 2, name: 'Explorador', xp: 120 },
  { level: 3, name: 'Compañero', xp: 400 },
  { level: 4, name: 'Veterano', xp: 1000 },
  { level: 5, name: 'Leyenda', xp: 2500 },
];

let file = null;
let s = null;
let lastMedia = { key: '', playing: false };
let hotSince = 0, lastHotSay = 0, lastNeedSay = 0, lastMusicSay = 0;

function defaults() {
  const now = Date.now();
  return { name: 'OFFI', hunger: 80, energy: 80, fun: 70, xp: 0, born: now, last: now, sleeping: false, fed: 0, pets: 0, plays: 0 };
}
function load(dataDir) {
  file = path.join(dataDir, 'offi-state.json');
  try { s = { ...defaults(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { s = defaults(); }
  catchUp();
}
function save() { try { fs.writeFileSync(file, JSON.stringify(s, null, 2)); } catch {} }

function stageOf(xp) { let st = STAGES[0]; for (const x of STAGES) if (xp >= x.xp) st = x; return st; }
function mood() {
  if (s.sleeping) return 'sleep';
  const low = Math.min(s.hunger, s.energy, s.fun);
  if (s.hunger < 20) return 'hungry';
  if (s.energy < 15) return 'tired';
  if (s.fun < 20) return 'bored';
  if (low > 65) return 'happy';
  return 'ok';
}
function publicState() {
  const st = stageOf(s.xp), next = STAGES.find(x => x.xp > s.xp);
  return {
    name: s.name, hunger: s.hunger, energy: s.energy, fun: s.fun, xp: Math.round(s.xp),
    level: st.level, stage: st.name, nextXp: next ? next.xp : null, prevXp: st.xp,
    sleeping: s.sleeping, mood: mood(), days: Math.floor((Date.now() - s.born) / 86400000),
  };
}
function emitState() { offi.emit('state', publicState()); }
function react(type, msg, anim) { offi.emit('react', { type, msg, anim: anim || 'happy', t: Date.now() }); }
function gainXp(n) {
  const before = stageOf(s.xp).level;
  s.xp += n;
  const after = stageOf(s.xp);
  if (after.level > before) react('evolve', `¡He evolucionado! Ahora soy ${after.name}`, 'dance');
}

// Paso del tiempo: por minuto. Despierto gasta; dormido recupera energía.
function tick(minutes) {
  if (minutes <= 0) return;
  s.hunger = clamp(s.hunger - minutes * 0.14);          // ~12 h de lleno a vacío
  if (s.sleeping) {
    s.energy = clamp(s.energy + minutes * 0.5);
    s.fun = clamp(s.fun - minutes * 0.03);
    if (s.energy >= 100) { s.sleeping = false; react('wake', '¡Buenos días! Ya he descansado', 'happy'); }
  } else {
    s.energy = clamp(s.energy - minutes * 0.1);
    s.fun = clamp(s.fun - minutes * 0.12);
    if (Math.min(s.hunger, s.energy, s.fun) > 50) gainXp(minutes * 0.2);   // estar bien cuidado da experiencia
    if (s.energy <= 5) { s.sleeping = true; react('sleep', 'No puedo más… Zzz', 'sleep'); }
  }
}
function catchUp() {
  const now = Date.now();
  // Si el PC estuvo apagado, como mucho cuenta 8 horas y nunca baja de 15: la mascota no "muere"
  const minutes = Math.min(8 * 60, (now - s.last) / 60000);
  tick(minutes);
  s.hunger = Math.max(s.hunger, 15); s.fun = Math.max(s.fun, 15);
  s.last = now;
}
setInterval(() => {
  if (!s) return;
  const now = Date.now();
  tick((now - s.last) / 60000);
  s.last = now;
  const m = mood();
  if (now - lastNeedSay > 45 * 60000) {
    const say = { hungry: '¿Me das algo de comer? 🍪', tired: 'Tengo sueño…', bored: '¿Jugamos un rato? ⚽' }[m];
    if (say) { lastNeedSay = now; react('need', say, m === 'tired' ? 'sleep' : 'sad'); }
  }
  save(); emitState();
}, 60000).unref();

// Acciones desde la tablet o el escritorio
const ACTIONS = {
  pet:   () => { s.fun = clamp(s.fun + 6); s.pets++; gainXp(2); return ['¡Qué gustito!', 'happy']; },
  feed:  () => {
    if (s.hunger > 95) return ['Estoy llenísimo', 'ok'];
    s.hunger = clamp(s.hunger + 30); s.fed++; gainXp(5); return ['¡Ñam! Gracias 🍪', 'eat'];
  },
  play:  () => {
    if (s.sleeping) return ['Zzz… luego jugamos', 'sleep'];
    if (s.energy < 10) return ['Estoy agotado…', 'sleep'];
    s.fun = clamp(s.fun + 25); s.energy = clamp(s.energy - 8); s.plays++; gainXp(8); return ['¡Otra vez, otra vez!', 'dance'];
  },
  sleep: () => { s.sleeping = !s.sleeping; return s.sleeping ? ['Buenas noches… Zzz', 'sleep'] : ['¡Ya estoy despierto!', 'happy']; },
  rename: name => { s.name = String(name || 'OFFI').trim().slice(0, 16) || 'OFFI'; return [`¡Me encanta llamarme ${s.name}!`, 'happy']; },
};
offi.act = function (action, arg) {
  const fn = ACTIONS[action];
  if (!fn) throw new Error('Acción no válida');
  if (action !== 'sleep' && action !== 'rename' && s.sleeping && action !== 'feed') s.sleeping = false;
  const [msg, anim] = fn(arg);
  save(); emitState(); react(action, msg, anim);
  return publicState();
};
offi.state = () => publicState();
offi.load = load;

// ---------- reacciones al PC ----------
offi.onMedia = function (m) {
  if (!s || s.sleeping) return;
  const playing = !!(m && m.active && m.status === 'Playing');
  const key = m && m.active ? `${m.title}|${m.artist}` : '';
  // Solo comenta cuando cambia la canción (no al pausar/reanudar) y como mucho cada 3 minutos
  if (playing && key !== lastMedia.key && Date.now() - lastMusicSay > 3 * 60000) {
    lastMusicSay = Date.now();
    const src = /spotify/i.test(m.app || '') ? 'spotify' : /chrome|edge|firefox|opera|brave|youtube/i.test(m.app || '') ? 'youtube' : 'other';
    const msg = `♪ ${String(m.title || 'Temazo').slice(0, 28)}`;
    s.fun = clamp(s.fun + 2);
    react('music', msg, 'groove');
    offi.emit('music', { source: src });
  }
  lastMedia = { key, playing };
};
offi.onStats = function (st) {
  if (!s || !st) return;
  const now = Date.now();
  if (st.cpu >= 85) { hotSince = hotSince || now; } else hotSince = 0;
  if (hotSince && now - hotSince > 20000 && now - lastHotSay > 10 * 60000) {
    lastHotSay = now; react('hot', `¡Uf! La CPU va al ${st.cpu}% 🥵`, 'sweat');
  }
};
let lastTempSay = 0;
offi.onTemps = function (t) {
  if (!s || !t) return;
  const hot = Math.max(t.cpu || 0, t.gpu || 0);
  if (hot >= 88 && Date.now() - lastTempSay > 15 * 60000) { lastTempSay = Date.now(); react('hot', `¡Qué calor! ${t.gpu >= t.cpu ? 'La gráfica' : 'La CPU'} está a ${hot} °C 🥵`, 'sweat'); }
};
offi.onFocus = function (d) {
  if (!s) return;
  if (d.phase === 'focus') { gainXp(10); s.fun = clamp(s.fun + 5); save(); emitState(); react('focus', d.long ? `¡${d.today} min hoy! Toca descanso largo ☕` : `¡Bloque hecho! Llevas ${d.today} min hoy ☕`, 'happy'); }
  else react('focus', '¡A por el siguiente bloque! 💪', 'happy');
};
offi.onTftGame = function (g) {
  if (!s || !g) return;
  const p = g.placement, lp = g.lpDelta != null ? ` (${g.lpDelta > 0 ? '+' : ''}${g.lpDelta} LP)` : '';
  if (p === 1) { gainXp(25); s.fun = clamp(s.fun + 20); react('tft', `¡TOP 1! 👑 Eres una máquina${lp}`, 'dance'); }
  else if (p && p <= 4) { gainXp(10); s.fun = clamp(s.fun + 8); react('tft', `Top ${p}, ¡buen trabajo!${lp}`, 'happy'); }
  else if (p) { s.fun = clamp(s.fun - 5); react('tft', `${p}º… la próxima sale mejor 💪${lp}`, 'sad'); }
  else if (g.lpDelta != null) react('tft', g.lpDelta >= 0 ? `+${g.lpDelta} LP 🎉` : `${g.lpDelta} LP… ánimo`, g.lpDelta >= 0 ? 'happy' : 'sad');
  save(); emitState();
};
let lastChatSay = 0;
offi.onChat = function (c) { if (!s || !c || s.sleeping || Date.now() - lastChatSay < 60000) return; lastChatSay = Date.now(); react('chat', `💬 ${String(c.name).slice(0, 20)} te ha escrito en Hoi`, 'happy'); };
offi.say = function (text) { if (s) react('auto', String(text).slice(0, 80), 'happy'); };
offi.onNote = function () { if (s && !s.sleeping) react('note', '¡Nota nueva en Posdata! 📝', 'happy'); };
offi.onPaired = function (name) { if (s) react('paired', `¡Hola, ${String(name).slice(0, 20)}!`, 'dance'); };

module.exports = offi;
