// Off Deck — Luces a través de Home Assistant (sirve para casi cualquier marca: Hue, Tapo, Govee, Yeelight, Tuya…).
// Home Assistant se ocupa de hablar con las bombillas; Off Deck solo le pide encender, apagar o cambiar el brillo.
'use strict';
const fs = require('fs');
const path = require('path');
let file = null, cfg = {};
const lights = {};

function base() { return String(cfg.url || '').replace(/\/+$/, ''); }
async function ha(method, p, body) {
  if (!cfg.url || !cfg.token) throw new Error('Conecta Home Assistant en los ajustes del widget');
  const r = await fetch(base() + p, { method, headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(6000) });
  if (r.status === 401) throw new Error('Home Assistant rechazó el token');
  if (!r.ok) throw new Error(`Home Assistant respondió ${r.status}`);
  return r.json().catch(() => ({}));
}
lights.load = dir => { file = path.join(dir, 'lights.json'); try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { cfg = {}; } };
lights.info = () => ({ configured: !!(cfg.url && cfg.token), url: cfg.url || '' });
lights.configure = async ({ url, token }) => {
  url = String(url || '').trim(); token = String(token || '').trim();
  if (!/^https?:\/\/[^\s]+$/i.test(url)) throw new Error('La dirección debe ser algo como http://homeassistant.local:8123');
  const old = cfg; cfg = { url, token: token || old.token };
  try { await ha('GET', '/api/'); } catch (e) { cfg = old; throw e; }
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  return lights.info();
};
lights.list = async () => {
  const all = await ha('GET', '/api/states');
  return all.filter(e => /^(light|switch)\./.test(e.entity_id) && !/unavailable/.test(e.state)).map(e => ({
    id: e.entity_id, name: e.attributes.friendly_name || e.entity_id, on: e.state === 'on',
    bri: e.attributes.brightness != null ? Math.round(e.attributes.brightness / 2.55) : null,
    color: Array.isArray(e.attributes.rgb_color) ? `rgb(${e.attributes.rgb_color.join(',')})` : null,
  }));
};
lights.act = async ({ id, op, value }) => {
  if (!/^(light|switch)\.[\w]+$/.test(String(id || ''))) throw new Error('Luz no válida');
  const domain = id.split('.')[0];
  if (op === 'bri' && domain === 'light') await ha('POST', '/api/services/light/turn_on', { entity_id: id, brightness_pct: Math.max(1, Math.min(100, +value || 50)) });
  else await ha('POST', `/api/services/${domain}/${op === 'on' ? 'turn_on' : op === 'off' ? 'turn_off' : 'toggle'}`, { entity_id: id });
  return { ok: true };
};
module.exports = lights;
