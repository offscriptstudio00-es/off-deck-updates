// Off Deck — automatizaciones: "cuando pase X, haz Y".
// El agente vigila los disparadores (hora, apps, música, temperaturas, Pomodoro, TFT, notificaciones…)
// y ejecuta los mismos pasos que las macros. Lo que es de pantalla (página, tema, reposo) se lo manda a los paneles.
'use strict';
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const auto = new EventEmitter();
let file = null, rules = [], run = null, lastFired = new Map(), lastMinute = '';
auto.state = { theme: null };   // tema puesto por una automatización (hasta que otra lo cambie)

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\.exe$/, '').replace(/[^a-z0-9]/g, '');
function save() { try { fs.writeFileSync(file, JSON.stringify(rules, null, 2)); } catch {} }
auto.list = () => rules;
auto.set = list => {
  if (!Array.isArray(list)) throw new Error('Lista no válida');
  rules = list.slice(0, 60).map(r => ({
    id: String(r.id || Date.now() + Math.random()).slice(0, 40), name: String(r.name || 'Automatización').slice(0, 60), on: r.on !== false,
    trigger: typeof r.trigger === 'object' && r.trigger ? r.trigger : { type: 'time', at: '09:00' },
    days: Array.isArray(r.days) ? r.days.filter(d => d >= 0 && d <= 6) : [],
    actions: Array.isArray(r.actions) ? r.actions.slice(0, 20) : [],
  }));
  save(); auto.emit('rules', rules);
  return rules;
};

// Pasos que hace el panel (no el PC)
const CLIENT = new Set(['page', 'theme', 'rest', 'say', 'notify']);
async function fire(rule, info = '') {
  const key = rule.id, now = Date.now();
  if (now - (lastFired.get(key) || 0) < 20000) return;          // evita repeticiones en ráfaga
  if (rule.days && rule.days.length && !rule.days.includes(new Date().getDay())) return;
  lastFired.set(key, now);
  const client = {};
  for (const a of rule.actions) {
    try {
      if (a.type === 'theme') { auto.state.theme = a.theme || null; client.theme = a.theme; }
      else if (a.type === 'page') client.page = a.page;
      else if (a.type === 'rest') client.rest = true;
      else if (a.type === 'notify') client.toast = String(a.text || rule.name).slice(0, 120);
      else if (a.type === 'say') auto.emit('say', String(a.text || rule.name).slice(0, 80));
      else if (a.type === 'brightness') await run({ type: 'brightness', level: a.level });
      else if (!CLIENT.has(a.type)) { const r = await run(a); if (r && r.page) client.page = r.page; }
    } catch (e) { client.toast = `⚠ ${rule.name}: ${e.message}`; }
  }
  auto.emit('fired', { id: rule.id, name: rule.name, info, ...client, t: now });
}
function check(type, test, info) {
  for (const r of rules) if (r.on && r.trigger && r.trigger.type === type && test(r.trigger)) fire(r, info);
}

// ---------- disparadores ----------
let prevFg = '', hot = new Map(), musicWas = false, musicSrc = '';
auto.onFg = name => {
  const n = norm(name); if (!n || n === norm(prevFg)) return;
  const was = norm(prevFg); prevFg = name;
  check('app-open', t => { const a = norm(t.app); return a.length >= 3 && (n.includes(a) || a.includes(n)); }, name);
  if (was) check('app-close', t => { const a = norm(t.app); return a.length >= 3 && (was.includes(a) || a.includes(was)) && !(n.includes(a) || a.includes(n)); }, was);
};
auto.onMedia = m => {
  const playing = !!(m && m.active && m.status === 'Playing');
  const a = String((m && m.app) || '').toLowerCase();
  const src = a.includes('spotify') ? 'spotify' : /chrome|msedge|edge|firefox|opera|brave|vivaldi/.test(a) ? 'youtube' : 'other';
  if (playing && (!musicWas || src !== musicSrc)) check('music-start', t => !t.source || t.source === 'any' || t.source === src, src);
  if (!playing && musicWas) check('music-stop', () => true);
  musicWas = playing; if (playing) musicSrc = src;
};
function overFor(key, value, limit, secs) {
  const now = Date.now();
  if (value == null || value < limit) { hot.delete(key); return false; }
  if (!hot.has(key)) hot.set(key, now);
  return now - hot.get(key) >= secs * 1000;
}
auto.onTemps = t => {
  for (const r of rules) if (r.on && r.trigger.type === 'temp-high') {
    const v = r.trigger.what === 'gpu' ? t.gpu : r.trigger.what === 'cpu' ? t.cpu : Math.max(t.cpu || 0, t.gpu || 0);
    if (overFor(r.id, v, +r.trigger.limit || 85, 15)) fire(r, `${v} °C`);
  }
};
auto.onStats = s => {
  for (const r of rules) if (r.on && r.trigger.type === 'cpu-high' && overFor(r.id, s.cpu, +r.trigger.limit || 90, +r.trigger.secs || 30)) fire(r, `${s.cpu}%`);
};
auto.onFocus = d => { if (d && d.phase === 'focus') check('focus-done', () => true); };
auto.onTftGame = g => check('tft-game', t => !t.max || (g.placement && g.placement <= +t.max) || (t.min && g.placement >= +t.min), g.placement ? g.placement + 'º' : '');
auto.onNotif = n => check('notif', t => !t.app || norm(n.app).includes(norm(t.app)) || norm(n.title).includes(norm(t.app)), n.app);
const batLow = new Set(), svcBad = new Map();
auto.onBattery = list => {
  for (const r of rules) if (r.on && r.trigger && r.trigger.type === 'battery-low') for (const d of list || []) {
    if (d.pct == null) continue;
    const k = r.id + '|' + d.id, lim = +r.trigger.limit || 20;
    if (r.trigger.app && !norm(d.name).includes(norm(r.trigger.app))) continue;
    if (!d.charging && d.pct <= lim) { if (!batLow.has(k)) { batLow.add(k); fire(r, `${d.name} ${d.pct}%`); } }
    else if (d.charging || d.pct > lim + 3) batLow.delete(k);
  }
};
auto.onServices = items => {
  for (const it of items || []) {
    const bad = ['major', 'down', 'minor'].includes(it.level), was = svcBad.get(it.id);
    svcBad.set(it.id, bad);
    if (bad && was === false) check('service-down', t => !t.svc || t.svc === it.id, `${it.name}: ${it.text}`);
  }
};
auto.ruleServices = () => rules.filter(r => r.on && r.trigger && r.trigger.type === 'service-down').map(r => r.trigger.svc || '').filter(Boolean);
auto.onStart = () => setTimeout(() => check('start', () => true), 8000);

// Hora: se comprueba cada 20 s y dispara una vez al llegar al minuto
setInterval(() => {
  const d = new Date(), hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (hm === lastMinute) return; lastMinute = hm;
  check('time', t => t.at === hm, hm);
}, 20000).unref();

auto.test = async id => { const r = rules.find(x => x.id === id); if (!r) throw new Error('No existe'); lastFired.delete(id); await fire(r, 'prueba'); };
auto.load = (dataDir, runAction) => {
  file = path.join(dataDir, 'automations.json'); run = runAction;
  try { rules = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { rules = []; }
};
module.exports = auto;
