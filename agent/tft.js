// Off Deck — datos de TFT (campeones, sinergias y objetos) desde CommunityDragon
'use strict';
const fs = require('fs');
const path = require('path');

// "latest" = versión del juego en servidores normales; "pbe" = servidor de pruebas (a veces va por delante)
const SOURCES = { latest: 'https://raw.communitydragon.org/latest/cdragon/tft/es_es.json', pbe: 'https://raw.communitydragon.org/pbe/cdragon/tft/es_es.json' };
const assetsFor = src => `https://raw.communitydragon.org/${src}/game/`;
let ASSETS = assetsFor('latest');
const FORMAT = 5;          // si cambia, se vuelven a descargar los datos
const BASE_ITEMS = ['TFT_Item_BFSword', 'TFT_Item_RecurveBow', 'TFT_Item_NeedlesslyLargeRod', 'TFT_Item_TearOfTheGoddess',
  'TFT_Item_ChainVest', 'TFT_Item_NegatronCloak', 'TFT_Item_GiantsBelt', 'TFT_Item_SparringGloves', 'TFT_Item_Spatula', 'TFT_Item_FryingPan'];

const icon = p => p ? ASSETS + String(p).toLowerCase().replace(/\.(tex|dds)$/, '.png') : null;
const clean = s => String(s || '').replace(/<[^>]+>/g, '').replace(/@[^@]+@/g, '?').trim();

// Número de set "real" de una lista de campeones, mirando sus rutas e ids (TFT_Set19, tft19_, DA_19_…)
function tagNumber(champs) {
  const counts = {};
  for (const c of champs || []) {
    const txt = [c.apiName, c.squareIcon, c.tileIcon, c.icon].join(' ');
    const m = txt.match(/TFT_?Set(\d{1,2})/i) || txt.match(/\bTFT(\d{1,2})_/i) || txt.match(/\bDA_(\d{1,2})_/i) || txt.match(/[a-z](\d{2})\b/i);
    if (m) counts[m[1]] = (counts[m[1]] || 0) + 1;
  }
  let best = 0, bestN = 0;
  for (const [k, n] of Object.entries(counts)) if (n > bestN) { best = +k; bestN = n; }
  return best;
}

function listSets(raw, src) {
  const arr = Array.isArray(raw.setData) ? raw.setData : Object.entries(raw.sets || {}).map(([k, v]) => ({ number: +k, ...v }));
  return arr.map((s, i) => ({
    key: src + ':' + i, src, number: s.number, name: s.name || '', mutator: s.mutator || '',
    champions: (s.champions || []).filter(c => Array.isArray(c.traits) && c.traits.length).length,
    tag: tagNumber(s.champions), raw: s,
  })).filter(s => s.champions >= 15 && !/tutorial|pve|test|choncc|arena|turbo|pairs|event|carousel|macao/i.test(s.name + ' ' + s.mutator));
}

function chooseSet(sets, wanted) {
  if (wanted) {
    const w = sets.find(s => s.key === String(wanted.key) && s.mutator === wanted.mutator) || sets.find(s => s.mutator && s.mutator === wanted.mutator);
    if (w) return w;
  }
  // El más reciente: mayor número de set en sus campeones; a igualdad, el modo normal (mutador "TFTSetNN") y con más campeones
  return sets.slice().sort((a, b) =>
    (Math.max(b.tag, b.number || 0) - Math.max(a.tag, a.number || 0)) ||
    ((/^TFTSet\d+$/i.test(b.mutator) ? 1 : 0) - (/^TFTSet\d+$/i.test(a.mutator) ? 1 : 0)) ||
    ((SRC_RANK[b.src] || 0) - (SRC_RANK[a.src] || 0)) ||
    (b.champions - a.champions))[0] || null;
}

function slim(raw, set) {
  ASSETS = assetsFor(set.src);
  const n = Math.max(set.tag, set.number || 0);
  const seen = new Set();
  const champions = set.raw.champions
    .filter(c => c.apiName && c.name && Array.isArray(c.traits) && c.traits.length && c.cost >= 1 && c.cost <= 8)
    .filter(c => !seen.has(c.apiName) && seen.add(c.apiName))
    .map(c => ({ id: c.apiName, name: c.name, cost: c.cost, traits: c.traits, icon: icon(c.squareIcon || c.tileIcon || c.icon) }))
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'es'));
  const usedTraits = new Set(champions.flatMap(c => c.traits));
  const traits = (set.raw.traits || [])
    .filter(t => t.name && usedTraits.has(t.name))
    .map(t => ({ id: t.apiName, name: t.name, icon: icon(t.icon),
      effects: (t.effects || []).map(e => ({ min: e.minUnits, style: e.style })).filter(e => e.min > 0) }));
  const traitIds = new Set(traits.map(t => t.id));
  const items = (raw.items || [])
    .filter(i => i.apiName && i.name && i.icon && !/@|tutorial|debug|grant|consumable/i.test(i.apiName + i.name))
    .map(i => {
      const a = i.apiName;
      let kind = null;
      if (BASE_ITEMS.includes(a)) kind = 'base';
      else if (/Emblem/i.test(a)) kind = 'emblem';
      else if (/Radiant/i.test(a)) kind = 'radiant';
      else if (/Artifact/i.test(a)) kind = 'artifact';
      else if (Array.isArray(i.composition) && i.composition.length === 2 && /^TFT_Item_/.test(a)) kind = 'full';
      else if (new RegExp(`^(TFT|DA_?)${n}_`, 'i').test(a) && /Item/i.test(a)) kind = 'set';
      if (!kind) return null;
      const from = Array.isArray(i.composition) && i.composition.length === 2 ? i.composition : undefined;
      const desc = clean(i.desc).replace(/\s+/g, ' ').slice(0, 220) || undefined;
      return { id: a, name: clean(i.name), icon: icon(i.icon), kind, traits: i.associatedTraits || [], from, desc };
    })
    .filter(Boolean)
    // Emblemas: solo los de sinergias de este set
    .filter(i => i.kind !== 'emblem' || i.traits.some(t => traitIds.has(t)));
  return { champions, traits, items, set: n, source: set.src,
    setName: (set.name && !/^set\d+$/i.test(set.name) ? `Set ${n} · ${set.name}` : `Set ${n}`) + (set.src === 'pbe' ? ' (PBE)' : '') };
}

// A igualdad de set, mejor CommunityDragon (datos completos) que Data Dragon
const SRC_RANK = { latest: 3, pbe: 2, ddragon: 1 };

// ---------- Data Dragon (datos oficiales de Riot): llega antes cuando sale un set nuevo ----------
const DD = 'https://ddragon.leagueoflegends.com';
const DD_STYLE = { bronze: 1, silver: 3, gold: 5, chromatic: 6, prismatic: 6, unique: 4 };
const ddTag = id => {
  const m = String(id).match(/^(?:TFT|DA_?)(\d{1,2})_/i) || String(id).match(/^DA_[A-Za-z]+?(\d{1,2})(?:_|$)/) || String(id).match(/(\d{1,2})(?:_[A-Za-z]+)?$/);
  return m ? +m[1] : 0;
};
async function fromDDragon(dataDir, refresh) {
  const file = n => path.join(dataDir, `tft-dd-${n}.json`);
  let v = null, files = {};
  const haveCache = ['champion', 'trait', 'item'].every(n => fs.existsSync(file(n)));
  const readCache = () => { for (const n of ['champion', 'trait', 'item']) files[n] = JSON.parse(fs.readFileSync(file(n), 'utf8')); };
  try {
    if (haveCache && !refresh) readCache();
    else {
      v = (await (await fetch(`${DD}/api/versions.json`, { signal: AbortSignal.timeout(15000) })).json())[0];
      for (const n of ['champion', 'trait', 'item']) {
        const r = await fetch(`${DD}/cdn/${v}/data/es_ES/tft-${n}.json`, { signal: AbortSignal.timeout(30000) });
        if (!r.ok) throw new Error(`tft-${n}.json: ${r.status}`);
        files[n] = await r.json();
        files[n].__v = v;
      }
      for (const n of ['champion', 'trait', 'item']) fs.writeFileSync(file(n), JSON.stringify(files[n]));
    }
  } catch (e) {
    console.error('  TFT (Data Dragon): no pude descargar (' + e.message + ')');
    if (!haveCache) return null;
    try { readCache(); } catch { return null; }
  }
  v = files.champion.__v || files.champion.version;
  const img = (group, full) => full ? `${DD}/cdn/${v}/img/${group}/${full}` : null;
  const champsAll = Object.entries(files.champion.data || {}).map(([k, c]) => ({ ...c, id: c.id || k.split('/').pop() }));
  // Set = el número que más se repite entre los campeones
  const cnt = {};
  for (const c of champsAll) { const t = ddTag(c.id); if (t) cnt[t] = (cnt[t] || 0) + 1; }
  const n = +Object.keys(cnt).filter(k => cnt[k] >= 20).sort((a, b) => b - a)[0] || 0;
  if (!n) return null;
  const traitsAll = Object.entries(files.trait.data || {}).map(([k, t]) => ({ ...t, id: t.id || k.split('/').pop() }));
  const traitName = {};
  for (const t of traitsAll) traitName[t.id] = t.name;
  const toName = x => typeof x === 'string' ? (traitName[x] || x) : (x && (x.name || traitName[x.id])) || null;
  const champions = champsAll
    .filter(c => ddTag(c.id) === n && c.name && (c.tier || c.cost) >= 1 && (c.tier || c.cost) <= 8)
    .map(c => ({ id: c.id, name: c.name, cost: c.tier || c.cost, traits: (c.traits || []).map(toName).filter(Boolean), icon: img('tft-champion', c.image && c.image.full) }))
    .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'es'));
  const used = new Set(champions.flatMap(c => c.traits));
  const traits = traitsAll
    .filter(t => ddTag(t.id) === n || used.has(t.name))
    .map(t => ({ id: t.id, name: t.name, icon: img('tft-trait', t.image && t.image.full),
      effects: (t.sets || t.effects || []).map(e => ({ min: e.min != null ? e.min : e.minUnits, style: typeof e.style === 'string' ? (DD_STYLE[e.style] || 1) : e.style })).filter(e => e.min > 0) }));
  const items = Object.entries(files.item.data || {}).map(([k, i]) => ({ ...i, id: i.id || k.split('/').pop() }))
    .filter(i => i.name && i.image && !/tutorial|debug|grant|consumable/i.test(i.id))
    .map(i => {
      const a = i.id;
      let kind = null;
      if (BASE_ITEMS.includes(a)) kind = 'base';
      else if (/Emblem/i.test(a)) kind = ddTag(a) === n || /^TFT_Item_/.test(a) ? 'emblem' : null;
      else if (/Radiant/i.test(a)) kind = 'radiant';
      else if (/Artifact/i.test(a)) kind = 'artifact';
      else if (/^TFT_Item_/.test(a) && !/Augment|Component|Consumable/i.test(a)) kind = 'full';
      else if (ddTag(a) === n && /Item/i.test(a)) kind = 'set';
      return kind ? { id: a, name: clean(i.name), icon: img('tft-item', i.image.full), kind, traits: [] } : null;
    }).filter(Boolean);
  return { champions, traits, items, set: n, source: 'ddragon', noTraits: !used.size,
    setName: `Set ${n} (datos oficiales de Riot)` };
}

let memo = null;
async function download(dataDir, src) {
  const file = path.join(dataDir, `tft-raw-${src}.json`);
  try {
    const r = await fetch(SOURCES[src], { signal: AbortSignal.timeout(90000) });
    if (!r.ok) throw new Error('CommunityDragon no responde (' + r.status + ')');
    const text = await r.text();
    const raw = JSON.parse(text);
    fs.writeFileSync(file, text);
    return raw;
  } catch (e) {
    console.error(`  TFT (${src}): no pude descargar (${e.message})`);
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  }
}

async function get(dataDir, opts = {}) {
  const file = path.join(dataDir, 'tft.json');
  if (!memo) { try { memo = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {} }
  const stale = !memo || memo.v !== FORMAT || Date.now() - Date.parse(memo.fetched) > 3 * 86400e3;
  if (memo && !stale && !opts.refresh && !opts.choose && !opts.auto) return memo;

  const raws = {};
  for (const src of Object.keys(SOURCES)) {
    const cached = path.join(dataDir, `tft-raw-${src}.json`);
    if (opts.refresh || stale || !fs.existsSync(cached)) raws[src] = await download(dataDir, src);
    else { try { raws[src] = JSON.parse(fs.readFileSync(cached, 'utf8')); } catch { raws[src] = null; } }
  }
  try { fs.unlinkSync(path.join(dataDir, 'tft-raw.json')); } catch {}       // archivo de la versión anterior
  const sets = Object.entries(raws).filter(([, r]) => r).flatMap(([src, r]) => listSets(r, src));
  const dd = await fromDDragon(dataDir, opts.refresh || stale);
  if (dd) sets.push({ key: 'ddragon', src: 'ddragon', number: dd.set, tag: dd.set, name: '', mutator: 'DataDragon', champions: dd.champions.length });
  if (!sets.length) { if (memo) return memo; throw new Error('No pude descargar los datos de TFT'); }

  const set = chooseSet(sets, opts.choose || (!opts.auto && memo && memo.manual ? memo.chosen : null));
  memo = {
    v: FORMAT, fetched: new Date().toISOString(), ...(set.src === 'ddragon' ? dd : slim(raws[set.src], set)),
    chosen: { key: set.key, mutator: set.mutator }, manual: !!(opts.choose || (!opts.auto && memo && memo.manual)),
    sets: sets.sort((a, b) => Math.max(b.tag, b.number || 0) - Math.max(a.tag, a.number || 0))
      .map(s => ({ key: s.key, mutator: s.mutator, label: `Set ${Math.max(s.tag, s.number || 0)}${s.name && !/^set\d+$/i.test(s.name) ? ' · ' + s.name : ''} · ${s.src === 'pbe' ? 'PBE' : s.src === 'ddragon' ? 'datos oficiales de Riot' : 'servidores normales'}${s.src === 'ddragon' ? '' : ' (' + s.mutator + ')'} · ${s.champions} campeones` })),
  };
  fs.writeFileSync(file, JSON.stringify(memo));
  console.log(`  TFT: usando ${memo.setName} (${memo.champions.length} campeones).`);
  return memo;
}

// ---------- códigos del Planificador de equipos (los de MetaTFT, tactics.tools, el propio juego…) ----------
// Formato: "01" + 10 casillas de 2 cifras hexadecimales (00 = vacía) + "TFTSet16". Cada número es el
// team_planner_code del campeón, que publica CommunityDragon.
const PLANNER_URL = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/tftchampions-teamplanner.json';
let planner = null;
async function loadPlanner(dataDir, force) {
  const f = path.join(dataDir, 'tft-teamplanner.json');
  if (planner && !force) return planner;
  try { const st = fs.statSync(f); if (!force && Date.now() - st.mtimeMs < 86400e3) return (planner = JSON.parse(fs.readFileSync(f, 'utf8'))); } catch {}
  try {
    const r = await fetch(PLANNER_URL, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const text = await r.text(); planner = JSON.parse(text); fs.writeFileSync(f, text);
  } catch (e) {
    try { planner = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { throw new Error('No pude descargar la tabla de códigos de CommunityDragon: ' + e.message); }
  }
  return planner;
}
const plannerList = (p, setKey) => {
  if (Array.isArray(p)) return p;
  if (p[setKey]) return p[setKey];
  const k = Object.keys(p).find(x => x.toLowerCase() === String(setKey).toLowerCase());
  return k ? p[k] : null;
};
// Lo que el usuario ya ha enseñado: { TFTSet19: { v: '02', map: { '43f': 'DA_Zeri19' } } }
const learnedFile = dataDir => path.join(dataDir, 'tft-codes-learned.json');
function readLearned(dataDir) { try { return JSON.parse(fs.readFileSync(learnedFile(dataDir), 'utf8')); } catch { return {}; } }
function learn(dataDir, setKey, version, map) {
  if (!/^TFTSet\d+\w*$/.test(String(setKey))) throw new Error('Set no válido');
  const all = readLearned(dataDir);
  const cur = all[setKey] || { v: version || '02', map: {} };
  for (const [k, v] of Object.entries(map || {})) if (/^[0-9a-f]{2,3}$/i.test(k) && v) cur.map[k.toLowerCase()] = String(v);
  if (version) cur.v = version;
  all[setKey] = cur; fs.writeFileSync(learnedFile(dataDir), JSON.stringify(all, null, 2));
  return cur;
}
// Tabla oficial: CommunityDragon o, si aún no tiene el set, la que trae el propio cliente de TFT abierto
async function officialTable(dataDir, setKey, fromClient) {
  let list = null;
  try { list = plannerList(await loadPlanner(dataDir), setKey) || plannerList(await loadPlanner(dataDir, true), setKey); } catch {}
  if (!list && fromClient) { try { const t = await fromClient(); if (t) list = plannerList(t, setKey); } catch {} }
  return list;
}
async function decodeTeam(dataDir, code, fromClient) {
  const m = String(code || '').trim().match(/^([0-9A-Fa-f]{2})([0-9A-Fa-f]+?)(TFTSet\d+\w*)$/);
  if (!m) throw new Error('Eso no parece un código del planificador de equipos (debe terminar en «TFTSet» y un número)');
  const [, version, body, setKey] = m;
  const width = version === '01' ? 2 : 3;                    // v01: 2 cifras por casilla; v02 (Set 18+): 3 cifras
  const list = await officialTable(dataDir, setKey, fromClient);
  const byCode = new Map((list || []).map(e => [+e.team_planner_code, e]));
  const learned = (readLearned(dataDir)[setKey] || {}).map || {};
  const units = [];
  for (let i = 0; i + width <= body.length; i += width) {
    const hex = body.slice(i, i + width).toLowerCase(), n = parseInt(hex, 16); if (!n) continue;
    const e = byCode.get(n);
    if (e) units.push({ id: e.character_id, name: e.display_name, code: hex });
    else if (learned[hex]) units.push({ id: learned[hex], name: '', code: hex, learned: true });
    else units.push({ id: null, name: '', code: hex });
  }
  if (!units.length) throw new Error('El código no contiene campeones');
  return { set: setKey, version, units, official: !!list };
}
async function encodeTeam(dataDir, ids, setNumber, fromClient) {
  const p = await loadPlanner(dataDir).catch(() => ({}));
  const keys = Array.isArray(p) ? [] : Object.keys(p);
  const want = `TFTSet${setNumber}`;
  const learnedAll = readLearned(dataDir);
  let list = await officialTable(dataDir, want, fromClient), setKey = want;
  if (!list && !learnedAll[want]) { setKey = keys.filter(k => /^TFTSet\d+$/i.test(k)).sort((a, b) => +b.slice(6) - +a.slice(6))[0]; list = setKey ? plannerList(p, setKey) : null; }
  const byId = new Map((list || []).map(e => [e.character_id, +e.team_planner_code]));
  const byCore = new Map((list || []).map(e => [coreId(e.character_id), +e.team_planner_code]));
  const learned = learnedAll[setKey] || { v: '02', map: {} };
  const rev = new Map(Object.entries(learned.map).map(([hex, id]) => [id, parseInt(hex, 16)]));
  const revCore = new Map(Object.entries(learned.map).map(([hex, id]) => [coreId(id), parseInt(hex, 16)]));
  const codes = ids.map(id => byId.get(id) || byCore.get(coreId(id)) || rev.get(id) || revCore.get(coreId(id))).filter(Boolean).slice(0, 10);
  if (!codes.length) throw new Error('Todavía no conozco los códigos de estos campeones. Importa antes algún código de MetaTFT que los lleve.');
  const width = list ? (+(setKey.match(/\d+/) || [0])[0] >= 18 ? 3 : 2) : (learned.v === '01' ? 2 : 3);
  while (codes.length < 10) codes.push(0);
  return (width === 3 ? '02' : '01') + codes.map(n => n.toString(16).padStart(width, '0')).join('') + setKey;
}

// "TFT19_Elise", "DA_Elise19" → "elise" (los datos de CommunityDragon y los oficiales usan ids distintos)
function coreId(id) { return String(id || '').replace(/^(TFT\d*_|DA_)/i, '').replace(/\d+$/, '').toLowerCase(); }

module.exports = { get, decodeTeam, encodeTeam, coreId, learn };
