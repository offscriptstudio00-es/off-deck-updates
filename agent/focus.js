// Off Deck — Pomodoro compartido (tablet, pantallas y PC ven el mismo) con estadísticas por día.
'use strict';
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const focus = new EventEmitter();
let file = null, data = null, timer = null;
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function defaults() {
  return { cfg: { work: 25, brk: 5, long: 15, every: 4, autoBreak: true }, days: {}, st: { phase: 'idle', running: false, end: 0, left: 25 * 60, total: 25 * 60, cycle: 0 } };
}
function save() { try { fs.writeFileSync(file, JSON.stringify(data, null, 2)); } catch {} }
function left() { const s = data.st; return s.running ? Math.max(0, (s.end - Date.now()) / 1000) : s.left; }

function summary() {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const k = dayKey(d), v = data.days[k] || { min: 0, n: 0 };
    days.push({ day: k, label: d.toLocaleDateString('es-ES', { weekday: 'narrow' }).toUpperCase(), min: v.min, n: v.n });
  }
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const v = data.days[dayKey(d)];
    if (v && v.n) streak++; else if (i > 0) break;   // hoy aún puede no tener sesiones
  }
  const week = days.reduce((a, d) => a + d.min, 0);
  return { days, today: days[6], week, streak };
}
focus.state = () => ({ ...data.st, left: Math.round(left()), cfg: data.cfg, stats: summary(), now: Date.now() });
function emit(extra) { focus.emit('state', { ...focus.state(), ...extra }); }

function startPhase(phase) {
  const c = data.cfg, mins = phase === 'focus' ? c.work : phase === 'long' ? c.long : c.brk;
  data.st = { ...data.st, phase, total: mins * 60, left: mins * 60, end: Date.now() + mins * 60000, running: true };
}
function finishPhase() {
  const s = data.st, was = s.phase;
  if (was === 'focus') {
    const k = dayKey(); const d = data.days[k] || { min: 0, n: 0 };
    d.min += Math.round(s.total / 60); d.n += 1; data.days[k] = d;
    s.cycle = (s.cycle || 0) + 1;
    const long = s.cycle % data.cfg.every === 0;
    if (data.cfg.autoBreak) startPhase(long ? 'long' : 'break');
    else data.st = { ...s, phase: 'idle', running: false, left: data.cfg.work * 60, total: data.cfg.work * 60 };
    focus.emit('done', { phase: 'focus', minutes: Math.round(s.total / 60), today: data.days[k].min, long });
  } else {
    data.st = { ...s, phase: 'idle', running: false, left: data.cfg.work * 60, total: data.cfg.work * 60 };
    focus.emit('done', { phase: 'break' });
  }
  save(); emit({ ended: was });
}
function tick() {
  if (data.st.running && Date.now() >= data.st.end) finishPhase();
}

focus.load = function (dataDir) {
  file = path.join(dataDir, 'focus.json');
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); data = { ...defaults(), ...j, cfg: { ...defaults().cfg, ...(j.cfg || {}) } }; } catch { data = defaults(); }
  // Si el PC estuvo apagado a mitad de un bloque, no se cuenta: se queda en pausa
  if (data.st.running && Date.now() > data.st.end + 60000) data.st = { ...data.st, running: false, phase: 'idle', left: data.cfg.work * 60, total: data.cfg.work * 60 };
  clearInterval(timer); timer = setInterval(tick, 1000); timer.unref();
};
focus.op = function (op, body = {}) {
  const s = data.st;
  if (op === 'start') {
    if (s.running) return focus.state();
    if (s.phase === 'idle') startPhase('focus');
    else { s.end = Date.now() + s.left * 1000; s.running = true; }
  } else if (op === 'pause') {
    if (s.running) { s.left = left(); s.running = false; }
  } else if (op === 'reset') {
    data.st = { ...s, phase: 'idle', running: false, left: data.cfg.work * 60, total: data.cfg.work * 60 };
  } else if (op === 'skip') {
    if (s.phase === 'focus') { data.st = { ...s, phase: 'idle', running: false, left: data.cfg.work * 60, total: data.cfg.work * 60 }; }
    else if (s.phase !== 'idle') { data.st = { ...s, phase: 'idle', running: false, left: data.cfg.work * 60, total: data.cfg.work * 60 }; }
  } else if (op === 'config') {
    const n = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(+v) || d));
    data.cfg = { work: n(body.work, 1, 180, 25), brk: n(body.brk, 1, 60, 5), long: n(body.long, 1, 90, 15), every: n(body.every, 2, 10, 4), autoBreak: body.autoBreak !== false };
    if (data.st.phase === 'idle') data.st = { ...data.st, left: data.cfg.work * 60, total: data.cfg.work * 60 };
  } else throw new Error('Orden no válida');
  save(); emit();
  return focus.state();
};

module.exports = focus;
