// Off Deck — widget "Mis comps" (TFT)
'use strict';
(() => {
  const { esc, editing } = window.OD;
  const ROWS = 4, COLS = 7;
  const TIERS = ['S', 'A', 'B', 'C'];
  const ITEM_TABS = [['full', 'Completos'], ['base', 'Componentes'], ['emblem', 'Emblemas'], ['artifact', 'Artefactos'], ['radiant', 'Radiantes'], ['set', 'Del set']];
  const STYLE = { 1: 'bronze', 2: 'silver', 3: 'silver', 4: 'gold', 5: 'gold', 6: 'prism' };
  // Guías de subida de nivel típicas (como las de MetaTFT): nivel → ronda en la que subir
  const LEVEL_PRESETS = {
    fast8: { name: 'Fast 8 (estándar)', steps: [[4, '2-1'], [5, '2-5'], [6, '3-2'], [7, '3-5'], [8, '4-2', 'Rolldown'], [9, '5-1']] },
    fast9: { name: 'Fast 9', steps: [[4, '2-1'], [5, '2-5'], [6, '3-2'], [7, '3-5'], [8, '4-1'], [9, '4-5', 'Rolldown']] },
    lvl7: { name: 'Reroll 3 de coste (nivel 7)', steps: [[4, '2-1'], [5, '2-5'], [6, '3-2'], [7, '3-5', 'Slowroll con +50'], [8, '5-1']] },
    lvl6: { name: 'Reroll 2 de coste (nivel 6)', steps: [[4, '2-1'], [5, '2-5'], [6, '3-1', 'Slowroll con +50'], [7, '4-1'], [8, '4-5']] },
    lvl5: { name: 'Reroll 1 de coste (nivel 5)', steps: [[4, '2-1'], [5, '2-5', 'Slowroll con +50'], [6, '3-5'], [7, '4-1'], [8, '4-5']] },
  };
  const levelsOf = c => (c.levels || []).filter(l => l.lvl && l.stage);
  const levelStrip = (c, cur) => {
    const ls = levelsOf(c); if (!ls.length) return '';
    const next = cur ? ls.find(l => l.lvl > cur) : null;
    return `<div class="tc-levels">${ls.map(l => `<span class="tc-lv${cur && l.lvl <= cur ? ' done' : ''}${next === l ? ' next' : ''}" title="${esc(l.note || '')}"><b>${l.lvl}</b>${esc(l.stage)}${l.note ? `<em>${esc(l.note)}</em>` : ''}</span>`).join('')}</div>`;
  };

  // Datos compartidos por todos los widgets de comps
  let tftData = null, tftLoading = null;
  const byId = {};
  function loadData(ctx, refresh) {
    if (tftData && !refresh) return Promise.resolve(tftData);
    if (tftLoading && !refresh) return tftLoading;
    tftLoading = ctx.api('/api/tft' + (refresh ? '?refresh' : '')).then(d => {
      tftData = d;
      for (const k of Object.keys(byId)) delete byId[k];
      for (const c of d.champions) byId[c.id] = c;
      for (const i of d.items) byId[i.id] = i;
      return d;
    }).finally(() => { tftLoading = null; });
    return tftLoading;
  }
  const traitByName = name => tftData && tftData.traits.find(t => t.name === name);

  // Sinergias activas de una comp (los emblemas suman +1 a su sinergia)
  function traitsOf(comp) {
    const count = {};
    const seen = new Set();
    for (const u of comp.units || []) {
      const c = byId[u.id]; if (!c || seen.has(u.id)) continue;
      seen.add(u.id);
      for (const t of c.traits) count[t] = (count[t] || 0) + 1;
    }
    for (const u of comp.units || []) for (const it of u.items || []) {
      const i = byId[it]; if (!i || i.kind !== 'emblem') continue;
      for (const tid of i.traits || []) { const t = tftData.traits.find(x => x.id === tid); if (t) count[t.name] = (count[t.name] || 0) + 1; }
    }
    return Object.entries(count).map(([name, n]) => {
      const t = traitByName(name) || { name, effects: [] };
      const reached = t.effects.filter(e => e.min <= n).pop();
      const next = t.effects.find(e => e.min > n);
      return { name, n, icon: t.icon, active: !!reached, style: reached ? (STYLE[reached.style] || 'bronze') : '', next: next ? next.min : null };
    }).sort((a, b) => (b.active - a.active) || ['prism', 'gold', 'silver', 'bronze', ''].indexOf(a.style) - ['prism', 'gold', 'silver', 'bronze', ''].indexOf(b.style) || b.n - a.n);
  }

  const unitTile = (u, small) => {
    const c = byId[u.id]; if (!c) return '';
    return `<div class="tc-unit cost${c.cost}${small ? ' sm' : ''}" title="${esc(c.name)}">
      <img src="${esc(c.icon)}" alt="${esc(c.name)}" loading="lazy">
      ${u.star ? '<i class="tc-star">★★★</i>' : ''}${u.carry ? '<i class="tc-carry">👑</i>' : ''}
      ${!small ? `<span class="tc-uname">${esc(c.name)}</span>` : ''}
      ${(u.items || []).length ? `<div class="tc-items">${u.items.map(i => byId[i] ? `<img src="${esc(byId[i].icon)}" alt="${esc(byId[i].name)}" title="${esc(byId[i].name)}">` : '').join('')}</div>` : ''}
    </div>`;
  };
  function boardHtml(comp, selectable) {
    const at = {};
    (comp.units || []).forEach((u, i) => { if (u.pos) at[u.pos.r + ',' + u.pos.c] = { u, i }; });
    let h = '';
    for (let r = 0; r < ROWS; r++) {
      h += `<div class="hx-row${r % 2 ? ' odd' : ''}">`;
      for (let c = 0; c < COLS; c++) {
        const cell = at[r + ',' + c];
        const ch = cell && byId[cell.u.id];
        h += `<div class="hx${ch ? ' cost' + ch.cost : ''}" data-r="${r}" data-c="${c}">${ch ? `<img src="${esc(ch.icon)}" alt="${esc(ch.name)}">${cell.u.star ? '<i>★</i>' : ''}` : ''}</div>`;
      }
      h += '</div>';
    }
    return `<div class="hx-board${selectable ? ' edit' : ''}">${h}</div>`;
  }
  const traitChips = comp => traitsOf(comp).map(t => `<span class="tc-trait ${t.style || 'off'}" title="${esc(t.name)}${t.next ? ' · siguiente: ' + t.next : ''}">
      ${t.icon ? `<img src="${esc(t.icon)}" alt="">` : ''}<b>${t.n}</b><span>${esc(t.name)}</span></span>`).join('');

  window.WIDGETS.comps = {
    name: 'Mis comps (TFT)', desc: 'Tus composiciones de TFT con campeones, objetos y posiciones', size: [6, 4], min: [3, 2],
    create(el, cfg, ctx) {
      el.classList.add('tc');
      let comps = [], idx = 0, live = null;
      const offRank = ctx.on('tftrank', r => { const l = r && r.inGame && r.live && r.live.level ? r.live : null; if ((l && l.level) !== (live && live.level)) { live = l; paint(); } });
      const paint = () => {
        if (!tftData) { el.innerHTML = '<p class="hint">Cargando datos de TFT…</p>'; return; }
        if (!comps.length) {
          el.innerHTML = `<div class="empty"><span class="w-ico">♟️</span><button class="pick primary">Crear mi primera comp</button><small class="muted">${esc(tftData.setName)}</small></div>`;
          el.querySelector('button').onclick = () => ctx.openSettings();
          return;
        }
        idx = Math.max(0, Math.min(comps.length - 1, idx));
        const c = comps[idx];
        const hasBoard = (c.units || []).some(u => u.pos);
        el.innerHTML = `
          <div class="tc-head">
            <button class="tc-nav" data-nav="-1" aria-label="Anterior">‹</button>
            <div class="tc-title">${c.tier ? `<span class="tc-tier t${esc(c.tier)}">${esc(c.tier)}</span>` : ''}<b>${esc(c.name || 'Sin nombre')}</b>${c.plan ? `<small>${esc(c.plan)}</small>` : ''}</div>
            <span class="tc-count">${idx + 1}/${comps.length}</span>
            <button class="tc-nav" data-list aria-label="Lista de comps">≡</button>
            <button class="tc-nav" data-nav="1" aria-label="Siguiente">›</button>
          </div>
          <div class="tc-traits">${traitChips(c)}</div>
          ${levelStrip(c, live && live.level)}
          <div class="tc-main${hasBoard ? ' with-board' : ''}">
            <div class="tc-units">${(c.units || []).map(u => unitTile(u)).join('')}</div>
            ${hasBoard ? boardHtml(c) : ''}
          </div>
          ${c.notes ? `<p class="tc-notes">${esc(c.notes)}</p>` : ''}`;
        fitBoard();
      };
      // Tamaño de las casillas según el hueco disponible
      const fitBoard = () => {
        const b = el.querySelector('.tc-main .hx-board'); if (!b) return;
        const W = b.clientWidth, H = b.clientHeight;
        b.style.setProperty('--hxs', Math.max(18, Math.min(64, (W - 30) / 8, (H + 21) / (ROWS * 1.02))) + 'px');
      };
      const ro = new ResizeObserver(fitBoard); ro.observe(el);
      const load = async () => {
        try { await loadData(ctx); } catch (e) { el.innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
        try { comps = await ctx.api('/api/comps'); } catch { comps = []; }
        if (cfg.last) { const i = comps.findIndex(x => x.id === cfg.last); if (i >= 0) idx = i; }
        paint();
      };
      el.addEventListener('click', e => {
        if (editing()) return;
        const nav = e.target.closest('[data-nav]');
        if (nav) { idx = (idx + +nav.dataset.nav + comps.length) % comps.length; cfg.last = comps[idx].id; paint(); return; }
        if (e.target.closest('[data-list]')) {
          ctx.sheet('Mis comps', body => {
            body.classList.add('form');
            body.innerHTML = `<div class="tc-pick">${comps.map((c, i) => `<button class="pick" data-i="${i}">${c.tier ? `<span class="tc-tier t${esc(c.tier)}">${esc(c.tier)}</span>` : ''}<strong>${esc(c.name || 'Sin nombre')}</strong>
              <span class="tc-mini">${(c.units || []).slice(0, 9).map(u => byId[u.id] ? `<img src="${esc(byId[u.id].icon)}" alt="">` : '').join('')}</span></button>`).join('')}</div>`;
            body.onclick = ev => { const b = ev.target.closest('[data-i]'); if (!b) return; idx = +b.dataset.i; cfg.last = comps[idx].id; ctx.closeSheet(); paint(); };
          });
        }
      });
      const off = ctx.on('comps', load);
      load();
      return { destroy: () => { off(); offRank(); ro.disconnect(); } };
    },
    settings: compsEditor,
  };

  // ======================= RANGO Y LP =======================
  // Emblema propio (dibujado aquí, sin imágenes de Riot) con el color de cada liga
  const TIER_COL = { IRON: ['#6b6460', '#3b3633'], BRONZE: ['#c0805a', '#6e3f26'], SILVER: ['#c8d1db', '#6f7c8a'], GOLD: ['#f3c862', '#a06d1c'], PLATINUM: ['#62d2c4', '#21706a'],
    EMERALD: ['#3fd68a', '#11704a'], DIAMOND: ['#8fb6ff', '#3d4fb8'], MASTER: ['#d58cff', '#6b2aa3'], GRANDMASTER: ['#ff7a7a', '#9c1f2a'], CHALLENGER: ['#ffe58a', '#3a8ad6'],
    GRAY: ['#b8b8b8', '#5e5e5e'], GREEN: ['#7ee08a', '#2f7d3a'], BLUE: ['#7fb2ff', '#2d58b0'], PURPLE: ['#c99bff', '#6235a8'], ORANGE: ['#ffb35c', '#b0561a'] };
  const emblem = tier => {
    const [a, b] = TIER_COL[tier] || ['#555c6b', '#2a2f3a'], id = 'g' + Math.random().toString(36).slice(2, 7);
    const crown = ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(tier);
    return `<svg class="rk-emblem" viewBox="0 0 100 100"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <path d="M50 4 88 26v48L50 96 12 74V26z" fill="url(#${id})" stroke="rgba(255,255,255,.55)" stroke-width="2.5"/>
      <path d="M50 18 75 32v36L50 82 25 68V32z" fill="rgba(0,0,0,.22)" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>
      <path d="M50 30 63 50 50 70 37 50z" fill="${a}" stroke="rgba(255,255,255,.7)" stroke-width="1.5"/>
      ${crown ? `<path d="M30 12 40 22 50 8 60 22 70 12 66 28H34z" fill="${a}" stroke="rgba(255,255,255,.7)" stroke-width="1.5"/>` : ''}</svg>`;
  };
  const QUEUES = [['RANKED_TFT', 'Clasificatoria'], ['RANKED_TFT_DOUBLE_UP', 'Doble'], ['RANKED_TFT_TURBO', 'Hiperrápida']];
  window.WIDGETS.tftrank = {
    name: 'Rango TFT', desc: 'Tu liga, LP y últimas partidas (con el cliente abierto)', size: [3, 3], min: [2, 2],
    settings(body, cfg, ctx, close) {
      body.classList.add('form');
      const REG = [['euw1', 'Europa Oeste (EUW)'], ['eun1', 'Europa Nórdica y Este'], ['na1', 'Norteamérica'], ['la1', 'Latinoamérica Norte'], ['la2', 'Latinoamérica Sur'], ['br1', 'Brasil'], ['tr1', 'Turquía'], ['ru', 'Rusia'], ['me1', 'Oriente Medio'], ['oc1', 'Oceanía'], ['jp1', 'Japón'], ['kr', 'Corea'], ['sg2', 'Sudeste asiático'], ['tw2', 'Taiwán'], ['vn2', 'Vietnam']];
      ctx.api('/api/tft/rank').then(d => {
        const a = d.accountCfg || {};
        body.innerHTML = `<form class="btn-form">
          <label>Cola<select name="queue">${QUEUES.map(([v, t]) => `<option value="${v}" ${(cfg.queue || 'RANKED_TFT') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <p class="muted">Con el cliente nuevo de TFT, el rango se consulta en MetaTFT con tu Riot ID. Off Deck intenta averiguarlo solo; si no lo consigue, escríbelo aquí.</p>
          <div class="two"><label>Riot ID<input name="riotId" placeholder="Nombre#EUW" value="${a.name ? esc(a.name + '#' + a.tag) : ''}"></label>
          <label>Región<select name="platform">${REG.map(([v, t]) => `<option value="${v}" ${(a.platform || 'euw1') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
          <p class="muted rk-msg"></p><button class="pick primary">Guardar</button></form>`;
        const f = body.querySelector('form');
        f.onsubmit = async e => {
          e.preventDefault(); cfg.queue = f.queue.value; await ctx.save();
          const id = f.riotId.value.trim();
          if (id && (!a.name || id !== a.name + '#' + a.tag || f.platform.value !== a.platform)) {
            try { await ctx.api('/api/tft/account', { method: 'POST', body: JSON.stringify({ riotId: id, platform: f.platform.value }) }); }
            catch (err) { body.querySelector('.rk-msg').textContent = '⚠ ' + err.message; return; }
          }
          close();
        };
      }).catch(err => { body.textContent = err.message; });
    },
    create(el, cfg, ctx) {
      el.classList.add('rk');
      const off = ctx.on('tftrank', r => {
        const q = (r.queues || {})[cfg.queue || 'RANKED_TFT'];
        const hist = (r.history || []).filter(g => !cfg.queue || cfg.queue === 'RANKED_TFT' ? !g.queue || /RANKED_TFT$|^$/.test(g.queue) || g.placement : g.queue === cfg.queue).slice(0, 8);
        if (!q || !q.tier) {
          if (r.needAccount) {
            el.innerHTML = `<div class="rk-empty">${emblem('')}<b>¿Cuál es tu Riot ID?</b><small>Para leer tu rango en MetaTFT</small><button class="pick primary rk-acc">Ponerlo</button></div>`;
            el.querySelector('.rk-acc').onclick = () => ctx.openSettings();
            return;
          }
          el.innerHTML = `<div class="rk-empty">${emblem('')}<b>${r.connected || r.source ? 'Sin clasificar' : 'Abre TFT'}</b><small>${r.error ? esc(r.error) : r.connected || r.source ? 'Juega tus partidas de colocación' : 'Se lee del cliente de Riot de este PC'}</small><button class="linkish rk-why">¿Lo tienes abierto y no sale?</button></div>`;
          const why = el.querySelector('.rk-why');
          if (why) why.onclick = async () => {
            try {
              const d = await ctx.api('/api/tft/rank'), g = d.debug || {};
              ctx.sheet('Rango TFT · diagnóstico', b => {
                b.classList.add('form');
                b.innerHTML = `<p class="muted">Esto es lo que Off Deck ha encontrado en el PC. Si tienes TFT abierto y aun así no conecta, mándale a Claude una captura de esta pantalla.</p>
                  <p><b>Programas de Riot abiertos:</b> ${esc((g.processes || []).join(', ') || 'ninguno')}</p>
                  <p><b>Archivos lockfile:</b> ${esc((g.lockfiles || []).join(' · ') || 'ninguno')}</p>
                  <p><b>Intentos:</b> ${esc((g.tried || []).join(' · ') || 'ninguno')}</p>
                  <p><b>MetaTFT:</b> ${esc(g.meta || 'sin consultar')}${d.account ? ' · ' + esc(d.account) : ''}${g.metaKeys ? ' · ' + esc(g.metaKeys.join(', ')) : ''}</p>
                  ${g.metaRanked ? `<p style="font-size:11px;word-break:break-all"><b>ranked:</b> ${esc(g.metaRanked)}</p>` : ''}
                  ${g.metaMatch ? `<p style="font-size:11px;word-break:break-all"><b>partida:</b> ${esc(g.metaMatch)}</p>` : ''}
                  <p class="muted">Última búsqueda: ${g.at ? new Date(g.at).toLocaleTimeString('es-ES') : 'todavía no'}</p>`;
              });
            } catch (err) { ctx.toast(err.message); }
          };
          return;
        }
        const lp = q.rated ? q.lp : Math.max(0, Math.min(100, q.lp || 0));
        const last = (r.history || [])[0];
        const avg = hist.filter(g => g.placement).reduce((a, g, _, arr) => a + g.placement / arr.length, 0);
        el.innerHTML = `<div class="rk-top">${emblem(q.tier)}
            <div class="rk-info"><b>${esc(q.tierEs || q.tier)} ${esc(q.division || '')}</b>
              <span>${q.lp != null ? `${q.lp} ${q.rated ? 'puntos' : 'LP'}` : ''}${last && last.lpDelta != null && Date.now() - last.at < 3 * 3600e3 ? ` <em class="${last.lpDelta >= 0 ? 'up' : 'down'}">${last.lpDelta >= 0 ? '+' : ''}${last.lpDelta}</em>` : ''}</span>
              ${q.rated ? '' : `<i class="rk-bar"><u style="width:${lp}%"></u></i>`}
              <small>${(q.games || q.wins + q.losses) ? `${q.games || q.wins + q.losses} partidas` : ''}${avg ? ` · media ${avg.toFixed(1)}` : ''}${r.inGame ? ' · <b class="rk-live">EN PARTIDA</b>' : ''}${r.source ? ` · vía ${esc(r.source)}` : ''}</small></div></div>
          ${hist.length ? `<div class="rk-hist">${hist.map(g => `<span class="p${g.placement || 0}" title="${g.placement ? g.placement + 'º' : '?'}${g.lpDelta != null ? ' · ' + (g.lpDelta > 0 ? '+' : '') + g.lpDelta + ' LP' : ''}">${g.placement || '·'}</span>`).join('')}</div>` : ''}`;
      });
      return { destroy: off };
    },
  };

  // ======================= EDITOR =======================
  function compsEditor(body, cfg, ctx, done) {
    body.classList.add('form', 'tc-editor');
    let comps = [];
    const uid = () => Math.random().toString(36).slice(2, 9);
    const saveAll = () => ctx.api('/api/comps', { method: 'PUT', body: JSON.stringify(comps) }).catch(e => ctx.toast(e.message));

    const list = () => {
      body.innerHTML = `
        <div class="tc-setbar"><label>Set<select data-setpick>
            <option value="auto">Automático (el más reciente)</option>
            ${(tftData.sets || []).map(st => `<option value="${esc(st.key)}|${esc(st.mutator)}" ${tftData.manual && tftData.chosen && tftData.chosen.key === st.key ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}
          </select></label>
          <span class="muted">Usando <b>${esc(tftData.setName)}</b> · ${tftData.champions.length} campeones</span>
          <button class="linkish" data-refresh>Actualizar datos</button></div>
        ${tftData.noTraits ? '<p class="muted">Los datos oficiales de Riot de este set no dicen qué sinergias tiene cada campeón, así que de momento no se calcularán. Se activarán solas cuando CommunityDragon publique el set.</p>' : ''}
        <ul class="ev-list">${comps.map((c, i) => `<li><span class="bl-item">${c.tier ? `<span class="tc-tier t${esc(c.tier)}">${esc(c.tier)}</span>` : ''}<b>${esc(c.name || 'Sin nombre')}</b>
            <span class="tc-mini">${(c.units || []).slice(0, 8).map(u => byId[u.id] ? `<img src="${esc(byId[u.id].icon)}" alt="">` : '').join('')}</span></span>
          <span class="acts"><button data-up="${i}" aria-label="Subir">↑</button><button data-edit="${i}" aria-label="Editar">✎</button><button data-dup="${i}" aria-label="Duplicar">⧉</button><button data-del="${i}" aria-label="Borrar">✕</button></span></li>`).join('') || '<li class="hint">Aún no tienes comps guardadas.</li>'}</ul>
        <div class="row2"><button class="pick" data-import>📋 Importar código</button><button class="pick" data-new>＋ Nueva comp</button><button class="pick primary" data-done>Listo</button></div>`;
    };

    // Enseñar códigos: CommunityDragon todavía no publica la tabla del set nuevo, así que la primera vez
    // que aparece un campeón le preguntamos al usuario cuál es (lo ve en MetaTFT, en el mismo orden).
    const teachView = (r, code) => {
      const champs = [...tftData.champions].sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
      const opts = champs.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${c.cost})</option>`).join('');
      body.innerHTML = `<form class="btn-form tc-teach" onsubmit="return false">
        <p class="muted">Riot aún no ha publicado la tabla de códigos de <b>${esc(r.set)}</b>, así que Off Deck no sabe qué campeón es cada código. Dímelo <b>una sola vez</b>: mira la comp en MetaTFT y elige los campeones <b>en el mismo orden</b> en que aparecen. Los siguientes códigos se importarán solos.</p>
        ${r.units.map((u, i) => u.id ? `<div class="tc-teach-row known"><span>${i + 1}</span><b>${esc(u.name || u.id)}</b></div>` : `<label class="tc-teach-row"><span>${i + 1}</span><select data-code="${esc(u.code)}"><option value="">¿Qué campeón es?</option>${opts}</select></label>`).join('')}
        <div class="row2"><button type="button" class="pick" data-cancel>Cancelar</button><button type="button" class="pick primary" data-teach>Guardar y crear la comp</button></div>
        <p class="muted tc-imsg"></p></form>`;
      body.querySelector('[data-teach]').onclick = async () => {
        const map = {}; let missing = 0;
        body.querySelectorAll('select[data-code]').forEach(sel => { if (sel.value) map[sel.dataset.code] = sel.value; else missing++; });
        if (missing) { body.querySelector('.tc-imsg').textContent = `Faltan ${missing} por elegir`; return; }
        try {
          await ctx.api('/api/tft/learn', { method: 'POST', body: JSON.stringify({ set: r.set, version: r.version, map }) });
          const again = await ctx.api('/api/tft/import', { method: 'POST', body: JSON.stringify({ code }) });
          edit(null, { id: uid(), name: '', tier: '', plan: '', notes: '', levels: [], units: again.units.filter(u => u.known).map(u => ({ id: u.id, items: [] })) });
          ctx.toast('✔ Aprendido. Los próximos códigos con estos campeones se importan solos.');
        } catch (err) { body.querySelector('.tc-imsg').textContent = '⚠ ' + err.message; }
      };
    };

    // Importar un código del planificador (MetaTFT → "Copy team code", tactics.tools, el juego…)
    const importView = () => {
      body.innerHTML = `<form class="btn-form" onsubmit="return false">
        <p class="muted">En MetaTFT (o tactics.tools, Mobalytics…) abre una comp y pulsa <b>Copiar código del equipo</b>. Pégalo aquí: Off Deck crea la comp con sus campeones y luego puedes añadir objetos, posiciones y la guía de niveles.</p>
        <label>Código<textarea name="code" rows="2" placeholder="011138562C0E42392D4F00TFTSet16"></textarea></label>
        <div class="row2"><button type="button" class="pick" data-pastepc>Pegar desde el PC</button><button type="button" class="pick" data-cancel>Cancelar</button><button type="button" class="pick primary" data-doimport>Importar</button></div>
        <p class="muted tc-imsg"></p></form>`;
    };

    body.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || !body.querySelector('.ev-list')) return;
      const d = b.dataset;
      if (d.new != null) edit(null);
      else if (d.import != null) importView();
      else if (d.done != null) done();
      else if (d.edit != null) edit(+d.edit);
      else if (d.dup != null) { const c = JSON.parse(JSON.stringify(comps[+d.dup])); c.id = uid(); c.name += ' (copia)'; comps.splice(+d.dup + 1, 0, c); saveAll(); list(); }
      else if (d.up != null && +d.up > 0) { const i = +d.up; [comps[i - 1], comps[i]] = [comps[i], comps[i - 1]]; saveAll(); list(); }
      else if (d.del != null) {
        if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '¿?'; return; }
        comps.splice(+d.del, 1); saveAll(); list();
      } else if (d.refresh != null) {
        b.textContent = 'Actualizando…';
        try { await loadData(ctx, true); ctx.toast('Datos de TFT actualizados'); } catch (err) { ctx.toast(err.message); }
        list();
      }
    });

    body.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || body.querySelector('.ev-list') || body.querySelector('.tc-form')) return;
      const msg = body.querySelector('.tc-imsg'), ta = body.querySelector('[name=code]');
      if (b.dataset.cancel != null) return list();
      if (b.dataset.pastepc != null) { try { const r = await ctx.api('/api/clipboard'); ta.value = (r.text || '').trim(); } catch (err) { msg.textContent = err.message; } return; }
      if (b.dataset.doimport != null) {
        msg.textContent = 'Leyendo el código…';
        try {
          const r = await ctx.api('/api/tft/import', { method: 'POST', body: JSON.stringify({ code: ta.value }) });
          // Campeones cuyo código aún no conoce nadie (Set nuevo): se aprenden una vez y ya quedan guardados
          const toLearn = r.units.filter(u => !u.id && u.code);
          if (toLearn.length) { teachView(r, ta.value); return; }
          const unknown = r.units.filter(u => !u.known);
          const c = { id: uid(), name: '', tier: '', plan: '', notes: '', levels: [], units: r.units.filter(u => u.known).map(u => ({ id: u.id, items: [] })) };
          if (!c.units.length) { msg.textContent = `Son campeones de ${r.set}, pero tienes cargado ${tftData.setName}. Cambia el set arriba y vuelve a intentarlo.`; return; }
          if (unknown.length) ctx.toast(`${unknown.length} campeones no están en ${tftData.setName}: ${unknown.map(u => u.name).join(', ')}`);
          edit(null, c);
        } catch (err) { msg.textContent = '⚠ ' + err.message; }
      }
    });

    body.addEventListener('change', async e => {
      if (!e.target.matches('[data-setpick]')) return;
      const v = e.target.value;
      const [key, mutator] = v.split('|');
      try {
        const d = await ctx.api('/api/tft/set', { method: 'POST', body: JSON.stringify(v === 'auto' ? { auto: true } : { key, mutator }) });
        tftData = null; await loadData(ctx); ctx.toast('Ahora: ' + d.setName); list();
      } catch (err) { ctx.toast(err.message); }
    });

    const edit = (idx, seed) => {
      const c = seed || (idx == null ? { id: uid(), name: '', tier: '', plan: '', notes: '', levels: [], units: [] } : JSON.parse(JSON.stringify(comps[idx])));
      c.levels = c.levels || [];
      let sel = -1, costFilter = 0, query = '', itemTab = 'full';
      const render = () => {
        const champs = tftData.champions.filter(ch => (!costFilter || ch.cost === costFilter) &&
          (!query || ch.name.toLowerCase().includes(query) || ch.traits.some(t => t.toLowerCase().includes(query))));
        const inComp = new Set(c.units.map(u => u.id));
        const su = c.units[sel];
        body.innerHTML = `<form class="btn-form tc-form" onsubmit="return false">
          <div class="two">
            <label>Nombre<input name="name" value="${esc(c.name)}" maxlength="40" placeholder="Ej.: Jinx reroll"></label>
            <div class="two"><label>Nivel<select name="tier"><option value="">–</option>${TIERS.map(t => `<option ${c.tier === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
            <label>Plan<input name="plan" value="${esc(c.plan)}" maxlength="40" placeholder="Fast 8, reroll…"></label></div>
          </div>
          <div class="tc-traits">${traitChips(c) || '<span class="muted">Las sinergias aparecen al añadir campeones</span>'}</div>
          <div class="lbl">Tu equipo <small class="muted">(toca un campeón para ponerle objetos, ★★★, 👑 o colocarlo en el tablero)</small>
            <div class="tc-units edit">${c.units.map((u, i) => `<div class="tc-wrap${i === sel ? ' sel' : ''}" data-sel="${i}">${unitTile(u, true)}</div>`).join('') || '<span class="muted">Elige campeones abajo</span>'}</div></div>
          ${su ? `<div class="tc-unitpanel">
              <b>${esc(byId[su.id] ? byId[su.id].name : '')}</b>
              <button type="button" class="pick${su.star ? ' on' : ''}" data-star>★★★ objetivo</button>
              <button type="button" class="pick${su.carry ? ' on' : ''}" data-carry>👑 Carry</button>
              <button type="button" class="pick" data-clearpos ${su.pos ? '' : 'disabled'}>Quitar del tablero</button>
              <button type="button" class="pick danger" data-remove>Quitar</button>
              <div class="tc-cur-items">${(su.items || []).map((it, k) => byId[it] ? `<button type="button" data-rmitem="${k}" title="Quitar ${esc(byId[it].name)}"><img src="${esc(byId[it].icon)}" alt="${esc(byId[it].name)}"></button>` : '').join('')}${(su.items || []).length < 3 ? '<span class="muted">Elige hasta 3 objetos:</span>' : ''}</div>
              <div class="seg tabs">${ITEM_TABS.filter(([k]) => tftData.items.some(i => i.kind === k)).map(([k, t]) => `<button type="button" data-tab="${k}" class="${itemTab === k ? 'on' : ''}">${t}</button>`).join('')}</div>
              <div class="tc-grid items">${tftData.items.filter(i => i.kind === itemTab).map(i => `<button type="button" data-item="${esc(i.id)}" title="${esc(i.name)}"><img src="${esc(i.icon)}" alt="${esc(i.name)}" loading="lazy"></button>`).join('')}</div>
            </div>` : ''}
          <div class="lbl">Tablero <small class="muted">${su ? 'toca una casilla para colocar a ' + esc(byId[su.id].name) : '(opcional) elige un campeón de tu equipo y toca una casilla'}</small>${boardHtml(c, true)}</div>
          <div class="lbl">Campeones
            <div class="tc-filters"><input name="q" value="${esc(query)}" placeholder="Buscar por nombre o sinergia" autocomplete="off">
              <div class="seg">${[0, 1, 2, 3, 4, 5].map(n => `<button type="button" data-cost="${n}" class="${costFilter === n ? 'on' : ''}">${n || 'Todos'}</button>`).join('')}</div></div>
            <div class="tc-grid champs">${champs.map(ch => `<button type="button" data-champ="${esc(ch.id)}" class="cost${ch.cost}${inComp.has(ch.id) ? ' in' : ''}" title="${esc(ch.name)} · ${esc(ch.traits.join(', '))}">
              <img src="${esc(ch.icon)}" alt="" loading="lazy"><span>${esc(ch.name)}</span></button>`).join('')}</div></div>
          <div class="lbl">Cuándo subir de nivel
            <div class="tc-lvl-edit"><select data-lvlpreset><option value="">Elegir guía…</option>${Object.entries(LEVEL_PRESETS).map(([k, p]) => `<option value="${k}">${esc(p.name)}</option>`).join('')}<option value="none">Sin guía</option></select>
              ${c.levels.map((l, i) => `<div class="tc-lvl-row" data-li="${i}"><span>Nivel <input name="lvl" type="number" min="3" max="10" value="${esc(l.lvl)}"></span><span>en <input name="stage" value="${esc(l.stage)}" maxlength="5" placeholder="3-2"></span><input name="note" value="${esc(l.note || '')}" maxlength="24" placeholder="Nota (rolldown…)"><button type="button" data-lvldel="${i}" aria-label="Quitar">✕</button></div>`).join('')}
              <button type="button" class="linkish" data-lvladd>＋ Añadir nivel</button></div></div>
          <label>Notas<textarea name="notes" rows="3" placeholder="Cuándo jugarla, rolldown, aumentos que buscar…">${esc(c.notes)}</textarea></label>
          <button type="button" class="pick" data-export ${c.units.length ? '' : 'disabled'}>📋 Copiar código para el juego (al portapapeles del PC)</button>
          <div class="row2"><button type="button" class="pick" data-cancel>Cancelar</button><button type="button" class="pick primary" data-save>Guardar comp</button></div>
        </form>`;
        const q = body.querySelector('[name=q]');
        if (document.activeElement && document.activeElement.name === 'q') { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
      };
      const readFields = () => {
        const f = body.querySelector('form'); if (!f) return;
        c.name = f.elements.name.value.trim(); c.tier = f.elements.tier.value; c.plan = f.elements.plan.value.trim(); c.notes = f.elements.notes.value.trim();
        c.levels = [...f.querySelectorAll('.tc-lvl-row')].map(r => ({ lvl: Math.max(3, Math.min(10, +r.querySelector('[name=lvl]').value || 0)), stage: r.querySelector('[name=stage]').value.trim(), note: r.querySelector('[name=note]').value.trim() }));
      };
      body.onchange = e => {
        if (!e.target.matches('[data-lvlpreset]')) return;
        readFields();
        const p = LEVEL_PRESETS[e.target.value];
        c.levels = p ? p.steps.map(([lvl, stage, note]) => ({ lvl, stage, note: note || '' })) : e.target.value === 'none' ? [] : c.levels;
        if (p && !c.plan) c.plan = p.name.replace(/ \(.*\)/, '');
        render();
      };
      body.oninput = e => {
        if (e.target.name === 'q') { readFields(); query = e.target.value.trim().toLowerCase(); const pos = e.target.selectionStart; render(); const q = body.querySelector('[name=q]'); q.focus(); q.setSelectionRange(pos, pos); }
      };
      body.onclick = e => {
        const b = e.target.closest('button, .tc-wrap, .hx'); if (!b || !body.querySelector('.tc-form')) return;
        readFields();
        const d = b.dataset, su = c.units[sel];
        if (d.champ) {
          const i = c.units.findIndex(u => u.id === d.champ);
          if (i >= 0) { c.units.splice(i, 1); if (sel === i) sel = -1; else if (sel > i) sel--; }
          else if (c.units.length >= 12) { ctx.toast('Máximo 12 campeones'); return; }
          else { c.units.push({ id: d.champ, items: [] }); sel = c.units.length - 1; }
        } else if (d.sel != null) sel = sel === +d.sel ? -1 : +d.sel;
        else if (d.cost != null) costFilter = +d.cost;
        else if (d.tab) itemTab = d.tab;
        else if (d.item && su) { su.items = su.items || []; if (su.items.length >= 3) { ctx.toast('Máximo 3 objetos'); return; } su.items.push(d.item); }
        else if (d.rmitem != null && su) su.items.splice(+d.rmitem, 1);
        else if (d.star != null && su) su.star = !su.star;
        else if (d.carry != null && su) su.carry = !su.carry;
        else if (d.clearpos != null && su) delete su.pos;
        else if (d.remove != null && su) { c.units.splice(sel, 1); sel = -1; }
        else if (d.lvladd != null) { const last = c.levels[c.levels.length - 1]; c.levels.push({ lvl: last ? Math.min(10, last.lvl + 1) : 4, stage: '', note: '' }); }
        else if (d.lvldel != null) c.levels.splice(+d.lvldel, 1);
        else if (d.export != null) {
          ctx.api('/api/tft/export', { method: 'POST', body: JSON.stringify({ ids: c.units.map(u => u.id) }) })
            .then(r => ctx.api('/api/clipboard', { method: 'POST', body: JSON.stringify({ text: r.code }) }).then(() => ctx.toast('✔ Código copiado en el PC. En TFT: Planificador → Importar → Ctrl+V')))
            .catch(err => ctx.toast(err.message));
          return;
        }
        else if (d.r != null) {
          const r = +d.r, col = +d.c;
          const other = c.units.find(u => u.pos && u.pos.r === r && u.pos.c === col);
          if (su) { if (other && other !== su) { if (su.pos) other.pos = { ...su.pos }; else delete other.pos; } su.pos = { r, c: col }; }
          else if (other) { sel = c.units.indexOf(other); }
        } else if (d.cancel != null) { list(); return; }
        else if (d.save != null) {
          if (!c.name) c.name = (byId[(c.units.find(u => u.carry) || c.units[0] || {}).id] || { name: 'Mi comp' }).name;
          if (idx == null) comps.push(c); else comps[idx] = c;
          saveAll(); list(); return;
        } else return;
        render();
      };
      render();
    };

    body.innerHTML = '<p class="hint">Cargando datos de TFT…</p>';
    Promise.all([loadData(ctx), ctx.api('/api/comps')]).then(([, cs]) => { comps = cs || []; list(); })
      .catch(e => { body.innerHTML = `<p class="hint">${esc(e.message)}</p>`; });
  }
})();
