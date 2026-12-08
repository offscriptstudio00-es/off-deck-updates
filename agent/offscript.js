// Off Deck — tus apps de Offscript en el panel: Prior (pendientes) y Hoi (chat).
// Se entra con tu cuenta de cada app (email + contraseña) una sola vez desde el PC; Off Deck solo guarda
// la sesión (token de refresco), nunca la contraseña. Todo pasa por las reglas de seguridad (RLS) de Supabase.
'use strict';
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const APPS = {
  prior: { url: 'https://lqcunzkqyrjwjzlyrdrl.supabase.co', key: 'sb_publishable_A0cK5FpOJymkDks3ddU8CA_CUQMCT8O', every: 60000 },
  hoi: { url: 'https://kdnfvshzqhztnikmeabc.supabase.co', key: 'sb_publishable_O0LD-1i7Ke1m7skD-MGdgQ_l7wxHEi0', every: 20000 },
};
const ox = new EventEmitter();
let file = null, store = {};
ox.state = { prior: { connected: false }, hoi: { connected: false } };

function save() { try { fs.writeFileSync(file, JSON.stringify(store, null, 2)); } catch {} }
const emit = app => ox.emit(app, ox.state[app]);

async function auth(app, body, grant) {
  const a = APPS[app];
  const r = await fetch(`${a.url}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: a.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error_description || j.msg || (r.status === 400 ? 'Email o contraseña incorrectos' : 'No se pudo entrar (' + r.status + ')'));
  store[app] = { refresh: j.refresh_token, access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 - 60000, uid: j.user && j.user.id, email: j.user && j.user.email };
  save();
}
async function token(app) {
  const s = store[app]; if (!s) throw new Error('Sin conectar');
  if (Date.now() < s.exp) return s.access;
  await auth(app, { refresh_token: s.refresh }, 'refresh_token');
  return store[app].access;
}
async function rest(app, p, opts = {}) {
  const a = APPS[app];
  const r = await fetch(`${a.url}/rest/v1/${p}`, { method: opts.method || 'GET', headers: { apikey: a.key, Authorization: 'Bearer ' + await token(app), 'Content-Type': 'application/json', Prefer: opts.prefer || 'return=representation' }, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: AbortSignal.timeout(15000) });
  if (r.status === 401) { store[app].exp = 0; throw new Error('Sesión caducada'); }
  const t = await r.text();
  if (!r.ok) throw new Error((() => { try { return JSON.parse(t).message; } catch { return t; } })() || 'Error ' + r.status);
  return t ? JSON.parse(t) : null;
}

// ---------- Prior: qué hacer ahora ----------
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function nowPicks(cards) {
  const t = today(), soon = new Date(Date.now() + 2 * 86400e3).toISOString().slice(0, 10);
  return cards.filter(c => c.status !== 'done' && c.status !== 'idea' && !c.done_at && !c.archived_at).map(c => {
    let score = 0, why = '';
    if (c.due && c.due < t) { score += 120; why = 'Vencida'; }
    else if (c.due === t) { score += 90; why = 'Vence hoy'; }
    else if (c.due && c.due <= soon) { score += 45; why = 'Vence pronto'; }
    if (c.status === 'doing') { score += 50; why = why || 'Ya la tienes empezada'; }
    if (c.focus_at) score += 40;
    const imp = c.impact || 0, eff = c.effort || 0;
    score += imp * 15 + (eff ? (3 - eff) * 8 : 0);
    if (!why && imp >= 2 && eff && eff <= 1) why = 'Rápida y con mucho impacto';
    if (!why && imp >= 2) why = 'Mucho impacto';
    return { ...c, score, why: why || (c.project_id ? '' : 'En la bandeja') };
  }).sort((a, b) => b.score - a.score);
}
async function pollPrior() {
  const s = ox.state.prior = { ...ox.state.prior, connected: !!store.prior, email: store.prior && store.prior.email };
  if (!store.prior) return emit('prior');
  try {
    const [cards, projects] = await Promise.all([
      rest('prior', 'pr_cards?select=id,title,status,impact,effort,due,project_id,done_at,archived_at,focus_at&archived_at=is.null&or=(done_at.is.null,done_at.gte.' + new Date(Date.now() - 7 * 86400e3).toISOString() + ')&limit=500'),
      rest('prior', 'pr_projects?select=id,name,color,icon'),
    ]);
    const proj = Object.fromEntries(projects.map(p => [p.id, p]));
    const picks = nowPicks(cards).slice(0, 5).map(c => ({ id: c.id, title: c.title, why: c.why, status: c.status, due: c.due, project: c.project_id && proj[c.project_id] ? { name: proj[c.project_id].name, color: proj[c.project_id].color, icon: proj[c.project_id].icon } : null }));
    const t = today();
    Object.assign(s, {
      error: '', picks,
      pending: cards.filter(c => !c.done_at && c.status !== 'done' && c.status !== 'idea').length,
      doing: cards.filter(c => c.status === 'doing' && !c.done_at).length,
      doneToday: cards.filter(c => c.done_at && c.done_at.slice(0, 10) === t).length,
      updated: Date.now(),
    });
  } catch (e) { s.error = e.message; }
  emit('prior');
}
ox.priorAct = async ({ op, id, title }) => {
  if (op === 'add') {
    const t = String(title || '').trim().slice(0, 200); if (!t) throw new Error('Escribe la tarea');
    await rest('prior', 'pr_cards', { method: 'POST', body: { owner: store.prior.uid, title: t, status: 'todo', pos: Date.now() } });
  } else if (op === 'done') await rest('prior', `pr_cards?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: { status: 'done', done_at: new Date().toISOString() } });
  else if (op === 'start') await rest('prior', `pr_cards?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: { status: 'doing' } });
  else throw new Error('Orden no válida');
  await pollPrior();
  return ox.state.prior;
};

// ---------- Hoi: chats con mensajes sin leer ----------
async function pollHoi() {
  const s = ox.state.hoi = { ...ox.state.hoi, connected: !!store.hoi, email: store.hoi && store.hoi.email };
  if (!store.hoi) return emit('hoi');
  try {
    const me = store.hoi.uid;
    const mine = await rest('hoi', `bz_members?select=chat_id,last_read_at,muted,pinned&user_id=eq.${me}`);
    if (!mine.length) { Object.assign(s, { error: '', chats: [], unread: 0 }); return emit('hoi'); }
    const ids = mine.map(m => m.chat_id).join(',');
    const [chats, members] = await Promise.all([
      rest('hoi', `bz_chats?select=id,is_group,title,last_at,photo_url&id=in.(${ids})&order=last_at.desc.nullslast&limit=12`),
      rest('hoi', `bz_members?select=chat_id,user_id&chat_id=in.(${ids})&user_id=neq.${me}`),
    ]);
    const others = [...new Set(members.map(m => m.user_id))];
    const profiles = others.length ? await rest('hoi', `bz_profiles?select=id,nick,color,avatar_url&id=in.(${others.join(',')})`) : [];
    const prof = Object.fromEntries(profiles.map(p => [p.id, p]));
    const out = [];
    for (const c of chats) {
      const m = mine.find(x => x.chat_id === c.id) || {};
      const since = m.last_read_at || '1970-01-01T00:00:00Z';
      const [last] = await rest('hoi', `bz_messages?select=author,kind,body,created_at,once&chat_id=eq.${c.id}&kind=neq.deleted&order=created_at.desc&limit=1`);
      const unreadRows = await rest('hoi', `bz_messages?select=id&chat_id=eq.${c.id}&author=neq.${me}&created_at=gt.${encodeURIComponent(since)}&limit=99`);
      const other = !c.is_group ? prof[(members.find(x => x.chat_id === c.id) || {}).user_id] : null;
      const KIND = { buzz: '📳 Zumbido', image: '📷 Foto', voice: '🎤 Nota de voz', file: '📎 Archivo', sticker: '✨ Sticker', theme: '🎨 Cambió el tema', event: '📅 Evento' };
      out.push({
        id: c.id, group: c.is_group, name: c.is_group ? (c.title || 'Grupo') : (other ? other.nick : 'Chat'),
        color: other ? other.color : null, avatar: other ? other.avatar_url : c.photo_url,
        last: last ? { mine: last.author === me, at: last.created_at, text: last.once ? '👁 Foto de una vez' : last.kind === 'text' ? String(last.body || '').slice(0, 140) : (KIND[last.kind] || '') } : null,
        unread: unreadRows.length, muted: !!m.muted, pinned: !!m.pinned,
      });
    }
    out.sort((a, b) => (b.pinned - a.pinned) || (b.unread > 0) - (a.unread > 0) || String((b.last || {}).at || '').localeCompare(String((a.last || {}).at || '')));
    const prevUnread = s.unread || 0;
    Object.assign(s, { error: '', chats: out, unread: out.filter(c => !c.muted).reduce((n, c) => n + c.unread, 0), updated: Date.now() });
    if (s.unread > prevUnread && s.seen) ox.emit('hoi-new', out.find(c => c.unread && !c.muted));
    s.seen = true;
  } catch (e) { s.error = e.message; }
  emit('hoi');
}
ox.hoiAct = async ({ op, chat, text }) => {
  if (!/^[0-9a-f-]{36}$/i.test(String(chat || ''))) throw new Error('Chat no válido');
  if (op === 'send') {
    const t = String(text || '').trim().slice(0, 4000); if (!t) throw new Error('Escribe un mensaje');
    await rest('hoi', 'bz_messages', { method: 'POST', body: { chat_id: chat, author: store.hoi.uid, kind: 'text', body: t } });
  } else if (op === 'buzz') await rest('hoi', 'bz_messages', { method: 'POST', body: { chat_id: chat, author: store.hoi.uid, kind: 'buzz', body: '!' } });
  else if (op === 'read') await rest('hoi', `bz_members?chat_id=eq.${chat}&user_id=eq.${store.hoi.uid}`, { method: 'PATCH', body: { last_read_at: new Date().toISOString() } });
  else throw new Error('Orden no válida');
  await pollHoi();
  return ox.state.hoi;
};

ox.login = async (app, email, password) => {
  if (!APPS[app]) throw new Error('App no válida');
  if (!email || !password) throw new Error('Escribe el email y la contraseña');
  await auth(app, { email: String(email).trim(), password: String(password) }, 'password');
  if (app === 'prior') await pollPrior(); else await pollHoi();
  return ox.state[app];
};
ox.logout = app => { delete store[app]; save(); ox.state[app] = { connected: false }; emit(app); };
ox.load = dataDir => {
  file = path.join(dataDir, 'offscript-apps.json');
  try { store = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { store = {}; }
  const loop = (app, fn) => { const run = async () => { try { await fn(); } catch {} setTimeout(run, APPS[app].every).unref(); }; setTimeout(run, 2000).unref(); };
  loop('prior', pollPrior); loop('hoi', pollHoi);
};
module.exports = ox;
