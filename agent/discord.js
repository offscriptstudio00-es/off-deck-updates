// Off Deck — Discord por su API oficial local (RPC por tubería con nombre).
// Silenciar/ensordecer de verdad, estado real y quién está hablando en tu canal de voz.
// Necesita una aplicación propia en discord.com/developers (Client ID + Client Secret) y aprobarla una vez en Discord.
'use strict';
const net = require('net');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const dc = new EventEmitter();
const SCOPES = ['rpc', 'rpc.voice.read', 'rpc.voice.write'];
const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
let file = null, cfg = {}, sock = null, buf = Buffer.alloc(0), retry = null, authorizing = false;
const pending = new Map();
const blank = () => ({ configured: false, running: false, authorized: false, mute: false, deaf: false, channel: null, user: null, error: '' });
dc.state = blank();

function save() { try { fs.writeFileSync(file, JSON.stringify(cfg, null, 2)); } catch {} }
function set(patch) { Object.assign(dc.state, patch); dc.emit('state', dc.publicState()); }
dc.publicState = () => ({ ...dc.state, configured: !!(cfg.clientId && cfg.clientSecret) });

function send(op, payload) {
  if (!sock) return;
  const data = Buffer.from(JSON.stringify(payload));
  const head = Buffer.alloc(8); head.writeInt32LE(op, 0); head.writeInt32LE(data.length, 4);
  sock.write(Buffer.concat([head, data]));
}
function cmd(command, args, evt, timeout = 15000) {
  return new Promise((resolve, reject) => {
    if (!sock) return reject(new Error('Discord no está abierto'));
    const nonce = crypto.randomUUID();
    const t = setTimeout(() => { pending.delete(nonce); reject(new Error('Discord no responde')); }, timeout);
    pending.set(nonce, { resolve: d => { clearTimeout(t); resolve(d); }, reject: e => { clearTimeout(t); reject(e); } });
    send(OP.FRAME, { cmd: command, args: args || {}, evt, nonce });
  });
}
const subscribe = (evt, args) => cmd('SUBSCRIBE', args || {}, evt).catch(() => {});
const unsubscribe = (evt, args) => cmd('UNSUBSCRIBE', args || {}, evt).catch(() => {});

function onFrame(op, msg) {
  if (op === OP.PING) return send(OP.PONG, msg);
  if (op === OP.CLOSE) { set({ error: msg.message || 'Discord cerró la conexión' }); return sock && sock.destroy(); }
  if (msg.nonce && pending.has(msg.nonce)) {
    const p = pending.get(msg.nonce); pending.delete(msg.nonce);
    if (msg.evt === 'ERROR') p.reject(new Error(msg.data && msg.data.message || 'Error de Discord')); else p.resolve(msg.data);
    return;
  }
  const d = msg.data || {};
  switch (msg.evt) {
    case 'READY': set({ running: true, error: '' }); afterReady().catch(e => set({ error: e.message })); break;
    case 'VOICE_SETTINGS_UPDATE': set({ mute: !!d.mute, deaf: !!d.deaf }); break;
    case 'VOICE_CHANNEL_SELECT': loadChannel(d.channel_id); break;
    case 'SPEAKING_START': case 'SPEAKING_STOP': {
      const ch = dc.state.channel; if (!ch) break;
      const m = ch.members.find(x => x.id === d.user_id); if (m) { m.speaking = msg.evt === 'SPEAKING_START'; set({ channel: ch }); }
      break;
    }
    case 'VOICE_STATE_CREATE': case 'VOICE_STATE_UPDATE': case 'VOICE_STATE_DELETE':
      if (dc.state.channel) loadChannel(dc.state.channel.id); break;
  }
}

async function token(params) {
  const body = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri || 'http://localhost', ...params });
  const r = await fetch('https://discord.com/api/oauth2/token', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || `Discord rechazó el acceso (${r.status})`);
  cfg.accessToken = j.access_token; cfg.refreshToken = j.refresh_token; cfg.expires = Date.now() + (j.expires_in || 604800) * 1000;
  save();
}
async function afterReady() {
  if (!cfg.accessToken) return set({ authorized: false });
  if (cfg.expires && cfg.expires - Date.now() < 86400000 && cfg.refreshToken) {
    try { await token({ grant_type: 'refresh_token', refresh_token: cfg.refreshToken }); } catch { cfg.accessToken = ''; save(); return set({ authorized: false }); }
  }
  try {
    const auth = await cmd('AUTHENTICATE', { access_token: cfg.accessToken });
    set({ authorized: true, error: '', user: auth && auth.user ? { id: auth.user.id, name: auth.user.global_name || auth.user.username } : null });
  } catch (e) { cfg.accessToken = ''; save(); return set({ authorized: false, error: 'Hay que volver a autorizar Off Deck en Discord' }); }
  const v = await cmd('GET_VOICE_SETTINGS').catch(() => null);
  if (v) set({ mute: !!v.mute, deaf: !!v.deaf });
  await subscribe('VOICE_SETTINGS_UPDATE');
  await subscribe('VOICE_CHANNEL_SELECT');
  const ch = await cmd('GET_SELECTED_VOICE_CHANNEL').catch(() => null);
  loadChannel(ch && ch.id);
}
let speakingFor = null;
async function loadChannel(id) {
  if (!id) {
    if (speakingFor) { for (const e of ['SPEAKING_START', 'SPEAKING_STOP', 'VOICE_STATE_CREATE', 'VOICE_STATE_UPDATE', 'VOICE_STATE_DELETE']) unsubscribe(e, { channel_id: speakingFor }); speakingFor = null; }
    return set({ channel: null });
  }
  const ch = await cmd('GET_CHANNEL', { channel_id: id }).catch(() => null);
  if (!ch) return;
  const prev = new Map(((dc.state.channel && dc.state.channel.members) || []).map(m => [m.id, m.speaking]));
  const members = (ch.voice_states || []).map(v => ({
    id: v.user.id, name: v.nick || v.user.global_name || v.user.username,
    avatar: v.user.avatar ? `https://cdn.discordapp.com/avatars/${v.user.id}/${v.user.avatar}.png?size=64` : '',
    mute: !!(v.voice_state && (v.voice_state.mute || v.voice_state.self_mute)), deaf: !!(v.voice_state && (v.voice_state.deaf || v.voice_state.self_deaf)),
    speaking: !!prev.get(v.user.id),
  }));
  set({ channel: { id: ch.id, name: ch.name, members } });
  if (speakingFor !== ch.id) {
    if (speakingFor) for (const e of ['SPEAKING_START', 'SPEAKING_STOP', 'VOICE_STATE_CREATE', 'VOICE_STATE_UPDATE', 'VOICE_STATE_DELETE']) unsubscribe(e, { channel_id: speakingFor });
    speakingFor = ch.id;
    for (const e of ['SPEAKING_START', 'SPEAKING_STOP', 'VOICE_STATE_CREATE', 'VOICE_STATE_UPDATE', 'VOICE_STATE_DELETE']) subscribe(e, { channel_id: ch.id });
  }
}

function pipePath(i) { return process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${i}` : path.join(process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp', `discord-ipc-${i}`); }
function connect(i = 0) {
  clearTimeout(retry);
  if (sock || !cfg.clientId) return;
  const s = net.connect(pipePath(i));
  s.once('connect', () => {
    sock = s; buf = Buffer.alloc(0);
    send(OP.HANDSHAKE, { v: 1, client_id: cfg.clientId });
  });
  s.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 8) {
      const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
      if (buf.length < 8 + len) break;
      let msg = {}; try { msg = JSON.parse(buf.slice(8, 8 + len).toString('utf8')); } catch {}
      buf = buf.slice(8 + len);
      onFrame(op, msg);
    }
  });
  s.on('error', () => {
    if (sock !== s && i < 9) return connect(i + 1);   // prueba las 10 tuberías posibles
    if (sock !== s) { set({ running: false, authorized: false, channel: null }); retry = setTimeout(() => connect(0), 15000); }
  });
  s.on('close', () => {
    if (sock === s) {
      sock = null; speakingFor = null;
      for (const p of pending.values()) p.reject(new Error('Discord se ha cerrado')); pending.clear();
      set({ running: false, authorized: false, channel: null });
      retry = setTimeout(() => connect(0), 10000);
    }
  });
}

dc.load = function (dataDir) {
  file = path.join(dataDir, 'discord.json');
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { cfg = {}; }
  connect(0);
};
dc.configure = function ({ clientId, clientSecret }) {
  clientId = String(clientId || '').trim(); clientSecret = String(clientSecret || '').trim();
  if (!/^\d{15,22}$/.test(clientId)) throw new Error('El Client ID son solo números (unos 18–19 dígitos)');
  if (clientSecret.length < 16) throw new Error('Falta el Client Secret');
  const changed = clientId !== cfg.clientId;
  cfg = { ...cfg, clientId, clientSecret };
  if (changed) { cfg.accessToken = ''; cfg.refreshToken = ''; if (sock) sock.destroy(); }
  save(); set({}); connect(0);
};
dc.authorize = async function () {
  if (!cfg.clientId || !cfg.clientSecret) throw new Error('Primero pon el Client ID y el Client Secret');
  if (!sock) { connect(0); throw new Error('Abre Discord en este PC y vuelve a intentarlo'); }
  if (authorizing) throw new Error('Mira Discord: hay una ventana pidiendo permiso');
  authorizing = true;
  try {
    const r = await cmd('AUTHORIZE', { client_id: cfg.clientId, scopes: SCOPES }, undefined, 120000);
    await token({ grant_type: 'authorization_code', code: r.code });
    await afterReady();
  } finally { authorizing = false; }
  return dc.publicState();
};
dc.toggle = async function (what) {
  if (!dc.state.authorized) throw new Error('Discord no está conectado');
  const args = what === 'deaf' ? { deaf: !dc.state.deaf } : { mute: !dc.state.mute };
  const v = await cmd('SET_VOICE_SETTINGS', args);
  set({ mute: !!(v && v.mute), deaf: !!(v && v.deaf) });
  return dc.publicState();
};
dc.set = async function (what, value) {
  if (!dc.state.authorized) throw new Error('Discord no está conectado');
  const v = await cmd('SET_VOICE_SETTINGS', what === 'deaf' ? { deaf: !!value } : { mute: !!value });
  set({ mute: !!(v && v.mute), deaf: !!(v && v.deaf) });
  return dc.publicState();
};
dc.disconnect = function () { cfg = {}; save(); if (sock) sock.destroy(); set(blank()); };

module.exports = dc;
