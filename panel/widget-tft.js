// Off Deck — widget "Mis comps" (TFT)
'use strict';
(() => {
  const { esc, editing } = window.OD;
  const ROWS = 4, COLS = 7;
  const TIERS = ['S', 'A', 'B', 'C'];
  const ITEM_TABS = [['full', 'Completos'], ['base', 'Componentes'], ['emblem', 'Emblemas'], ['artifact', 'Artefactos'], ['radiant', 'Radiantes'], ['set', 'Del set']];
  const STYLE = { 1: 'bronze', 2: 'silver', 3: 'silver', 4: 'gold', 5: 'gold', 6: 'prism' };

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
      let comps = [], idx = 0;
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
      return { destroy: () => { off(); ro.disconnect(); } };
    },
    settings: compsEditor,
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
        <div class="row2"><button class="pick" data-new>＋ Nueva comp</button><button class="pick primary" data-done>Listo</button></div>`;
    };

    body.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || !body.querySelector('.ev-list')) return;
      const d = b.dataset;
      if (d.new != null) edit(null);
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

    body.addEventListener('change', async e => {
      if (!e.target.matches('[data-setpick]')) return;
      const v = e.target.value;
      const [key, mutator] = v.split('|');
      try {
        const d = await ctx.api('/api/tft/set', { method: 'POST', body: JSON.stringify(v === 'auto' ? { auto: true } : { key, mutator }) });
        tftData = null; await loadData(ctx); ctx.toast('Ahora: ' + d.setName); list();
      } catch (err) { ctx.toast(err.message); }
    });

    const edit = idx => {
      const c = idx == null ? { id: uid(), name: '', tier: '', plan: '', notes: '', units: [] } : JSON.parse(JSON.stringify(comps[idx]));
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
          <label>Notas<textarea name="notes" rows="3" placeholder="Cuándo jugarla, rolldown, aumentos que buscar…">${esc(c.notes)}</textarea></label>
          <div class="row2"><button type="button" class="pick" data-cancel>Cancelar</button><button type="button" class="pick primary" data-save>Guardar comp</button></div>
        </form>`;
        const q = body.querySelector('[name=q]');
        if (document.activeElement && document.activeElement.name === 'q') { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
      };
      const readFields = () => {
        const f = body.querySelector('form'); if (!f) return;
        c.name = f.elements.name.value.trim(); c.tier = f.elements.tier.value; c.plan = f.elements.plan.value.trim(); c.notes = f.elements.notes.value.trim();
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
