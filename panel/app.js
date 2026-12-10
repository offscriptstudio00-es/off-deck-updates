// Off Deck — panel de la tablet
'use strict';
(() => {
  const $ = s => document.querySelector(s);
  const board = $('#board');
  const TOKEN_KEY = 'offdeck.token';
  const QUERY = new URLSearchParams(location.search);
  const DISPLAY_ID = QUERY.get('display') || '';
  const DESKTOP_EDITOR = QUERY.get('desktopEditor') === '1';
  const LAYOUT_KEY = DISPLAY_ID ? `offdeck.layout.${DISPLAY_ID}` : 'offdeck.layout';
  const PAGE_KEY = DISPLAY_ID ? `offdeck.page.${DISPLAY_ID}` : 'offdeck.page';
  const LAYOUT_QUERY = DISPLAY_ID ? `?display=${encodeURIComponent(DISPLAY_ID)}` : '';
  const layoutApiUrl = () => '/api/layout' + LAYOUT_QUERY;
  const CLIENT_ID = Math.random().toString(36).slice(2);
  const PANEL_VERSION = '1.15.0';   // se sincroniza con package.json: npm run sync-version
  const THEMES = [['noche', 'Noche'], ['cafe', 'Café'], ['papel', 'Papel'], ['neon', 'Neón'], ['bosque', 'Bosque'],
    ['minimal', 'Minimal'], ['minimal-negro', 'Minimal negro'], ['elegante', 'Elegante'], ['marfil', 'Marfil'], ['nordico', 'Nórdico']];
  const THEME_FONTS = { elegante: 'serif', marfil: 'serif', nordico: 'grotesk', minimal: 'grotesk', 'minimal-negro': 'grotesk' };

  // Medidas reales del área visible (después del zoom del monitor).
  function updateViewportMetrics() {
    const vv = window.visualViewport;
    const width = Math.round(vv?.width || window.innerWidth);
    const height = Math.round(vv?.height || window.innerHeight);
    document.documentElement.style.setProperty('--viewport-w', `${width}px`);
    document.documentElement.style.setProperty('--viewport-h', `${height}px`);
    document.documentElement.dataset.orientation = width >= height ? 'landscape' : 'portrait';
    document.documentElement.dataset.density = Math.min(width, height) < 600 ? 'compact' : 'normal';
  }
  updateViewportMetrics();
  window.addEventListener('resize', updateViewportMetrics, { passive: true });
  window.visualViewport?.addEventListener('resize', updateViewportMetrics, { passive: true });

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  let token = store.get(TOKEN_KEY) || '';
  let layout = null;
  let editing = false;
  const instances = new Map();   // id → { el, api }

  // ---------- eventos en tiempo real ----------
  const subs = new Map(), lastData = new Map();
  function emit(ev, data) { lastData.set(ev, data); (subs.get(ev) || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); }
  function on(ev, fn) {
    if (!subs.has(ev)) subs.set(ev, new Set());
    subs.get(ev).add(fn);
    if (lastData.has(ev)) { try { fn(lastData.get(ev)); } catch (e) { console.error(e); } }
    return () => subs.get(ev).delete(fn);
  }
  const conn = { online: false, pc: '', version: '' };
  const setConn = patch => { Object.assign(conn, patch); emit('conn', { ...conn }); waitingBanner(); };

  // ---------- API ----------
  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    });
    if (res.status === 401 && path !== '/api/pair') { showPair(); throw new Error('Esta tablet no está emparejada'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  }

  function makeCtx(w) {
    return {
      widgetId: w.id,
      displayId: DISPLAY_ID,
      get token() { return token; },
      api, on, toast,
      onConnection: fn => on('conn', fn),
      sheet: openSheet, closeSheet,
      save,
      openSettings: () => openSettings(w),
      pages: () => layout.pages.map(p => ({ id: p.id, name: p.name })),
      goPageId: id => { const i = layout.pages.findIndex(p => p.id === id); if (i >= 0 && i !== curPage && !editing && sheet.hidden) goPage(i); },
    };
  }

  // ---------- disposición ----------
  const uid = () => Math.random().toString(36).slice(2, 9);
  function defaultLayout() {
    return { theme: 'noche', cols: 12, rows: 7, pages: [{ id: uid(), name: 'Inicio', apps: '', widgets: DEFAULT_WIDGETS.map(w => ({ id: uid(), ...w, cfg: {} })) }] };
  }
  // Diseños antiguos (una sola pantalla) pasan a ser la página "Inicio"
  function normalize(l) {
    if (!l || (!Array.isArray(l.pages) && !Array.isArray(l.widgets))) return defaultLayout();
    if (!Array.isArray(l.pages)) l.pages = [{ id: uid(), name: 'Inicio', apps: '', widgets: l.widgets }];
    delete l.widgets;
    if (!l.pages.length) l.pages = defaultLayout().pages;
    for (const p of l.pages) { p.id = p.id || uid(); p.name = p.name || 'Página'; p.widgets = (p.widgets || []).filter(w => WIDGETS[w.type]); }
    return l;
  }
  async function loadLayout() {
    let l = null;
    try { l = await api(layoutApiUrl()); } catch (e) { if (/emparejada/.test(e.message)) return null; }
    if (!l) { try { l = JSON.parse(store.get(LAYOUT_KEY)); } catch {} }
    return normalize(l);
  }

  // ---------- páginas ----------
  let curPage = +store.get(PAGE_KEY) || 0;
  const pageEls = [];
  const cur = () => layout.pages[curPage] || layout.pages[0];
  const allWidgets = () => layout.pages.flatMap(p => p.widgets);
  const pageWith = id => layout.pages.find(p => p.widgets.some(w => w.id === id));
  // Los guardados van en cola y llevan la revisión: si otra pantalla guardó antes, se recarga su versión
  let saveTimer = 0, saveChain = Promise.resolve();
  function putLayout() {
    saveChain = saveChain.then(async () => {
      const sep = LAYOUT_QUERY ? '&' : '?';
      const res = await fetch(`${layoutApiUrl()}${sep}c=${CLIENT_ID}&rev=${layout.rev || 0}`, {
        method: 'PUT', body: JSON.stringify(layout),
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      });
      if (res.status === 409) {
        const fresh = await res.json();
        if (fresh && (Array.isArray(fresh.widgets) || Array.isArray(fresh.pages))) { layout = normalize(fresh); render(); toast('Se ha actualizado con los cambios de otra pantalla'); }
        return;
      }
      if (!res.ok) throw new Error();
      layout.rev = (await res.json()).rev;
      store.set(LAYOUT_KEY, JSON.stringify(layout));
    }).catch(() => toast('No se pudo guardar en el PC (guardado en la tablet)'));
    return saveChain;
  }
  function save() {
    store.set(LAYOUT_KEY, JSON.stringify(layout));
    clearTimeout(saveTimer);
    saveTimer = setTimeout(putLayout, 300);
  }
  // Guardado inmediato (lo usan los botones: el PC solo ejecuta botones ya guardados)
  function saveNow() {
    clearTimeout(saveTimer);
    store.set(LAYOUT_KEY, JSON.stringify(layout));
    return putLayout();
  }

  // ---------- render ----------
  function applyGrid() {
    board.style.setProperty('--cols', layout.cols);
    board.style.setProperty('--rows', layout.rows);
    applyTheme(autoTheme || layout.theme);
    applySkin();
  }
  function place(el, w) {
    el.style.gridColumn = `${w.x + 1} / span ${w.w}`;
    el.style.gridRow = `${w.y + 1} / span ${w.h}`;
  }
  function render() {
    for (const { api: a } of instances.values()) a && a.destroy && a.destroy();
    instances.clear();
    board.innerHTML = '';
    pageEls.length = 0;
    applyGrid();
    for (const p of layout.pages) {
      const pe = document.createElement('div');
      pe.className = 'page';
      pe.dataset.id = p.id;
      pe.setAttribute('aria-label', 'Página ' + p.name);
      board.appendChild(pe);
      pageEls.push(pe);
      // Página con máscara: un diseño de pantalla completa. Los widgets elegidos van en huecos
      // integrados en la propia máscara (abajo, o a la derecha en pantallas alargadas).
      const M = p.mask && window.MASKS && window.MASKS[p.mask.id];
      if (M) {
        pe.classList.add('mask-page');
        const slotted = p.widgets.filter(w => w.slot).sort((a, b) => String(a.slot).localeCompare(String(b.slot)));
        const fr = document.createElement('div');
        fr.className = `mk-frame skin-${p.mask.id}${slotted.length ? ' has-slots n-' + slotted.length : ''}`;
        const cfg = p.mask.cfg || (p.mask.cfg = {});
        if (cfg.color) fr.style.setProperty('--mk', cfg.color);
        fr.innerHTML = `<div class="mk-inner"><div class="mask mask-${p.mask.id}"></div>${slotted.length ? `<div class="mk-slots" style="--n:${slotted.length}">${slotted.map(w => `<div class="mk-slot" data-slot="${w.slot}"></div>`).join('')}</div>` : ''}</div>`;
        pe.appendChild(fr);
        const me = fr.querySelector('.mask');
        let a = null;
        try { a = M.create(me, cfg, makeCtx({ id: 'mask-' + p.id, type: 'mask', cfg })) || null; } catch (e) { me.textContent = 'Error en la máscara'; console.error(e); }
        instances.set('mask:' + p.id, { el: me, api: a });
        const gear = document.createElement('button'); gear.className = 'mask-gear'; gear.textContent = '⚙ Máscara · ' + M.name; pe.appendChild(gear);
        gear.onclick = () => openMaskSettings(p, M);
        for (const w of slotted) { const se = fr.querySelector(`.mk-slot[data-slot="${w.slot}"]`); mount(w, se); }
        for (const w of p.widgets) if (!w.slot) mount(w, pe);
        continue;
      }
      for (const w of p.widgets) mount(w, pe);
    }
    curPage = Math.min(curPage, layout.pages.length - 1);
    paintDots();
    goPage(curPage, false);
  }
  function openMaskSettings(p, M) {
    const c = p.mask.cfg || (p.mask.cfg = {});
    const DEF = Object.fromEntries(Object.entries(window.MASKS).map(([k, m]) => [k, m.color]));
    openSheet('Máscara · ' + M.name, body => {
      body.classList.add('form');
      body.innerHTML = `<form class="btn-form"><p class="muted">${M.desc || ''}</p>
        <label>Color principal<input type="color" name="color" value="${c.color || DEF[p.mask.id] || '#ff2d3d'}"></label>
        ${p.mask.id === 'reactor' ? `<label>Título de arriba<input name="title" value="${String(c.title || 'OFF DECK').replace(/"/g, '&quot;')}" maxlength="24"></label>` : ''}
        <button type="button" class="pick" data-wiz><strong>Cambiar máscara o widgets de dentro…</strong><span>Elige otro diseño y qué widgets van en sus huecos</span></button>
        <div class="row2"><button type="button" class="pick" data-reset>Color original</button><button type="button" class="pick danger" data-off>Quitar máscara</button><button class="pick primary">Guardar</button></div></form>`;
      const f = body.querySelector('form');
      f.querySelector('[data-wiz]').onclick = () => openMaskWizard(p);
      const syncSkin = () => { if (layout.skin && layout.skin.id === p.mask.id) { if (c.color) layout.skin.color = c.color; else delete layout.skin.color; } };
      f.querySelector('[data-reset]').onclick = () => { delete c.color; syncSkin(); render(); save(); closeSheet(); };
      f.querySelector('[data-off]').onclick = () => { removeMask(p); render(); save(); closeSheet(); };
      f.onsubmit = e => { e.preventDefault(); c.color = f.color.value; if (f.title) c.title = f.title.value.trim(); syncSkin(); render(); save(); closeSheet(); };
    });
  }

  // Quita la máscara de una página; los widgets que iban en sus huecos pasan a la cuadrícula si caben
  function removeMask(p) {
    delete p.mask;
    const slotted = p.widgets.filter(w => w.slot);
    p.widgets = p.widgets.filter(w => !w.slot);
    for (const w of slotted) {
      const def = WIDGETS[w.type]; let [ww, hh] = def.size; let spot = findSpot(ww, hh, p);
      if (!spot) { [ww, hh] = def.min; spot = findSpot(ww, hh, p); }
      if (!spot) continue;
      delete w.slot; Object.assign(w, spot, { w: ww, h: hh }); p.widgets.push(w);
    }
    if (layout.skin && !layout.pages.some(x => x.mask && x.mask.id === layout.skin.id)) delete layout.skin;
  }

  // Asistente: elegir máscara → elegir qué widgets van dentro → (opcional) mismo estilo en todas las páginas
  function openMaskWizard(page) {
    const MS = window.MASKS || {}, esc = window.OD.esc;
    let sel = (page.mask && MS[page.mask.id]) ? page.mask.id : Object.keys(MS)[0];
    const curSlots = page.widgets.filter(w => w.slot).sort((a, b) => String(a.slot).localeCompare(String(b.slot))).map(w => w.type);
    let touched = curSlots.length > 0;
    const types = Object.entries(WIDGETS).filter(([k]) => k !== 'pet').sort((a, b) => a[1].name.localeCompare(b[1].name, 'es'));
    const loose = page.widgets.filter(w => !w.slot);
    const opt = (v) => `<option value="">— vacío —</option>${types.map(([k, d]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}`;
    const defSlots = id => (MS[id].slots || []).filter(t => WIDGETS[t]);
    openSheet('Máscaras', body => {
      body.classList.add('form');
      body.innerHTML = `<p class="muted">1 · Elige un diseño. 2 · Elige qué widgets van <b>dentro</b> de la máscara: se colocan en sus huecos con el mismo estilo, nada flotando.</p>
        <div class="mw-gallery">${Object.entries(MS).map(([k, m]) => `<button type="button" class="mw-card skin-${k}${k === sel ? ' on' : ''}" data-id="${k}" style="--mk:${m.color}"><i class="mw-sw" style="background:${m.swatch}"><span></span><span></span><span></span></i><b>${esc(m.name)}</b><small>${esc(m.desc)}</small></button>`).join('')}</div>
        <form class="btn-form mw-form">
          <label>Color principal<input type="color" name="color"></label>
          <div class="mw-slots">${[1, 2, 3, 4].map(i => `<label>Hueco ${i}<select name="s${i}"></select></label>`).join('')}</div>
          <small class="muted">Deja huecos en «vacío» si quieres menos. Sin ningún widget, la máscara ocupa toda la pantalla.</small>
          <label class="check"><input type="checkbox" name="all" ${layout.skin || !page.mask ? 'checked' : ''}>Usar este estilo en todas las páginas (fondo, tarjetas, letra y colores a juego)</label>
          ${loose.length ? `<label class="check"><input type="checkbox" name="moveLoose" checked>Pasar ${loose.length === 1 ? 'el widget suelto' : `los ${loose.length} widgets sueltos`} de esta página a una página nueva</label>` : ''}
          <div class="row2">${page.mask ? '<button type="button" class="pick danger" data-none>Quitar máscara</button>' : ''}<button class="pick primary">Poner máscara</button></div>
        </form>`;
      const f = body.querySelector('form');
      const fillSlots = list => { for (let i = 1; i <= 4; i++) f.elements['s' + i].innerHTML = opt(list[i - 1] || ''); };
      const pick = id => {
        sel = id;
        body.querySelectorAll('.mw-card').forEach(c => c.classList.toggle('on', c.dataset.id === id));
        f.color.value = (page.mask && page.mask.id === id && page.mask.cfg && page.mask.cfg.color) || MS[id].color;
        if (!touched) fillSlots(defSlots(id));
      };
      fillSlots(touched ? curSlots : defSlots(sel)); pick(sel);
      body.querySelector('.mw-gallery').onclick = e => { const c = e.target.closest('.mw-card'); if (c) pick(c.dataset.id); };
      f.addEventListener('change', e => { if (/^s\d$/.test(e.target.name)) touched = true; });
      const none = f.querySelector('[data-none]');
      if (none) none.onclick = () => { removeMask(page); render(); save(); closeSheet(); toast('Máscara quitada'); };
      f.onsubmit = e => {
        e.preventDefault();
        const chosen = [1, 2, 3, 4].map(i => f.elements['s' + i].value).filter(Boolean);
        const pool = page.widgets.filter(w => w.slot);
        const slots = chosen.map((t, i) => {
          const j = pool.findIndex(w => w.type === t);
          const w = j >= 0 ? pool.splice(j, 1)[0] : { id: uid(), type: t, x: 0, y: 0, w: 1, h: 1, cfg: {} };
          w.slot = 's' + (i + 1); return w;
        });
        const old = page.mask && page.mask.id === sel ? page.mask.cfg || {} : {};
        const cfg = { ...old }; if (f.color.value.toLowerCase() !== MS[sel].color.toLowerCase()) cfg.color = f.color.value; else delete cfg.color;
        page.mask = { id: sel, cfg };
        let loosePage = null;
        if (loose.length && f.moveLoose && f.moveLoose.checked) {
          loosePage = { id: uid(), name: page.name + ' 2', apps: '', widgets: loose };
          layout.pages.splice(layout.pages.indexOf(page) + 1, 0, loosePage);
          page.widgets = slots;
        } else page.widgets = page.widgets.filter(w => !w.slot).concat(slots);
        if (f.all.checked) layout.skin = cfg.color ? { id: sel, color: cfg.color } : { id: sel };
        else delete layout.skin;
        curPage = layout.pages.indexOf(page);
        render(); save(); closeSheet();
        toast(loosePage ? `Máscara ${MS[sel].name} puesta · los widgets sueltos están en «${loosePage.name}»` : `Máscara ${MS[sel].name} puesta`);
      };
    });
  }

  // Estilo global de máscara: todas las páginas toman fondo, tarjetas, letra y colores de la máscara
  function applySkin() {
    const s = !autoTheme && layout.skin && window.MASKS && window.MASKS[layout.skin.id] ? layout.skin : null;
    const b = document.body;
    if (s) {
      b.dataset.skin = s.id;
      for (const v of THEME_VARS) b.style.removeProperty(v);
      board.style.removeProperty('--gap');
      if (s.color) b.style.setProperty('--mk', s.color); else b.style.removeProperty('--mk');
      if (s.id === 'sakura') loadFont('nunito');
      if (s.id === 'terminal') loadFont('mono');
      if (s.id === 'carbono' || s.id === 'minimal') loadFont('grotesk');
    } else { delete b.dataset.skin; b.style.removeProperty('--mk'); }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(b).getPropertyValue('--solid').trim() || '#0f1115';
  }
  function mount(w, pageEl) {
    if (!pageEl) pageEl = pageEls[layout.pages.indexOf(pageWith(w.id))] || pageEls[curPage];
    const def = WIDGETS[w.type];
    const el = document.createElement('section');
    el.className = 'widget w-' + w.type;
    el.dataset.id = w.id;
    el.setAttribute('aria-label', def.name);
    const body = document.createElement('div');
    body.className = 'w-body';
    el.appendChild(body);
    el.insertAdjacentHTML('beforeend',
      (def.fields || def.settings ? '<button class="w-gear" aria-label="Ajustes del widget">⚙</button>' : '') +
      '<button class="w-move" aria-label="Mover a otra página">⇄</button>' +
      '<button class="w-del" aria-label="Quitar widget">✕</button><button class="w-resize" data-edge="se" aria-label="Cambiar tamaño"></button>' +
      // Tiradores en todos los lados: se puede estirar o encoger desde arriba, abajo, izquierda o derecha
      '<span class="w-rs n" data-edge="n"></span><span class="w-rs s" data-edge="s"></span><span class="w-rs e" data-edge="e"></span><span class="w-rs w" data-edge="w"></span><span class="w-rs sw" data-edge="sw"></span><span class="w-rs nw" data-edge="nw"></span>');
    place(el, w);
    pageEl.appendChild(el);
    let a = null;
    try { a = def.create(body, w.cfg || (w.cfg = {}), makeCtx(w)) || null; }
    catch (e) { body.textContent = 'Error en el widget'; console.error(e); }
    instances.set(w.id, { el, api: a });
  }
  function remount(w) {
    const inst = instances.get(w.id);
    const pe = inst && inst.el.parentElement;
    if (inst) { inst.api && inst.api.destroy && inst.api.destroy(); inst.el.remove(); instances.delete(w.id); }
    mount(w, pe);
  }

  // ---------- geometría ----------
  function cellSize() {
    const pe = pageEls[curPage] || board;
    const cs = getComputedStyle(pe);
    const gap = parseFloat(cs.columnGap) || 0;
    const innerW = pe.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const innerH = pe.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    return { x: (innerW + gap) / layout.cols, y: (innerH + gap) / layout.rows };
  }
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  function fits(rect, ignoreId, page = cur()) {
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > layout.cols || rect.y + rect.h > layout.rows) return false;
    return !page.widgets.some(o => o.id !== ignoreId && !o.slot && overlaps(rect, o));
  }
  function findSpot(w, h, page = cur()) {
    for (let y = 0; y + h <= layout.rows; y++)
      for (let x = 0; x + w <= layout.cols; x++)
        if (fits({ x, y, w, h }, null, page)) return { x, y };
    return null;
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- edición: mover / redimensionar ----------
  let drag = null;
  board.addEventListener('pointerdown', e => {
    if (!editing) return;
    const el = e.target.closest('.widget');
    if (!el || el.closest('.mk-slot') || e.target.closest('.w-del') || e.target.closest('.w-gear') || e.target.closest('.w-move')) return;
    const w = allWidgets().find(x => x.id === el.dataset.id);
    const handle = e.target.closest('[data-edge]');
    const mode = handle ? 'resize' : 'move';
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const ghost = document.createElement('div');
    ghost.className = 'ghost';
    place(ghost, w);
    el.parentElement.appendChild(ghost);
    el.classList.add('dragging');
    drag = { el, w, mode, edge: handle ? handle.dataset.edge : '', ghost, sx: e.clientX, sy: e.clientY, cell: cellSize(), cand: { ...w }, moved: false, pid: e.pointerId };
    document.body.classList.add('w-dragging');
  });
  board.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pid) return;
    const { el, w, mode, ghost, cell } = drag;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (Math.abs(dx) + Math.abs(dy) > 8) drag.moved = true;
    const def = WIDGETS[w.type];
    let cand;
    if (mode === 'move') {
      el.style.transform = `translate(${dx}px, ${dy}px)`;
      cand = { ...w, x: clamp(w.x + Math.round(dx / cell.x), 0, layout.cols - w.w), y: clamp(w.y + Math.round(dy / cell.y), 0, layout.rows - w.h) };
    } else {
      const edge = drag.edge || 'se';
      cand = { ...w };
      const gx = Math.round(dx / cell.x), gy = Math.round(dy / cell.y);
      if (edge.includes('e')) cand.w = clamp(w.w + gx, def.min[0], layout.cols - w.x);
      if (edge.includes('s')) cand.h = clamp(w.h + gy, def.min[1], layout.rows - w.y);
      if (edge.includes('w')) { const nx = clamp(w.x + gx, 0, w.x + w.w - def.min[0]); cand.w = w.w + (w.x - nx); cand.x = nx; }
      if (edge.includes('n')) { const ny = clamp(w.y + gy, 0, w.y + w.h - def.min[1]); cand.h = w.h + (w.y - ny); cand.y = ny; }
      place(el, cand);
    }
    drag.cand = cand;
    place(ghost, cand);
    const ok = fits(cand, w.id);
    el.classList.toggle('invalid', !ok);
    ghost.classList.toggle('bad', !ok);
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    const { el, w, ghost, cand, moved, mode } = drag;
    el.style.transform = '';
    el.classList.remove('dragging', 'invalid');
    ghost.remove();
    drag = null;
    document.body.classList.remove('w-dragging');
    if (!moved) { place(el, w); if (mode === 'move') openSettings(w); return; }
    if (fits(cand, w.id)) {
      const resized = cand.w !== w.w || cand.h !== w.h;
      Object.assign(w, { x: cand.x, y: cand.y, w: cand.w, h: cand.h });
      place(el, w);
      if (resized) remount(w);
      save();
    } else { place(el, w); toast('Ahí no cabe'); }
  }
  board.addEventListener('pointerup', endDrag);
  board.addEventListener('pointercancel', endDrag);
  board.addEventListener('click', e => {
    const gear = e.target.closest('.w-gear');
    if (gear && editing) { openSettings(allWidgets().find(x => x.id === gear.closest('.widget').dataset.id)); return; }
    const mv = e.target.closest('.w-move');
    if (mv && editing) { openMove(allWidgets().find(x => x.id === mv.closest('.widget').dataset.id)); return; }
    const del = e.target.closest('.w-del');
    if (!del || !editing) return;
    const id = del.closest('.widget').dataset.id;
    const inst = instances.get(id);
    inst.api && inst.api.destroy && inst.api.destroy();
    inst.el.remove();
    instances.delete(id);
    const pg = pageWith(id);
    if (pg) pg.widgets = pg.widgets.filter(w => w.id !== id);
    save();
  });

  // ---------- páginas: deslizar, puntos, cambio automático ----------
  const dots = $('#dots');
  function paintDots() {
    const n = layout.pages.length;
    document.body.classList.toggle('multi', n > 1);
    dots.hidden = n < 2;
    dots.innerHTML = layout.pages.map((p, i) => `<button data-i="${i}" class="${i === curPage ? 'on' : ''}" aria-label="${p.name.replace(/"/g, '')}"><i></i></button>`).join('');
    dots.dataset.name = cur() ? cur().name : '';
  }
  function goPage(i, smooth = true) {
    i = Math.max(0, Math.min(layout.pages.length - 1, i));
    const changed = i !== curPage;
    curPage = i;
    store.set(PAGE_KEY, String(i));
    board.scrollTo({ left: i * board.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
    paintDots();
    if (changed) showPageName();
  }
  let nameTimer = 0;
  function showPageName() {
    if (layout.pages.length < 2) return;
    const n = $('#pageName');
    n.textContent = cur().name;
    n.classList.remove('hide');
    clearTimeout(nameTimer);
    nameTimer = setTimeout(() => n.classList.add('hide'), 1200);
  }
  dots.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { manualAt = Date.now(); goPage(+b.dataset.i); } });
  let scrollTimer = 0, manualAt = 0;
  board.addEventListener('scroll', () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const i = Math.round(board.scrollLeft / Math.max(1, board.clientWidth));
      if (i !== curPage && i < layout.pages.length) { curPage = i; store.set(PAGE_KEY, String(i)); manualAt = Date.now(); paintDots(); showPageName(); }
    }, 90);
  });
  window.addEventListener('resize', () => goPage(curPage, false));

  // Si una página tiene apps asociadas, salta a ella al usar esa app en el PC
  const normName = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let lastFg = '';
  on('obsclip', () => toast('🎬 Clip guardado'));
  const recentFg = [];
  let autoFrom = null;
  // Ventanas del propio sistema que no cuentan como "cambiar de app"
  const IGNORE_FG = /^(explorer|searchhost|shellexperiencehost|startmenuexperiencehost|lockapp|offdeck|electron|applicationframehost|taskmgr)$/;
  on('fg', d => {
    const name = normName(d.name);
    if (!name || name === lastFg) return;
    lastFg = name;
    if (!recentFg.includes(d.name)) { recentFg.unshift(d.name); recentFg.length = Math.min(recentFg.length, 14); }
    if (editing || !sheet.hidden || Date.now() - manualAt < 8000) return;
    const i = layout.pages.findIndex(p => String(p.apps || '').split(',').map(normName).some(a => a.length >= 3 && (name.includes(a) || a.includes(name))));
    if (i >= 0 && i !== curPage) { if (autoFrom == null) autoFrom = layout.pages[curPage] && layout.pages[curPage].id; goPage(i); }
    else if (i < 0 && autoFrom != null && layout.autoBack !== false) {
      // Al dejar esa app, vuelve a la página donde estabas (si no la has cambiado tú)
      const back = layout.pages.findIndex(p => p.id === autoFrom); autoFrom = null;
      if (back >= 0 && !IGNORE_FG.test(name)) goPage(back);
    }
  });

  function openPages() {
    const draft = layout.pages.map(p => ({ ...p }));
    openSheet('Páginas', body => {
      body.classList.add('form');
      const paint = () => {
        body.innerHTML = `<p class="muted">Desliza en el panel para pasar de una página a otra. Si escribes apps, el panel salta solo a esa página cuando las uses en el PC (por ejemplo: <i>League of Legends</i> para TFT, <i>obs64</i> para OBS).</p>
          <div class="pg-list">${draft.map((p, i) => `<div class="pg-row" data-i="${i}">
            <input name="name" value="${p.name.replace(/"/g, '&quot;')}" maxlength="20" aria-label="Nombre de la página">
            <span class="acts"><button data-up="${i}" aria-label="Subir">↑</button><button data-down="${i}" aria-label="Bajar">↓</button>${draft.length > 1 ? `<button data-del="${i}" aria-label="Borrar página">✕</button>` : ''}</span>
            <input class="pg-apps" name="apps" value="${String(p.apps || '').replace(/"/g, '&quot;')}" placeholder="Abrir al usar estas apps (opcional, separadas por comas)" aria-label="Apps que abren esta página">
            ${recentFg.length ? `<div class="pg-chips" style="grid-column:1/-1">${recentFg.filter(n => !IGNORE_FG.test(normName(n))).slice(0, 10).map(n => `<button type="button" class="chip" data-chip="${i}" data-app="${n.replace(/"/g, '&quot;')}">＋ ${n.replace(/</g, '&lt;')}</button>`).join('')}</div>` : ''}
            <button type="button" class="pick pg-mask" style="grid-column:1/-1" data-mwiz="${i}"><strong>${p.mask && window.MASKS[p.mask.id] ? 'Máscara · ' + window.MASKS[p.mask.id].name : 'Cuadrícula de widgets'}</strong><span>${p.mask ? 'Cambiar máscara o los widgets de dentro' : 'Poner una máscara (diseño completo con widgets integrados)'}</span></button>
            ${p.widgets.length ? `<small class="muted" style="grid-column:1/-1">${p.widgets.length} widget${p.widgets.length > 1 ? 's' : ''}${p.mask ? ` (${p.widgets.filter(w => w.slot).length} dentro de la máscara)` : ''}</small>` : ''}
          </div>`).join('')}</div>
          <label class="check"><input type="checkbox" name="autoBack" ${layout.autoBack !== false ? 'checked' : ''}>Al dejar de usar esa app, volver a la página en la que estaba</label>
          <p class="muted" style="font-size:12px">Toca una app de las que has usado hace poco para añadirla. Ej.: <i>League of Legends</i> para TFT, <i>obs64</i> para OBS.</p>
          <div class="row2"><button class="pick" data-add>＋ Nueva página</button><button class="pick primary" data-save>Guardar</button></div>`;
      };
      let autoBackDraft = layout.autoBack !== false;
      body.addEventListener('change', e => {
        if (e.target.name === 'autoBack') autoBackDraft = e.target.checked;
      });
      body.addEventListener('input', e => {
        const row = e.target.closest('.pg-row'); if (!row) return;
        draft[+row.dataset.i][e.target.name] = e.target.value;
      });
      body.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        const d = b.dataset;
        if (d.chip != null) { const p = draft[+d.chip]; const list = String(p.apps || '').split(',').map(x => x.trim()).filter(Boolean); if (!list.includes(d.app)) list.push(d.app); p.apps = list.join(', '); paint(); return; }
        if (d.add != null) { draft.push({ id: uid(), name: 'Página ' + (draft.length + 1), apps: '', widgets: [] }); paint(); }
        else if (d.up != null && +d.up > 0) { const i = +d.up; [draft[i - 1], draft[i]] = [draft[i], draft[i - 1]]; paint(); }
        else if (d.down != null && +d.down < draft.length - 1) { const i = +d.down; [draft[i + 1], draft[i]] = [draft[i], draft[i + 1]]; paint(); }
        else if (d.del != null) {
          const p = draft[+d.del];
          if (p.widgets.length && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '¿Borrar?'; return; }
          draft.splice(+d.del, 1); paint();
        } else if (d.save != null || d.mwiz != null) {
          for (const p of draft) { p.name = (p.name || '').trim() || 'Página'; p.apps = (p.apps || '').trim(); }
          const curId = cur().id;
          layout.pages = draft; layout.autoBack = autoBackDraft;
          curPage = Math.max(0, layout.pages.findIndex(p => p.id === curId));
          if (d.mwiz != null) { const p = draft[+d.mwiz]; curPage = layout.pages.indexOf(p); render(); save(); openMaskWizard(p); return; }
          render(); save(); closeSheet();
        }
      });
      paint();
    });
  }

  function openMove(w) {
    const from = pageWith(w.id);
    openSheet('Mover a…', body => {
      layout.pages.forEach((p, i) => {
        if (p === from) return;
        const b = document.createElement('button');
        b.className = 'pick';
        b.innerHTML = '<strong></strong><span></span>';
        b.querySelector('strong').textContent = p.name;
        b.querySelector('span').textContent = `${p.widgets.length} widgets`;
        b.onclick = () => {
          let spot = findSpot(w.w, w.h, p), size = [w.w, w.h];
          if (!spot) { size = WIDGETS[w.type].min; spot = findSpot(size[0], size[1], p); }
          if (!spot) { toast(`No queda hueco en "${p.name}"`); return; }
          from.widgets = from.widgets.filter(x => x.id !== w.id);
          Object.assign(w, spot, { w: size[0], h: size[1] });
          p.widgets.push(w);
          closeSheet(); render(); save(); goPage(i);
        };
        body.appendChild(b);
      });
      if (layout.pages.length < 2) body.innerHTML = '<p class="muted">Solo tienes una página. Crea otra en Menú → Páginas.</p>';
    });
  }

  // ---------- menú ----------
  const toolbar = $('#toolbar');
  if (store.get('offdeck.toolbarTop')) toolbar.classList.add('top');   // la barra recuerda si la pusiste arriba
  $('#menuBtn').addEventListener('click', () => { toolbar.hidden = !toolbar.hidden; });
  toolbar.addEventListener('click', e => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'edit') setEditing(!editing);
    if (act === 'add') openAdd();
    if (act === 'theme') openThemes();
    if (act === 'rest') openRestSettings();
    if (act === 'auto') openAutomations();
    if (act === 'pages') openPages();
    if (act === 'masks') openMaskWizard(cur());
    if (act === 'fullscreen') toggleFullscreen();
    if (act === 'server' && window.OffDeckApp) window.OffDeckApp.changeServer();
    if (act === 'close') { setEditing(false); toolbar.hidden = true; }
    if (act === 'dock') { const top = !toolbar.classList.contains('top'); toolbar.classList.toggle('top', top); store.set('offdeck.toolbarTop', top ? '1' : ''); }
  });
  let pendingReload = false;
  async function reloadLayout() {
    pendingReload = false;
    const l = await loadLayout();
    if (l) { layout = l; render(); }
  }
  function setEditing(on) {
    editing = on;
    if (!on && pendingReload) reloadLayout();
    document.body.classList.toggle('editing', on);
    const b = toolbar.querySelector('[data-act="edit"]');
    b.textContent = on ? 'Listo' : 'Editar';
    b.classList.toggle('on', on);
    paintDots();
    if (on && !store.get('offdeck.editHint2')) { store.set('offdeck.editHint2', '1'); toast('Arrastra para mover · tira de los bordes o esquinas para cambiar el tamaño · ⇅ mueve esta barra'); }
  }
  function toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => toast('El navegador no permite pantalla completa'));
    else document.exitFullscreen?.();
  }

  // ---------- hojas ----------
  const sheet = $('#sheet');
  let onSheetClose = null;
  function openSheet(title, build, onClose) {
    if (!sheet.hidden) closeSheet();
    $('#sheetTitle').textContent = title;
    const old = $('#sheetBody');
    const body = old.cloneNode(false);           // nodo limpio, sin eventos anteriores
    body.className = 'sheet-body';
    body.removeAttribute('style');
    old.replaceWith(body);
    onSheetClose = onClose || null;
    build(body);
    sheet.hidden = false;
  }
  function closeSheet() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    const f = onSheetClose; onSheetClose = null;
    if (f) f();
    if (pendingReload && !editing) reloadLayout();
  }
  sheet.addEventListener('click', e => {
    if (e.target === sheet || e.target.closest('[data-act="sheet-close"]')) closeSheet();
  });

  function openAdd() {
    openSheet('Añadir widget', body => {
      for (const [type, def] of Object.entries(WIDGETS).sort(([a], [b]) => a === 'pet' ? -1 : b === 'pet' ? 1 : 0)) {
        const b = document.createElement('button');
        b.className = 'pick';
        b.innerHTML = '<strong></strong><span></span>';
        b.querySelector('strong').textContent = def.name;
        b.querySelector('span').textContent = def.desc;
        b.onclick = () => addWidget(type);
        body.appendChild(b);
      }
      const reset = document.createElement('button');
      reset.className = 'pick ghost-pick';
      reset.innerHTML = '<strong>Diseño por defecto</strong><span>Vuelve a colocar los widgets de serie (se pierden los cambios)</span>';
      reset.onclick = () => {
        if (reset.dataset.sure) { const theme = layout.theme; layout = defaultLayout(); layout.theme = theme; render(); save(); closeSheet(); }
        else { reset.dataset.sure = '1'; reset.querySelector('strong').textContent = '¿Seguro? Toca otra vez'; }
      };
      body.appendChild(reset);
    });
  }
  function addWidget(type) {
    const def = WIDGETS[type];
    let [w, h] = def.size;
    let spot = findSpot(w, h);
    if (!spot) { [w, h] = def.min; spot = findSpot(w, h); }
    if (!spot) { toast('No queda hueco. Quita o encoge algún widget.'); return; }
    const item = { id: uid(), type, ...spot, w, h, cfg: {} };
    cur().widgets.push(item);
    mount(item, pageEls[curPage]);
    save();
    closeSheet();
    if (!editing) setEditing(true);
  }

  // ---------- temas personalizados ----------
  const FONTS = {
    system: ['Del sistema', 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', null],
    nunito: ['Redondeada', '"Nunito", system-ui, sans-serif', 'Nunito:wght@300;400;600;700'],
    grotesk: ['Moderna', '"Space Grotesk", system-ui, sans-serif', 'Space+Grotesk:wght@300;400;600;700'],
    serif: ['Clásica', '"Playfair Display", Georgia, serif', 'Playfair+Display:wght@400;600;700'],
    mono: ['Código', '"JetBrains Mono", ui-monospace, monospace', 'JetBrains+Mono:wght@300;400;600'],
    hand: ['A mano', '"Caveat", "Comic Sans MS", cursive', 'Caveat:wght@400;600;700'],
  };
  const THEME_VARS = ['--bg', '--solid', '--card', '--card-border', '--text', '--muted', '--accent', '--accent-ink', '--radius', '--blur', '--font'];
  const hexRgb = h => { const n = parseInt(String(h || '#000').slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const lum = h => { const [r, g, b] = hexRgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const rgba = (h, a) => `rgba(${hexRgb(h).join(',')},${a})`;
  const loadedFonts = new Set();
  function loadFont(key) {
    const f = FONTS[key]; if (!f || !f[2] || loadedFonts.has(key)) return;
    loadedFonts.add(key);
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = `https://fonts.googleapis.com/css2?family=${f[2]}&display=swap`;
    document.head.appendChild(l);
  }
  function newCustomTheme() {
    return { id: Math.random().toString(36).slice(2, 8), name: 'Mi tema', bgStyle: 'gradient', bg1: '#1b2030', bg2: '#0f1115', image: '', dim: 0.35,
      accent: '#ffb454', text: '#e9ecf2', card: '#ffffff', cardAlpha: 0.06, blur: 14, radius: 22, gap: 14, font: 'system' };
  }
  function themeVars(t) {
    const light = lum(t.bgStyle === 'image' ? '#000000' : t.bg1) > 0.45;
    let bg = t.bg1;
    if (t.bgStyle === 'gradient') bg = `linear-gradient(160deg, ${t.bg1} 0%, ${t.bg2} 100%)`;
    if (t.bgStyle === 'image' && t.image) {
      const url = '/api/image/' + t.image + (token ? '?k=' + encodeURIComponent(token) : '');
      bg = `linear-gradient(rgba(0,0,0,${t.dim}), rgba(0,0,0,${t.dim})), url("${url}") center / cover no-repeat`;
    }
    return {
      base: light ? 'papel' : 'noche',
      vars: {
        '--bg': bg, '--solid': t.bg1,
        '--card': rgba(t.card, t.cardAlpha), '--card-border': rgba(t.text, 0.1),
        '--text': t.text, '--muted': `color-mix(in srgb, ${t.text} 60%, transparent)`,
        '--accent': t.accent, '--accent-ink': lum(t.accent) > 0.4 ? '#1a1206' : '#ffffff',
        '--radius': t.radius + 'px', '--blur': t.blur + 'px', '--font': (FONTS[t.font] || FONTS.system)[1],
      },
      gap: t.gap,
    };
  }
  function applyTheme(id, preview) {
    const t = preview || (String(id).startsWith('custom:') ? (layout.myThemes || []).find(x => 'custom:' + x.id === id) : null);
    for (const v of THEME_VARS) document.body.style.removeProperty(v);
    board.style.removeProperty('--gap');
    if (t) {
      const tv = themeVars(t);
      document.body.dataset.theme = tv.base;
      for (const [k, v] of Object.entries(tv.vars)) document.body.style.setProperty(k, v);
      board.style.setProperty('--gap', tv.gap + 'px');
      loadFont(t.font);
    } else {
      document.body.dataset.theme = THEMES.some(([k]) => k === id) ? id : 'noche';
      if (THEME_FONTS[id]) loadFont(THEME_FONTS[id]);
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.body).getPropertyValue('--solid').trim() || '#0f1115';
  }

  function openThemes() {
    openSheet('Tema', body => {
      delete document.body.dataset.skin;
      if (layout.skin && window.MASKS[layout.skin.id]) body.insertAdjacentHTML('beforeend', `<p class="muted skin-note" style="grid-column:1/-1">Ahora todas las páginas usan el estilo de la máscara <b>${window.MASKS[layout.skin.id].name}</b>. Si eliges un tema, se quita ese estilo (la máscara se queda en su página).</p>`);
      const swatchFor = id => {
        applyTheme(id);
        const cs = getComputedStyle(document.body);
        return { bg: cs.getPropertyValue('--bg'), accent: cs.getPropertyValue('--accent') };
      };
      const card = (id, name, editable) => {
        const b = document.createElement('button');
        b.className = 'pick' + (layout.theme === id ? ' active' : '');
        const sw = swatchFor(id);
        b.innerHTML = `<div class="swatch" style="background:${sw.bg.replace(/"/g, "'")};box-shadow:inset 0 -14px 0 ${sw.accent}"></div><strong></strong>${editable ? '<span class="edit-theme" role="button" aria-label="Editar tema">✎ Editar</span>' : ''}`;
        b.querySelector('strong').textContent = name;
        b.onclick = e => {
          if (e.target.closest('.edit-theme')) { openThemeEditor((layout.myThemes || []).find(x => 'custom:' + x.id === id)); return; }
          layout.theme = id; delete layout.skin; applyGrid(); save();
          const n = body.querySelector('.skin-note'); if (n) n.remove();
          body.querySelectorAll('.pick').forEach(p => p.classList.toggle('active', p === b));
        };
        body.appendChild(b);
      };
      for (const [id, name] of THEMES) card(id, name, false);
      for (const t of layout.myThemes || []) card('custom:' + t.id, t.name, true);
      applyGrid();
      const add = document.createElement('button');
      add.className = 'pick ghost-pick';
      add.innerHTML = '<strong>＋ Crear tema</strong><span>Tus colores, fondo, fuente y formas</span>';
      add.onclick = () => openThemeEditor(null);
      body.appendChild(add);
    });
  }

  function openThemeEditor(existing) {
    const t = existing ? JSON.parse(JSON.stringify(existing)) : newCustomTheme();
    let saved = false;
    sheet.classList.add('side');   // a un lado, para ver el panel mientras cambias el tema
    openSheet(existing ? 'Editar tema' : 'Crear tema', body => {
      body.classList.add('form');
      const fontOpts = Object.entries(FONTS).map(([k, f]) => `<option value="${k}">${f[0]}</option>`).join('');
      const ACCENTS = ['#ffb454', '#ff6b6b', '#f472b6', '#c084fc', '#60a5fa', '#2dd4bf', '#4ade80', '#facc15'];
      body.innerHTML = `<form class="btn-form theme-form">
        <label>Nombre<input name="name" maxlength="20"></label>
        <div class="two">
          <label>Fondo<select name="bgStyle"><option value="solid">Color liso</option><option value="gradient">Degradado</option><option value="image">Foto</option></select></label>
          <div class="lbl bg-colors">Colores<div class="row-c"><input type="color" name="bg1" aria-label="Color 1"><input type="color" name="bg2" aria-label="Color 2"></div></div>
        </div>
        <div class="bg-image">
          <label class="upload"><span class="up-prev">🖼️</span><span>Elegir foto de fondo</span><input type="file" accept="image/*" hidden></label>
          <label>Oscurecer la foto<input type="range" name="dim" min="0" max="0.8" step="0.05"></label>
        </div>
        <div class="lbl">Color de acento<div class="row-c"><input type="color" name="accent" aria-label="Acento">${ACCENTS.map(c => `<button type="button" class="sw" data-accent="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>
        <div class="two">
          <div class="lbl">Texto<div class="row-c"><input type="color" name="text" aria-label="Color del texto"><button type="button" class="sw" data-text="#e9ecf2" style="background:#e9ecf2" aria-label="Claro"></button><button type="button" class="sw" data-text="#2b2620" style="background:#2b2620" aria-label="Oscuro"></button></div></div>
          <div class="lbl">Tarjetas<div class="row-c"><input type="color" name="card" aria-label="Color de las tarjetas"><button type="button" class="sw" data-card="#ffffff" style="background:#fff" aria-label="Blanco"></button><button type="button" class="sw" data-card="#000000" style="background:#000" aria-label="Negro"></button></div></div>
        </div>
        <div class="two">
          <label>Opacidad de tarjetas<input type="range" name="cardAlpha" min="0" max="0.95" step="0.01"></label>
          <label>Desenfoque<input type="range" name="blur" min="0" max="30" step="1"></label>
        </div>
        <div class="two">
          <label>Esquinas<input type="range" name="radius" min="0" max="36" step="1"></label>
          <label>Separación<input type="range" name="gap" min="4" max="28" step="1"></label>
        </div>
        <label>Tipografía<select name="font">${fontOpts}</select></label>
        <div class="row2">${existing ? '<button type="button" class="pick danger" data-del>Borrar</button>' : ''}<button type="button" class="pick" data-cancel>Cancelar</button><button class="pick primary">Guardar</button></div>
      </form>`;
      const f = body.querySelector('form');
      const fill = () => { for (const el of f.elements) if (el.name && el.name in t && el.type !== 'file') el.value = t[el.name]; };
      const sync = () => {
        f.querySelector('.bg-image').hidden = t.bgStyle !== 'image';
        f.querySelector('[name=bg2]').hidden = t.bgStyle !== 'gradient';
        f.querySelector('.up-prev').innerHTML = t.image ? `<img src="/api/image/${t.image}${token ? '?k=' + encodeURIComponent(token) : ''}" alt="">` : '🖼️';
        applyTheme(null, t);
      };
      fill(); sync();
      f.addEventListener('input', e => {
        const el = e.target; if (!el.name || el.type === 'file') return;
        t[el.name] = el.type === 'range' ? +el.value : el.value;
        sync();
      });
      f.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.accent) { t.accent = b.dataset.accent; fill(); sync(); }
        if (b.dataset.text) { t.text = b.dataset.text; fill(); sync(); }
        if (b.dataset.card) { t.card = b.dataset.card; fill(); sync(); }
        if (b.dataset.cancel != null) closeSheet();
        if (b.dataset.del != null) {
          if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '¿Seguro?'; return; }
          layout.myThemes = (layout.myThemes || []).filter(x => x.id !== t.id);
          if (layout.theme === 'custom:' + t.id) layout.theme = 'noche';
          saved = true; save(); closeSheet();
        }
      });
      f.querySelector('input[type=file]').onchange = async e => {
        const file = e.target.files[0]; if (!file) return;
        try {
          const data = await shrinkForBackground(file);
          const r = await api('/api/images', { method: 'POST', body: JSON.stringify({ data }) });
          t.image = r.id; t.bgStyle = 'image'; fill(); sync();
        } catch (err) { toast(err.message); }
      };
      f.onsubmit = e => {
        e.preventDefault();
        t.name = (t.name || 'Mi tema').trim().slice(0, 20) || 'Mi tema';
        layout.myThemes = (layout.myThemes || []).filter(x => x.id !== t.id).concat([t]);
        layout.theme = 'custom:' + t.id; delete layout.skin;
        saved = true; saveNow(); closeSheet();
      };
    }, () => { sheet.classList.remove('side'); applyGrid(); if (!saved) toast('Cambios del tema descartados'); });
  }

  // Fondo: la foto se reduce a 1920 px en la tablet antes de subirla
  function shrinkForBackground(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1920 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('No pude abrir esa imagen'));
      img.src = URL.createObjectURL(file);
    });
  }

  function openSettings(w) {
    const def = WIDGETS[w.type];
    const ctx = makeCtx(w);
    if (def.settings) {
      const finish = () => { saveNow(); remount(w); };
      openSheet(def.name, body => def.settings(body, w.cfg, { ...ctx, save: saveNow }, () => closeSheet()), finish);
      return;
    }
    if (!def.fields) return;
    openSheet(def.name, body => {
      body.classList.add('form');
      const form = document.createElement('form');
      form.className = 'btn-form';
      for (const f of def.fields) {
        if (f.type === 'note') { const n = document.createElement('p'); n.className = 'muted'; n.textContent = f.label; form.appendChild(n); continue; }
        const label = document.createElement('label');
        const input = document.createElement(f.type === 'select' ? 'select' : 'input');
        input.name = f.key;
        if (f.placeholder) input.placeholder = f.placeholder;
        if (f.type === 'select') {
          for (const [v, t] of f.options) { const o = document.createElement('option'); o.value = v; o.textContent = t; input.appendChild(o); }
          input.value = w.cfg[f.key] ?? '';
          label.append(document.createTextNode(f.label), input);
        } else if (f.type === 'checkbox') {
          input.type = 'checkbox';
          input.checked = !!w.cfg[f.key];
          label.className = 'check';
          label.append(input, document.createTextNode(f.label));
        } else {
          input.type = ['number', 'date'].includes(f.type) ? f.type : 'text';
          input.value = w.cfg[f.key] ?? '';
          label.append(document.createTextNode(f.label), input);
        }
        form.appendChild(label);
      }
      const ok = document.createElement('button');
      ok.textContent = 'Guardar';
      ok.className = 'pick primary';
      form.appendChild(ok);
      form.onsubmit = e => {
        e.preventDefault();
        for (const f of def.fields) {
          if (f.type === 'note') continue;
          const i = form.elements[f.key];
          w.cfg[f.key] = f.type === 'checkbox' ? i.checked : i.value.trim();
        }
        saveNow().then(() => remount(w));
        closeSheet();
      };
      body.appendChild(form);
    });
  }

  // ---------- avisos ----------
  let toastTimer = 0;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2800);
  }
  let offlineTimer = 0;
  function waitingBanner() {
    clearTimeout(offlineTimer);
    if (conn.online) { $('#waiting').hidden = true; return; }
    offlineTimer = setTimeout(() => { if (!conn.online) $('#waiting').hidden = false; }, 6000);
  }

  // ---------- tiempo real ----------
  let es = null;
  function connectStream() {
    if (es) es.close();
    es = new EventSource('/api/stream' + (token ? '?k=' + encodeURIComponent(token) : ''));
    es.addEventListener('hello', e => { const d = JSON.parse(e.data); setConn({ online: true, pc: d.pc, version: d.version }); });
    es.addEventListener('ping', () => { if (!conn.online) setConn({ online: true }); });
    for (const ev of ['stats', 'media', 'vol', 'mic', 'net', 'calendar', 'notes', 'obs', 'fg', 'comps', 'offi', 'offi-life', 'offi-react', 'discord', 'temps', 'focus', 'tftrank', 'notifs', 'prios', 'obsclip', 'prior', 'hoi', 'auto', 'autostate']) {
      es.addEventListener(ev, e => emit(ev, JSON.parse(e.data)));
    }
    es.addEventListener('layout', e => {
      const d = JSON.parse(e.data);
      const matchesThisClient = d.display === DISPLAY_ID || (DISPLAY_ID && d.wifi === true && d.display === '');
      if (!matchesThisClient || d.from === CLIENT_ID || (d.rev && d.rev === layout.rev)) return;
      if (editing || !sheet.hidden) { pendingReload = true; return; }
      reloadLayout();
    });
    es.onerror = () => {
      // EventSource reintenta solo. Marcamos desconexión únicamente si queda cerrado.
      if (es && es.readyState === EventSource.CLOSED) {
        setConn({ online: false });
        setTimeout(() => { if (!es || es.readyState === EventSource.CLOSED) connectStream(); }, 2500);
      }
    };
  }

  // ---------- emparejamiento ----------
  function showPair() {
    token = '';
    store.del(TOKEN_KEY);
    $('#pair').hidden = false;
    setTimeout(() => $('#pinInput').focus(), 50);
  }
  $('#pairForm').addEventListener('submit', async e => {
    e.preventDefault();
    $('#pairMsg').textContent = '';
    try {
      const r = await api('/api/pair', { method: 'POST', body: JSON.stringify({ pin: $('#pinInput').value.trim(), device: deviceName() }) });
      token = r.token;
      store.set(TOKEN_KEY, token);
      $('#pair').hidden = true;
      start();
    } catch (err) {
      $('#pairMsg').textContent = err.message || 'No se pudo conectar';
      $('#pinInput').select();
    }
  });
  function deviceName() {
    const m = navigator.userAgent.match(/Android[^;]*;\s*([^;)]+)/);
    return m ? m[1].trim() : 'Tablet';
  }

  // ---------- pantalla encendida, app instalable ----------
  let wake = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  // Dentro de la app de Android de Off Deck: ya es pantalla completa, y se puede cambiar de PC
  if (window.OffDeckApp) {
    document.body.classList.add('native');
    const fs = toolbar.querySelector('[data-act="fullscreen"]');
    fs.textContent = 'Cambiar PC';
    fs.dataset.act = 'server';
  }


  // OFFI vive dentro del dashboard. En Wi-Fi no depende de que la tablet sea un monitor Windows.
  let offiPanelMode = 'offdeck';
  let offiPetType = 'robot';
  const OFFI_PETS = ['robot','ghost','fox','cat','slime','dragon','penguin','frog','owl'];
  // ---------- Automatizaciones: lo que toca a la pantalla (página, tema, reposo, avisos) ----------
  let autoTheme = null;
  on('autostate', st => { const t = st && st.theme; if (t !== autoTheme) { autoTheme = t; if (layout) applyTheme(autoTheme || layout.theme); } });
  on('alert', a => { if (a && a.text && Date.now() - (a.t || 0) < 30000) toast(a.text); });
  let svcCat = null;
  on('auto', f => {
    if (!f || Date.now() - (f.t || 0) > 30000 || !layout) return;
    if (f.theme !== undefined && f.theme) { autoTheme = f.theme; applyTheme(f.theme); }
    if (f.page) { const i = layout.pages.findIndex(p => p.id === f.page); if (i >= 0 && i !== curPage && !editing) goPage(i); }
    if (f.rest && !restOn) setTimeout(enterRest, 500);
    if (f.toast) toast('⚡ ' + f.toast);
  });
  const TRIGGERS = [['time', '🕒 A una hora'], ['app-open', '▶️ Al abrir una app'], ['app-close', '⏹️ Al dejar de usar una app'], ['music-start', '🎵 Al empezar a sonar música'], ['music-stop', '🔇 Al parar la música'],
    ['temp-high', '🌡️ Temperatura alta'], ['cpu-high', '🔥 CPU muy cargada'], ['focus-done', '🍅 Al terminar un bloque de Pomodoro'], ['tft-game', '♟️ Al terminar una partida de TFT'], ['notif', '🔔 Al llegar una notificación'], ['battery-low', '🔋 Batería baja de un periférico'], ['service-down', '🌐 Un servicio se cae (Discord, Steam…)'], ['start', '💻 Al encender el PC']];
  const AUTO_ACTIONS = [['page', 'Ir a página'], ['theme', 'Cambiar tema'], ['rest', 'Activar modo reposo'], ['notify', 'Aviso en pantalla'], ['say', 'Que OFFI diga algo'], ['brightness', 'Brillo del monitor'],
    ['app', 'Abrir app'], ['url', 'Abrir web'], ['media', 'Música'], ['audio', 'Salida de audio'], ['discord', 'Discord'], ['obs', 'OBS'], ['window', 'Ventanas'], ['keys', 'Atajo de teclado'], ['webhook', 'Petición web / luces'], ['wait', 'Esperar'], ['system', 'Bloquear / suspender']];
  const AUTO_TEMPLATES = [
    { name: 'Modo noche a las 23:00', trigger: { type: 'time', at: '23:00' }, actions: [{ type: 'theme', theme: 'minimal-negro' }, { type: 'brightness', level: 30 }, { type: 'say', text: 'Ya es tarde… ¡a descansar pronto! 🌙' }] },
    { name: 'Buenos días a las 9:00', trigger: { type: 'time', at: '09:00' }, actions: [{ type: 'theme', theme: 'noche' }, { type: 'brightness', level: 80 }] },
    { name: 'Al abrir TFT, modo partida', trigger: { type: 'app-open', app: 'TFTClient' }, actions: [{ type: 'notify', text: 'Modo partida activado' }] },
    { name: 'Música en Spotify → página de música', trigger: { type: 'music-start', source: 'spotify' }, actions: [] },
    { name: 'Aviso si la CPU pasa de 90 °C', trigger: { type: 'temp-high', what: 'cpu', limit: 90 }, actions: [{ type: 'notify', text: '¡La CPU está muy caliente!' }, { type: 'say', text: '¡Me estoy cociendo! 🥵' }] },
  ];
  function triggerFields(t) {
    const v = k => esc2(t[k] ?? '');
    if (t.type === 'time') return `<label>Hora<input name="t_at" type="time" value="${v('at') || '09:00'}"></label>`;
    if (t.type === 'app-open' || t.type === 'app-close') return `<label>App<input name="t_app" value="${v('app')}" placeholder="Ej.: TFTClient, Discord, obs64" list="fgList"></label><datalist id="fgList">${recentFg.map(n => `<option value="${esc2(n)}">`).join('')}</datalist>`;
    if (t.type === 'music-start') return `<label>Fuente<select name="t_source">${[['any', 'Cualquiera'], ['spotify', 'Spotify'], ['youtube', 'YouTube (navegador)']].map(([k, n]) => `<option value="${k}" ${t.source === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
    if (t.type === 'temp-high') return `<div class="two"><label>De<select name="t_what">${[['any', 'CPU o gráfica'], ['cpu', 'CPU'], ['gpu', 'Gráfica']].map(([k, n]) => `<option value="${k}" ${t.what === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label>Más de (°C)<input name="t_limit" type="number" min="40" max="110" value="${v('limit') || 85}"></label></div>`;
    if (t.type === 'cpu-high') return `<div class="two"><label>Más del (%)<input name="t_limit" type="number" min="30" max="100" value="${v('limit') || 90}"></label><label>Durante (s)<input name="t_secs" type="number" min="5" max="600" value="${v('secs') || 30}"></label></div>`;
    if (t.type === 'tft-game') return `<label>Solo si quedo en el top<select name="t_max">${[['', 'Siempre'], ['1', 'Top 1'], ['4', 'Top 4']].map(([k, n]) => `<option value="${k}" ${String(t.max || '') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
    if (t.type === 'notif') return `<label>De la app (opcional)<input name="t_app" value="${v('app')}" placeholder="WhatsApp, Discord…"></label>`;
    if (t.type === 'battery-low') return `<div class="two"><label>Cuando baje del (%)<input name="t_limit" type="number" min="5" max="90" value="${v('limit') || 20}"></label><label>Aparato (opcional)<input name="t_app" value="${v('app')}" placeholder="Ratón, auriculares…"></label></div>`;
    if (t.type === 'service-down') return svcCat ? `<label>Servicio<select name="t_svc">${Object.entries(svcCat).map(([k, c]) => `<option value="${k}" ${t.svc === k ? 'selected' : ''}>${esc2(c.name)}</option>`).join('')}</select></label><small class="muted">Se mira cada 3 minutos en la página de estado oficial o comprobando si responde.</small>` : `<label>Servicio<input name="t_svc" value="${v('svc') || 'discord'}"></label>`;
    return '';
  }
  const esc2 = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function actionFields(a, data) {
    if (a.type === 'theme') return `<select name="theme">${THEMES.concat((layout.myThemes || []).map(t => ['custom:' + t.id, t.name])).map(([k, n]) => `<option value="${esc2(k)}" ${a.theme === k ? 'selected' : ''}>${esc2(n)}</option>`).join('')}</select>`;
    if (a.type === 'rest') return '<small class="muted">Pone el reloj grande con fotos</small>';
    if (a.type === 'notify' || a.type === 'say') return `<input name="text" value="${esc2(a.text || '')}" maxlength="80" placeholder="${a.type === 'say' ? 'Lo que dirá OFFI' : 'Texto del aviso'}">`;
    if (a.type === 'brightness') return `<input name="level" type="number" min="0" max="100" value="${esc2(a.level ?? 50)}"> <small class="muted">% (monitores compatibles)</small>`;
    return window.OD.steps.fields(a, data);
  }
  function readAction(type, box, data) {
    const v = n => { const e = box.querySelector(`[name="${n}"]`); return e ? e.value.trim() : ''; };
    if (type === 'theme') return { type, theme: v('theme') };
    if (type === 'rest') return { type };
    if (type === 'notify' || type === 'say') { if (!v('text')) throw new Error('Escribe el texto'); return { type, text: v('text') }; }
    if (type === 'brightness') return { type, level: Math.max(0, Math.min(100, +v('level') || 0)) };
    return window.OD.steps.read(type, box, data);
  }
  async function openAutomations() {
    if (!svcCat) api("/api/svc/catalog").then(c => { svcCat = c.catalog; }).catch(() => {});
    let rules = [];
    try { rules = await api('/api/automations'); } catch (err) { return toast(err.message); }
    const data = { apps: null, outputs: null, pages: layout.pages.map(p => ({ id: p.id, name: p.name })) };
    api('/api/apps').then(x => { data.apps = x; }).catch(() => { data.apps = []; });
    api('/api/outputs').then(x => { data.outputs = Array.isArray(x) ? x : []; }).catch(() => { data.outputs = []; });
    const store = async () => { try { rules = await api('/api/automations', { method: 'PUT', body: JSON.stringify(rules) }); } catch (err) { toast(err.message); } };
    const describe = r => { const t = TRIGGERS.find(x => x[0] === r.trigger.type); return (t ? t[1] : '') + (r.trigger.at ? ' ' + r.trigger.at : '') + (r.trigger.app ? ' · ' + r.trigger.app : '') + ` → ${r.actions.length} acción${r.actions.length === 1 ? '' : 'es'}`; };
    openSheet('Automatizaciones', body => {
      body.classList.add('form');
      const list = () => {
        body.innerHTML = `<p class="muted">«Cuando pase esto, haz aquello». Off Deck las vigila aunque no estés mirando la tablet.</p>
          <div class="au-list">${rules.map((r, i) => `<div class="au-item${r.on ? '' : ' off'}"><label class="au-sw"><input type="checkbox" data-tog="${i}" ${r.on ? 'checked' : ''}><i></i></label><div class="au-txt" data-edit="${i}"><b>${esc2(r.name)}</b><small>${esc2(describe(r))}</small></div><button class="pick" data-test="${i}" title="Probar ahora">▶</button></div>`).join('') || '<p class="muted">Aún no tienes ninguna.</p>'}</div>
          <button class="pick primary" data-new>＋ Nueva automatización</button>
          <p class="muted" style="margin-top:14px">Ideas para empezar:</p><div class="pg-chips">${AUTO_TEMPLATES.map((t, i) => `<button class="chip" data-tpl="${i}">＋ ${esc2(t.name)}</button>`).join('')}</div>`;
      };
      const edit = (idx, seed) => {
        const r = seed || JSON.parse(JSON.stringify(rules[idx]));
        const paint = () => {
          body.innerHTML = `<form class="btn-form au-form" onsubmit="return false">
            <label>Nombre<input name="name" value="${esc2(r.name || '')}" maxlength="60" placeholder="Ej.: Modo noche"></label>
            <label>Cuando…<select name="ttype">${TRIGGERS.map(([k, n]) => `<option value="${k}" ${r.trigger.type === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
            <div class="au-trig">${triggerFields(r.trigger)}</div>
            <div class="lbl">Solo estos días <small class="muted">(ninguno = todos)</small><div class="au-days">${['D', 'L', 'M', 'X', 'J', 'V', 'S'].map((d, i) => `<label><input type="checkbox" name="day" value="${i}" ${(r.days || []).includes(i) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div></div>
            <div class="lbl">…haz esto
            <ol class="steps">${r.actions.map((a, i) => `<li data-i="${i}"><div class="st-head"><select name="stype">${AUTO_ACTIONS.map(([k, n]) => `<option value="${k}" ${a.type === k ? 'selected' : ''}>${n}</option>`).join('')}</select><span class="acts"><button type="button" data-sup="${i}">↑</button><button type="button" data-sdel="${i}">✕</button></span></div><div class="st-val">${actionFields(a, data)}</div></li>`).join('')}</ol>
            <button type="button" class="pick" data-sadd>＋ Añadir acción</button></div>
            <div class="row2">${idx != null ? '<button type="button" class="pick danger" data-del>Borrar</button>' : ''}<button type="button" class="pick" data-back>Cancelar</button><button type="button" class="pick primary" data-save>Guardar</button></div></form>`;
        };
        const sync = () => {
          const f = body.querySelector('form'); if (!f) return;
          r.name = f.elements.name.value.trim();
          const t = { type: f.ttype.value };
          f.querySelectorAll('.au-trig [name^="t_"]').forEach(x => { if (x.value !== '') t[x.name.slice(2)] = x.type === 'number' ? +x.value : x.value; });
          r.trigger = t;
          r.days = [...f.querySelectorAll('[name=day]:checked')].map(x => +x.value);
          f.querySelectorAll('.steps > li').forEach(li => { const i = +li.dataset.i; try { r.actions[i] = readAction(li.querySelector('[name=stype]').value, li, data); } catch { r.actions[i] = { ...r.actions[i], type: li.querySelector('[name=stype]').value }; } });
        };
        body.onchange = e => {
          if (e.target.name === 'ttype') { sync(); r.trigger = { type: e.target.value }; paint(); }
          else if (e.target.name === 'stype') { sync(); r.actions[+e.target.closest('li').dataset.i] = { type: e.target.value }; paint(); }
        };
        body.onclick = async e => {
          const b = e.target.closest('button'); if (!b || !body.querySelector('.au-form')) return;
          const d = b.dataset;
          if (d.back != null) { body.onclick = listClick; body.onchange = null; return list(); }
          sync();
          if (d.sadd != null) { r.actions.push({ type: 'notify', text: '' }); return paint(); }
          if (d.sdel != null) { r.actions.splice(+d.sdel, 1); return paint(); }
          if (d.sup != null) { const i = +d.sup; if (i > 0) [r.actions[i - 1], r.actions[i]] = [r.actions[i], r.actions[i - 1]]; return paint(); }
          if (d.del != null) { rules.splice(idx, 1); await store(); body.onclick = listClick; body.onchange = null; return list(); }
          if (d.save != null) {
            try { body.querySelectorAll('.steps > li').forEach(li => { r.actions[+li.dataset.i] = readAction(li.querySelector('[name=stype]').value, li, data); }); }
            catch (err) { return toast(err.message); }
            if (!r.name) r.name = (TRIGGERS.find(x => x[0] === r.trigger.type) || ['', 'Automatización'])[1].replace(/^\S+\s/, '');
            if (!r.actions.length) return toast('Añade al menos una acción');
            if (idx == null) rules.push({ ...r, id: 'a' + Date.now(), on: true }); else rules[idx] = r;
            await store(); body.onclick = listClick; body.onchange = null; list(); toast('✔ Automatización guardada');
          }
        };
        paint();
      };
      const listClick = async e => {
        const t = e.target;
        if (t.dataset.tog != null) { rules[+t.dataset.tog].on = t.checked; await store(); return list(); }
        const b = t.closest('[data-new],[data-edit],[data-test],[data-tpl]'); if (!b) return;
        if (b.dataset.new != null) return edit(null, { name: '', trigger: { type: 'time', at: '09:00' }, days: [], actions: [{ type: 'notify', text: '' }] });
        if (b.dataset.edit != null) return edit(+b.dataset.edit);
        if (b.dataset.tpl != null) { const tp = JSON.parse(JSON.stringify(AUTO_TEMPLATES[+b.dataset.tpl])); if (tp.trigger.type === 'music-start' && !tp.actions.length) tp.actions = [{ type: 'page', page: layout.pages[0].id }]; return edit(null, { days: [], ...tp }); }
        if (b.dataset.test != null) { try { await api('/api/automations/test', { method: 'POST', body: JSON.stringify({ id: rules[+b.dataset.test].id }) }); toast('▶ Probada'); } catch (err) { toast(err.message); } }
      };
      body.onclick = listClick;
      list();
    });
  }

  // ---------- Modo reposo: reloj grande, fotos y tiempo cuando nadie toca la pantalla ----------
  let restTimer = 0, restOn = false, restPhotoTimer = 0, restClockTimer = 0;
  const restCfg = () => ({ on: false, minutes: 5, photos: true, ...(layout && layout.rest || {}) });
  function armRest() {
    clearTimeout(restTimer);
    const c = restCfg();
    if (!c.on || restOn) return;
    restTimer = setTimeout(() => { if (!editing && sheet.hidden) enterRest(); else armRest(); }, Math.max(1, c.minutes) * 60000);
  }
  ['pointerdown', 'keydown', 'wheel'].forEach(ev => addEventListener(ev, () => { if (restOn) exitRest(); else armRest(); }, { capture: true, passive: true }));
  async function enterRest() {
    const c = restCfg(); restOn = true;
    let ov = $('#rest');
    if (!ov) { ov = document.createElement('div'); ov.id = 'rest'; document.body.appendChild(ov); }
    ov.innerHTML = '<div class="rest-bg a"></div><div class="rest-bg b"></div><div class="rest-shade"></div><div class="rest-main"><div class="rest-time"></div><div class="rest-date"></div><div class="rest-w"></div></div>';
    ov.hidden = false; requestAnimationFrame(() => ov.classList.add('on'));
    const tick = () => { const n = new Date(); ov.querySelector('.rest-time').textContent = n.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); ov.querySelector('.rest-date').textContent = n.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }); };
    tick(); restClockTimer = setInterval(tick, 5000);
    const all = layout.pages.flatMap(p => p.widgets);
    const wcity = (all.find(w => w.type === 'weather' && w.cfg && w.cfg.city) || all.find(w => w.type === 'today' && w.cfg && w.cfg.city) || {}).cfg;
    if (wcity) api('/api/weather?city=' + encodeURIComponent(wcity.city)).then(w => { const el = ov.querySelector('.rest-w'); if (el) el.textContent = `${Math.round(w.now.temp)}° · ${w.place}`; }).catch(() => {});
    if (c.photos) {
      const pw = all.find(w => w.type === 'photos');
      const q = `w=${pw ? pw.id : 'rest'}${DISPLAY_ID ? '&display=' + encodeURIComponent(DISPLAY_ID) : ''}`;
      try {
        const info = await api('/api/photos?' + q);
        if (info.count) {
          let i = Math.floor(Math.random() * info.count), front = 'a';
          const show = () => {
            const el = ov.querySelector('.rest-bg.' + (front === 'a' ? 'b' : 'a')); if (!el) return;
            const img = new Image(); img.onload = () => { el.style.backgroundImage = `url("${img.src}")`; el.classList.add('show'); ov.querySelector('.rest-bg.' + front).classList.remove('show'); front = front === 'a' ? 'b' : 'a'; };
            img.src = `/api/photo?${q}&i=${i++ % info.count}${token ? '&k=' + encodeURIComponent(token) : ''}`;
          };
          show(); restPhotoTimer = setInterval(show, 20000);
        }
      } catch {}
    }
  }
  function exitRest() {
    restOn = false; clearInterval(restPhotoTimer); clearInterval(restClockTimer);
    const ov = $('#rest'); if (ov) { ov.classList.remove('on'); setTimeout(() => { if (!restOn) ov.hidden = true; }, 400); }
    armRest();
  }
  function openRestSettings() {
    const c = restCfg();
    openSheet('Modo reposo', body => {
      body.classList.add('form');
      body.innerHTML = `<form class="btn-form"><p class="muted">Cuando nadie toca la pantalla, Off Deck muestra un reloj grande con tus fotos y el tiempo. Tócala para volver.</p>
        <label class="check"><input type="checkbox" name="on" ${c.on ? 'checked' : ''}>Activar el modo reposo</label>
        <label>Después de<select name="minutes">${[1, 2, 5, 10, 15, 30, 60].map(m => `<option value="${m}" ${c.minutes === m ? 'selected' : ''}>${m} min sin tocarla</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" name="photos" ${c.photos ? 'checked' : ''}>Mostrar fotos (de la carpeta del widget Fotos, o de Imágenes)</label>
        <div class="row2"><button type="button" class="pick" data-try>Probar ahora</button><button class="pick primary">Guardar</button></div></form>`;
      const f = body.querySelector('form');
      const read = () => { layout.rest = { on: f.on.checked, minutes: +f.minutes.value, photos: f.photos.checked }; };
      f.onsubmit = e => { e.preventDefault(); read(); save(); closeSheet(); armRest(); };
      f.querySelector('[data-try]').onclick = () => { read(); save(); closeSheet(); setTimeout(enterRest, 300); };
    });
  }

  // ---------- OFFI 2.0: compañero con necesidades, evolución y reacciones ----------
  function mountOffiCompanion() {
    if (DESKTOP_EDITOR || document.getElementById('offi-companion')) return;
    const SIZE = 84, POS_KEY = 'offdeck.offiPos' + (DISPLAY_ID ? '.' + DISPLAY_ID : '');
    const pet = document.createElement('div'); pet.id = 'offi-companion'; pet.className = 'offi-companion';
    pet.setAttribute('role', 'button'); pet.tabIndex = 0; pet.setAttribute('aria-label', 'OFFI, tu compañero. Toca para ver cómo está');
    pet.innerHTML = '<span class="offi-aura"></span><span class="offi-sprite" role="img" aria-label="Mascota"></span><span class="offi-acc"></span><span class="offi-fx"></span><span class="offi-bubble"></span><span class="offi-alert" hidden>!</span>';
    document.body.appendChild(pet);
    const sprite = pet.querySelector('.offi-sprite'), bubble = pet.querySelector('.offi-bubble'), fx = pet.querySelector('.offi-fx'), alertDot = pet.querySelector('.offi-alert');
    const menu = document.createElement('div'); menu.className = 'offi-menu'; menu.hidden = true; document.body.appendChild(menu);
    let life = null, x = 0, y = 0, moveTimer = 0, reactTimer = 0, busy = false, grooving = false;
    const ACC = ['', '', '✨', '🎧', '👑'];
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const setPet = type => { offiPetType = OFFI_PETS.includes(type) ? type : 'robot'; pet.dataset.pet = offiPetType; sprite.style.backgroundImage = `url(pets/${offiPetType}-idle.png)`; };
    setPet(offiPetType);
    try { const p = JSON.parse(store.get(POS_KEY) || 'null'); if (p) { x = p.x * innerWidth; y = p.y * innerHeight; } } catch {}
    const place = (animate) => {
      const m = 10; x = Math.max(m, Math.min(innerWidth - SIZE - m, x || innerWidth - SIZE - 72)); y = Math.max(m, Math.min(innerHeight - SIZE - m, y || innerHeight - SIZE - m));
      pet.style.transition = animate ? `left ${animate}ms ease-in-out, top ${animate}ms ease-in-out` : 'none';
      pet.style.left = x + 'px'; pet.style.top = y + 'px';
    };
    const remember = () => store.set(POS_KEY, JSON.stringify({ x: x / innerWidth, y: y / innerHeight }));
    const ANIMS = ['walk', 'happy', 'dance', 'groove', 'sleep', 'eat', 'sad', 'sweat', 'talk'];
    const baseAnim = () => { pet.classList.remove(...ANIMS); if (life?.sleeping) pet.classList.add('sleep'); else if (grooving) pet.classList.add('groove'); };
    const FX = { happy: '💛', dance: '♪', eat: '🍪', sleep: 'z', sad: '💧', sweat: '💦' };
    const say = (msg, anim = 'happy', ms = 2600) => {
      pet.classList.remove(...ANIMS); pet.classList.add(anim, 'talk'); bubble.textContent = msg;
      fx.textContent = FX[anim] || ''; fx.classList.remove('pop'); void fx.offsetWidth; fx.classList.add('pop');
      clearTimeout(reactTimer); reactTimer = setTimeout(baseAnim, ms);
    };
    const walkTo = (nx, ny, done) => {
      const dist = Math.hypot(nx - x, ny - y), ms = Math.max(1200, Math.min(7000, dist * 11));
      pet.classList.toggle('flip', nx < x); pet.classList.remove('sleep', 'dance'); pet.classList.add('walk');
      x = nx; y = ny; place(ms);
      setTimeout(() => { pet.classList.remove('walk'); remember(); baseAnim(); done && done(); }, ms + 50);
    };
    // Paseos: a un sitio libre o a sentarse encima de un widget de la página que estás viendo
    const roam = () => {
      clearTimeout(moveTimer); moveTimer = setTimeout(roam, 70000 + Math.random() * 70000);
      if (offiPanelMode !== 'offdeck' || document.hidden || busy || pet.hidden || life?.sleeping || !menu.hidden || editing) return;
      const vis = [...document.querySelectorAll('.widget')].map(w => w.getBoundingClientRect()).filter(r => r.width > SIZE && r.top > SIZE * .7 && r.left >= 0 && r.right <= innerWidth);
      if (vis.length && Math.random() < .55) { const r = vis[Math.floor(Math.random() * vis.length)]; walkTo(r.left + Math.random() * (r.width - SIZE), r.top - SIZE + 14); }
      else walkTo(10 + Math.random() * (innerWidth - SIZE - 20), 10 + Math.random() * (innerHeight - SIZE - 20));
    };
    // Acciones: las decide el PC y responde con el estado nuevo (y una reacción por SSE)
    const act = async (action, extra) => {
      try { life = await api('/api/offi/act', { method: 'POST', body: JSON.stringify({ action, ...extra }) }); applyLife(life); }
      catch (err) { toast(err.message); }
    };
    const throwThing = (emoji, cls) => new Promise(resolve => {
      const t = document.createElement('span'); t.className = 'offi-toy ' + cls; t.textContent = emoji; document.body.appendChild(t);
      const tx = 20 + Math.random() * (innerWidth - 60), ty = Math.min(innerHeight - 60, Math.max(40, y + (Math.random() - .3) * 200));
      t.style.left = (x + SIZE / 2) + 'px'; t.style.top = (y + SIZE / 2) + 'px';
      requestAnimationFrame(() => { t.style.left = tx + 'px'; t.style.top = ty + 'px'; });
      setTimeout(() => resolve({ el: t, tx, ty }), 700);
    });
    const ACTIONS = {
      pet: () => act('pet'),
      feed: async () => { busy = true; const { el, tx, ty } = await throwThing('🍪', 'cookie'); walkTo(tx - SIZE / 2, ty - SIZE + 20, async () => { el.remove(); await act('feed'); busy = false; }); },
      play: async () => { busy = true; const { el, tx, ty } = await throwThing('⚽', 'ball'); walkTo(tx - SIZE / 2, ty - SIZE + 20, async () => { el.classList.add('kick'); setTimeout(() => el.remove(), 600); await act('play'); busy = false; }); },
      sleep: () => act('sleep'),
      rename: () => { const n = prompt('¿Cómo quieres llamarme?', life?.name || 'OFFI'); if (n) act('rename', { name: n }); },
    };
    const bar = (label, v, cls) => `<div class="om-bar ${cls}"><span>${label}</span><i><b style="width:${Math.round(v)}%"></b></i><em>${Math.round(v)}</em></div>`;
    const renderMenu = () => {
      if (!life) { menu.innerHTML = '<p>Conectando…</p>'; return; }
      const span = life.nextXp ? (life.xp - life.prevXp) / (life.nextXp - life.prevXp) * 100 : 100;
      const MOOD = { happy: 'Feliz', ok: 'Tranquilo', hungry: 'Con hambre', tired: 'Cansado', bored: 'Aburrido', sleep: 'Durmiendo' };
      menu.innerHTML = `<header><b>${esc(life.name)}</b><small>Nivel ${life.level} · ${esc(life.stage)} · ${MOOD[life.mood] || ''}</small><button class="om-x" aria-label="Cerrar">✕</button></header>
        ${bar('🍪 Comida', life.hunger, 'h')}${bar('⚡ Energía', life.energy, 'e')}${bar('🎈 Diversión', life.fun, 'f')}
        <div class="om-bar xp"><span>⭐ ${life.xp} XP</span><i><b style="width:${Math.max(2, span)}%"></b></i><em>${life.nextXp ? life.nextXp : 'MAX'}</em></div>
        <div class="om-actions"><button data-a="pet">🤚<span>Mimar</span></button><button data-a="feed">🍪<span>Comer</span></button><button data-a="play">⚽<span>Jugar</span></button><button data-a="sleep">${life.sleeping ? '☀️<span>Despertar</span>' : '🌙<span>Dormir</span>'}</button></div>
        <div class="om-pets">${OFFI_PETS.map(k => `<button data-pet="${k}" class="${k === offiPetType ? 'on' : ''}" aria-label="Mascota ${k}" style="background-image:url(pets/${k}-idle.png)"></button>`).join('')}</div>
        <button class="om-name" data-a="rename">Cambiar nombre</button>`;
    };
    const openMenu = () => {
      renderMenu(); menu.hidden = false;
      const r = pet.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
      menu.style.left = Math.max(8, Math.min(innerWidth - mw - 8, r.left + r.width / 2 - mw / 2)) + 'px';
      menu.style.top = (r.top - mh - 10 > 8 ? r.top - mh - 10 : Math.min(innerHeight - mh - 8, r.bottom + 10)) + 'px';
    };
    const closeMenu = () => { menu.hidden = true; };
    menu.addEventListener('click', e => {
      if (e.target.closest('.om-x')) return closeMenu();
      const pb = e.target.closest('[data-pet]');
      if (pb) { setPet(pb.dataset.pet); renderMenu(); api('/api/offi', { method: 'POST', body: JSON.stringify({ pet: pb.dataset.pet, mode: offiPanelMode, visible: true }) }).catch(err => toast(err.message)); return; }
      const b = e.target.closest('[data-a]'); if (!b) return;
      closeMenu(); ACTIONS[b.dataset.a]();
    });
    document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !pet.contains(e.target)) closeMenu(); }, true);
    // Toque = abre su ficha; arrastrar = moverlo; doble toque = mimo rápido
    let drag = null, lastTap = 0;
    pet.addEventListener('pointerdown', e => { drag = { sx: e.clientX, sy: e.clientY, ox: x, oy: y, moved: false }; pet.setPointerCapture(e.pointerId); });
    pet.addEventListener('pointermove', e => {
      if (!drag) return; const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < 8) return;
      drag.moved = true; closeMenu(); pet.classList.add('held'); x = drag.ox + dx; y = drag.oy + dy; place(0);
    });
    pet.addEventListener('pointerup', () => {
      if (!drag) return; const moved = drag.moved; drag = null; pet.classList.remove('held');
      if (moved) { remember(); say('¡Wiii!', 'happy', 1400); return; }
      const now = Date.now();
      if (now - lastTap < 320) { closeMenu(); ACTIONS.pet(); } else if (menu.hidden) openMenu(); else closeMenu();
      lastTap = now;
    });
    pet.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); menu.hidden ? openMenu() : closeMenu(); } });
    pet.addEventListener('contextmenu', e => e.preventDefault());
    // Estado de vida
    const applyLife = l => {
      if (!l) return; const lvlUp = life && l.level > life.level; life = l;
      pet.dataset.level = l.level; pet.dataset.mood = l.mood;
      pet.style.setProperty('--offi-scale', (0.82 + l.level * 0.06).toFixed(2));
      pet.querySelector('.offi-acc').textContent = ACC[Math.min(ACC.length - 1, l.level - 1)] || '';
      alertDot.hidden = !['hungry', 'tired', 'bored'].includes(l.mood);
      if (!menu.hidden) renderMenu();
      if (!pet.classList.contains('talk')) baseAnim();
      if (lvlUp) { pet.classList.add('evolve'); setTimeout(() => pet.classList.remove('evolve'), 2400); }
    };
    on('offi-life', applyLife);
    on('offi-react', r => { if (!r || pet.hidden || Date.now() - (r.t || 0) > 15000) return; say(r.msg, r.anim); if (r.type === 'evolve') { pet.classList.add('evolve'); setTimeout(() => pet.classList.remove('evolve'), 2400); } });
    // Mientras suena música, OFFI se marca unos pasos
    on('media', m => { const g = !!(m && m.active && m.status === 'Playing'); if (g !== grooving) { grooving = g; if (!pet.classList.contains('talk')) baseAnim(); } });
    const applyOffiState = state => { if (!state) return; if (state.pet) setPet(state.pet); if (state.life) applyLife(state.life); offiPanelMode = state.mode === 'desktop' ? 'desktop' : 'offdeck'; pet.hidden = offiPanelMode !== 'offdeck' || state.visible === false; if (pet.hidden) closeMenu(); else place(0); };
    on('offi', applyOffiState);
    if (window.offDeckDisplay?.onOffiMode) window.offDeckDisplay.onOffiMode(mode => applyOffiState({ mode, visible: true }));
    if (window.offDeckDisplay?.onOffiPet) window.offDeckDisplay.onOffiPet(setPet);
    if (window.offDeckDisplay?.onOffiVisibility) window.offDeckDisplay.onOffiVisibility(visible => applyOffiState({ mode: offiPanelMode, visible }));
    fetch('/api/offi', { headers: token ? { Authorization: 'Bearer ' + token } : {} }).then(r => r.ok ? r.json() : null).then(applyOffiState).catch(() => {});
    place(0); addEventListener('resize', () => place(0), { passive: true });
    moveTimer = setTimeout(roam, 45000);
  }

  // ---------- arranque ----------
  // Emparejamiento por QR: la URL trae ?pair=CÓDIGO de un solo uso
  async function pairFromUrl() {
    const params = new URLSearchParams(location.search);
    const code = params.get('pair');
    if (!code) return;
    const clean = () => { params.delete('pair'); history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : '') + location.hash); };
    try {
      const r = await api('/api/pair', { method: 'POST', body: JSON.stringify({ code, device: deviceName() }) });
      token = r.token; store.set(TOKEN_KEY, token); clean();
      toast('✔ Tablet emparejada con el PC');
    } catch (err) {
      if (err instanceof TypeError) return;   // sin conexión: se reintenta con el mismo código
      clean(); toast(err.message || 'No se pudo emparejar con el QR');
    }
  }
  async function start() {
    await pairFromUrl();
    let info;
    try { info = await (await fetch('/api/info', { headers: token ? { Authorization: 'Bearer ' + token } : {} })).json(); }
    catch { $('#waiting').hidden = false; setTimeout(start, 4000); return; }
    $('#waiting').hidden = true;
    if (info.version && info.version !== PANEL_VERSION) {
      const t = $('#toast');
      t.textContent = `El programa del PC es antiguo (${info.version}). Usa "Detener Off Deck" y vuelve a abrirlo.`;
      t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 15000);
    }
    if (!info.authorized) { showPair(); return; }
    layout = await loadLayout();
    if (!layout) return;
    render();
    mountOffiCompanion();
    armRest();
    if (DESKTOP_EDITOR) { $('#menuBtn').hidden = true; toolbar.hidden = false; setEditing(true); }
    connectStream();
    keepAwake();
  }
  start();
})();
