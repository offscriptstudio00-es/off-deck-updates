// Off Deck — control de OBS Studio (OBS WebSocket 5, incluido en OBS 28 o superior)
'use strict';
const crypto = require('crypto');
const { EventEmitter } = require('events');

const obs = new EventEmitter();
obs.cfg = { host: '127.0.0.1', port: 4455, password: '', enabled: false };
obs.state = { enabled: false, connected: false, error: null, scenes: [], current: null, streaming: false, recording: false, inputs: [] };

let ws = null, retry = 0, nextId = 1;
const pending = new Map();
const sha = s => crypto.createHash('sha256').update(s).digest('base64');
const emit = () => obs.emit('obs', obs.state);

obs.configure = function (cfg) {
  Object.assign(obs.cfg, cfg);
  obs.state.enabled = !!obs.cfg.enabled;
  if (ws) { try { ws.close(); } catch {} ws = null; }
  clearTimeout(retry);
  obs.state.connected = false; obs.state.error = null;
  if (obs.cfg.enabled) connect(); else emit();
};

function connect() {
  if (typeof WebSocket === 'undefined') {
    obs.state.error = 'Para OBS hace falta Node.js 22 o superior en el PC';
    return emit();
  }
  let sock;
  try { sock = new WebSocket(`ws://${obs.cfg.host}:${obs.cfg.port}`, 'obswebsocket.json'); }
  catch (e) { obs.state.error = e.message; emit(); return scheduleRetry(); }
  ws = sock;
  sock.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.op === 0) identify(sock, m.d.authentication);
    else if (m.op === 2) { obs.state.connected = true; obs.state.error = null; refresh(); }
    else if (m.op === 5) onEvent(m.d.eventType, m.d.eventData || {});
    else if (m.op === 7) {
      const p = pending.get(m.d.requestId); if (!p) return;
      pending.delete(m.d.requestId);
      m.d.requestStatus.result ? p.resolve(m.d.responseData || {}) : p.reject(new Error(m.d.requestStatus.comment || 'OBS rechazó la orden'));
    }
  };
  sock.onclose = ev => {
    if (ws !== sock) return;
    ws = null;
    const wasConnected = obs.state.connected;
    obs.state.connected = false;
    if (ev && ev.code === 4009) obs.state.error = 'Contraseña de OBS incorrecta';
    else if (!wasConnected && !obs.state.error) obs.state.error = 'No encuentro OBS. ¿Está abierto y con el servidor WebSocket activado?';
    for (const p of pending.values()) p.reject(new Error('OBS desconectado'));
    pending.clear();
    emit();
    scheduleRetry();
  };
  sock.onerror = () => {};
}
function scheduleRetry() {
  clearTimeout(retry);
  if (obs.cfg.enabled) retry = setTimeout(connect, 10000);
}
function identify(sock, auth) {
  const d = { rpcVersion: 1, eventSubscriptions: 1 | 4 | 8 | 64 };   // General, Escenas, Entradas, Salidas
  if (auth) d.authentication = sha(sha(obs.cfg.password + auth.salt) + auth.challenge);
  sock.send(JSON.stringify({ op: 1, d }));
}

function request(type, data) {
  return new Promise((resolve, reject) => {
    if (!ws || !obs.state.connected) return reject(new Error(obs.state.error || 'OBS no está conectado'));
    const id = String(nextId++);
    const t = setTimeout(() => { pending.delete(id); reject(new Error('OBS no responde')); }, 5000);
    pending.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
    ws.send(JSON.stringify({ op: 6, d: { requestType: type, requestId: id, requestData: data || {} } }));
  });
}

async function refresh() {
  try {
    const sl = await request('GetSceneList');
    obs.state.scenes = (sl.scenes || []).slice().sort((a, b) => b.sceneIndex - a.sceneIndex).map(s => s.sceneName);
    obs.state.current = sl.currentProgramSceneName;
    obs.state.streaming = !!(await request('GetStreamStatus')).outputActive;
    obs.state.recording = !!(await request('GetRecordStatus')).outputActive;
    try { obs.state.replay = !!(await request('GetReplayBufferStatus')).outputActive; } catch { obs.state.replay = null; }   // null = no está activado en Ajustes → Salida
    const special = await request('GetSpecialInputs');
    const inputs = [];
    for (const k of ['mic1', 'mic2', 'mic3', 'desktop1', 'desktop2']) {
      if (!special[k]) continue;
      try { inputs.push({ name: special[k], kind: k.startsWith('mic') ? 'mic' : 'desktop', muted: !!(await request('GetInputMute', { inputName: special[k] })).inputMuted }); } catch {}
    }
    obs.state.inputs = inputs;
  } catch (e) { obs.state.error = e.message; }
  emit();
}

function onEvent(type, d) {
  switch (type) {
    case 'CurrentProgramSceneChanged': obs.state.current = d.sceneName; break;
    case 'SceneListChanged': case 'SceneCreated': case 'SceneRemoved': case 'SceneNameChanged': return refresh();
    case 'StreamStateChanged': obs.state.streaming = !!d.outputActive; break;
    case 'RecordStateChanged': obs.state.recording = !!d.outputActive; break;
    case 'ReplayBufferStateChanged': obs.state.replay = !!d.outputActive; break;
    case 'ReplayBufferSaved': obs.emit('clip', { path: d.savedReplayPath || '' }); break;
    case 'InputMuteStateChanged': { const i = obs.state.inputs.find(x => x.name === d.inputName); if (i) i.muted = !!d.inputMuted; break; }
    default: return;
  }
  emit();
}

obs.action = async function (a) {
  if (a.op === 'scene') return request('SetCurrentProgramScene', { sceneName: String(a.scene) });
  if (a.op === 'stream') return request('ToggleStream');
  if (a.op === 'record') return request('ToggleRecord');
  if (a.op === 'mute') return request('ToggleInputMute', { inputName: String(a.input) });
  // Clip: guarda los últimos segundos (búfer de repetición). Si el búfer está apagado, lo enciende para la próxima vez.
  if (a.op === 'clip') {
    let active = false;
    try { active = !!(await request('GetReplayBufferStatus')).outputActive; }
    catch { throw new Error('Activa el búfer de repetición en OBS: Ajustes → Salida → Búfer de repetición'); }
    if (!active) { await request('StartReplayBuffer'); return { started: true, message: 'Búfer de repetición encendido: a partir de ahora el botón guarda los últimos segundos' }; }
    await request('SaveReplayBuffer'); return { saved: true };
  }
  if (a.op === 'replay') return request('ToggleReplayBuffer');
  throw new Error('Orden de OBS desconocida');
};

module.exports = obs;
