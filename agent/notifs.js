// Off Deck — notificaciones de Windows en la tablet.
// Windows guarda los avisos del Centro de notificaciones en una base de datos SQLite del usuario
// (%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db). Se copia (para no bloquearla) y se lee.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { EventEmitter } = require('events');

const notifs = new EventEmitter();
notifs.state = { items: [], error: '' };
const DIR = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Notifications');
const DB = path.join(DIR, 'wpndatabase.db');
let sqlite = null, lastSig = '';

const APPS = [
  [/whatsapp/i, 'WhatsApp', '💬'], [/discord/i, 'Discord', '🎮'], [/telegram/i, 'Telegram', '✈️'], [/outlook|mail|thunderbird/i, 'Correo', '✉️'],
  [/teams/i, 'Teams', '👥'], [/slack/i, 'Slack', '💼'], [/spotify/i, 'Spotify', '🎵'], [/chrome/i, 'Chrome', '🌐'], [/msedge|edge/i, 'Edge', '🌐'],
  [/firefox/i, 'Firefox', '🌐'], [/instagram/i, 'Instagram', '📷'], [/riot|league|tft/i, 'Riot', '♟️'], [/steam/i, 'Steam', '🎮'], [/calendar/i, 'Calendario', '📅'],
  [/phone|yourphone|phonelink/i, 'Móvil', '📱'], [/obs/i, 'OBS', '🎬'], [/windows\.systemtoast|windows\.defender|securityhealth/i, 'Windows', '🪟'],
];
function appOf(primaryId) {
  const id = String(primaryId || '');
  for (const [re, name, icon] of APPS) if (re.test(id)) return { app: name, icon };
  const last = id.split(/[!\\]/).filter(Boolean).pop() || id;
  return { app: last.replace(/_[a-z0-9]{10,}$/i, '').split('.').filter(x => !/^(com|app|exe|microsoft|windows)$/i.test(x)).pop() || 'App', icon: '🔔' };
}
const decode = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
function texts(xml) {
  const out = []; const re = /<text\b[^>]*>([\s\S]*?)<\/text>/gi; let m;
  while ((m = re.exec(xml))) { const t = decode(m[1].replace(/<[^>]+>/g, '')).trim(); if (t) out.push(t); }
  return out;
}

function read() {
  if (process.platform !== 'win32') return;
  if (!sqlite) { try { sqlite = require('node:sqlite'); } catch { notifs.state.error = 'Esta versión de Off Deck no puede leer las notificaciones (falta SQLite).'; return notifs.emit('state', notifs.state); } }
  let sig = '';
  try { for (const f of ['wpndatabase.db', 'wpndatabase.db-wal']) { try { const st = fs.statSync(path.join(DIR, f)); sig += st.mtimeMs + ':' + st.size + ';'; } catch {} } } catch {}
  if (!sig) { notifs.state.error = 'No encuentro las notificaciones de Windows.'; return notifs.emit('state', notifs.state); }
  if (sig === lastSig) return;
  lastSig = sig;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'offdeck-wpn-'));
  try {
    for (const f of ['wpndatabase.db', 'wpndatabase.db-wal', 'wpndatabase.db-shm']) { try { fs.copyFileSync(path.join(DIR, f), path.join(tmp, f)); } catch {} }
    const db = new sqlite.DatabaseSync(path.join(tmp, 'wpndatabase.db'));
    const stmt = db.prepare(`SELECT n.Id AS id, n.ArrivalTime AS at, n.Payload AS payload, h.PrimaryId AS pid
      FROM Notification n JOIN NotificationHandler h ON n.HandlerId = h.RecordId
      WHERE n.Type = 'toast' ORDER BY n.Id DESC LIMIT 40`);
    stmt.setReadBigInts(true);   // la hora de Windows (FILETIME) no cabe en un número normal
    const rows = stmt.all();
    db.close();
    const items = [];
    for (const r of rows) {
      if (/off ?deck/i.test(r.pid)) continue;
      const xml = Buffer.isBuffer(r.payload) || r.payload instanceof Uint8Array ? Buffer.from(r.payload).toString('utf8') : String(r.payload || '');
      const t = texts(xml); if (!t.length) continue;
      const { app, icon } = appOf(r.pid);
      const at = r.at ? Math.round(Number(BigInt(r.at) / 10000n) - 11644473600000) : Date.now();
      items.push({ id: Number(r.id), app, icon, title: t[0].slice(0, 120), body: t.slice(1).join(' · ').slice(0, 300), at });
      if (items.length >= 20) break;
    }
    notifs.state = { items, error: '' };
  } catch (e) {
    notifs.state.error = 'No he podido leer las notificaciones: ' + e.message;
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
  notifs.emit('state', notifs.state);
}
notifs.start = () => { if (process.platform !== 'win32') return; setTimeout(read, 3000); setInterval(read, 4000).unref(); };
notifs._parse = { texts, appOf };
module.exports = notifs;
