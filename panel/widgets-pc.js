// Off Deck — widgets de control del PC, OBS, Discord y YouTube
'use strict';
(() => {
  const { esc, fmtBytes, fmtNum, editing, slider, isVertical } = window.OD;
  const W = window.WIDGETS;
  const post = (ctx, url, body) => ctx.api(url, { method: 'POST', body: JSON.stringify(body || {}) });
  const ICON_MUTE = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 5V4L8 9zm12.6 3 2.9-2.9-1.4-1.4-2.9 2.9-2.9-2.9-1.4 1.4 2.9 2.9-2.9 2.9 1.4 1.4 2.9-2.9 2.9 2.9 1.4-1.4z"/></svg>';
  const ICON_VOL = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 5V4L8 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>';

  // Botón que pide un segundo toque (para cosas que no se deshacen)
  function confirmTap(btn, text, run) {
    if (btn.dataset.armed) { delete btn.dataset.armed; btn.classList.remove('armed'); return run(); }
    btn.dataset.armed = '1'; btn.classList.add('armed');
    const old = btn.innerHTML; btn.textContent = text;
    setTimeout(() => { if (btn.dataset.armed) { delete btn.dataset.armed; btn.classList.remove('armed'); btn.innerHTML = old; } }, 3000);
  }

  // ======================= MEZCLADOR POR APP =======================
  W.mixer = {
    name: 'Mezclador', desc: 'Volumen de cada app por separado', size: [4, 3], min: [2, 2],
    fields: [{ key: 'view', label: 'Vista', type: 'select', options: [['', 'Filas (barras horizontales)'], ['cols', 'Columnas (barras verticales, tipo mesa de mezclas)']] }],
    create(el, cfg, ctx) {
      const cols = cfg.view === 'cols';
      el.classList.add('mix');
      if (cols) el.classList.add('mix-cols');
      el.innerHTML = '<div class="mix-list"></div><p class="hint mix-empty" hidden>Ninguna app está usando el sonido ahora mismo.</p>';
      const list = el.querySelector('.mix-list'), rows = new Map();
      let touched = 0, alive = true;
      const row = a => {
        const r = document.createElement('div');
        r.className = 'mix-row';
        r.innerHTML = `<div class="mix-top"><span class="mix-name"></span><b class="mix-pct"></b></div>
          <div class="mix-ctrl"><button class="v-mute" aria-label="Silenciar">${ICON_VOL}</button><div class="slider"></div></div>`;
        r.querySelector('.mix-name').textContent = a.name;
        const pct = r.querySelector('.mix-pct');
        const sl = slider(r.querySelector('.slider'), v => {
          touched = Date.now(); pct.textContent = Math.round(v * 100) + '%';
          post(ctx, '/api/mixer', { name: a.name, level: Math.round(v * 100) / 100 }).catch(e => ctx.toast(e.message));
        }, cols);
        r.querySelector('.v-mute').onclick = () => {
          if (editing()) return;
          touched = Date.now();
          const m = !r.classList.contains('muted');
          r.classList.toggle('muted', m); r.querySelector('.v-mute').innerHTML = m ? ICON_MUTE : ICON_VOL;
          post(ctx, '/api/mixer', { name: a.name, mute: true }).catch(e => ctx.toast(e.message));
        };
        return { el: r, sl, pct };
      };
      const load = async () => {
        if (!alive || Date.now() - touched < 2500) return;
        let apps;
        try { apps = await ctx.api('/api/mixer'); } catch (e) { list.innerHTML = `<p class="hint">${esc(e.message)}</p>`; rows.clear(); return; }
        apps.sort((a, b) => (b.active - a.active) || (a.name === 'Sonidos del sistema') - (b.name === 'Sonidos del sistema') || a.name.localeCompare(b.name, 'es'));
        el.querySelector('.mix-empty').hidden = apps.length > 0;
        const seen = new Set();
        apps.forEach(a => {
          seen.add(a.name);
          let r = rows.get(a.name);
          if (!r) { r = row(a); rows.set(a.name, r); }
          list.appendChild(r.el);                 // también reordena
          r.sl.set(a.level);
          r.pct.textContent = a.muted ? 'Mute' : Math.round(a.level * 100) + '%';
          r.el.classList.toggle('muted', a.muted);
          r.el.classList.toggle('idle', !a.active);
          r.el.querySelector('.v-mute').innerHTML = a.muted ? ICON_MUTE : ICON_VOL;
        });
        for (const [k, r] of rows) if (!seen.has(k)) { r.el.remove(); rows.delete(k); }
      };
      load();
      const id = setInterval(load, 3000);
      return { destroy: () => { alive = false; clearInterval(id); } };
    },
  };

  // ======================= SALIDA DE AUDIO =======================
  W.audioout = {
    name: 'Salida de audio', desc: 'Cambiar entre auriculares, altavoces…', size: [3, 2], min: [2, 1],
    create(el, cfg, ctx) {
      el.classList.add('aout');
      const load = async () => {
        let devs;
        try { devs = await ctx.api('/api/outputs'); } catch (e) { el.innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
        if (!devs.length) { el.innerHTML = '<p class="hint">No encuentro dispositivos de sonido.</p>'; return; }
        el.innerHTML = devs.map(d => {
          const ico = /auricular|headphone|headset|cascos|airpods|buds/i.test(d.name) ? '🎧' : /hdmi|monitor|tv|display/i.test(d.name) ? '🖥️' : '🔊';
          return `<button class="aout-dev${d.isDefault ? ' on' : ''}" data-id="${esc(d.id)}"><span>${ico}</span><b>${esc(d.name.replace(/\s*\(.*?\)\s*$/, '') || d.name)}</b><small>${esc((d.name.match(/\((.*)\)\s*$/) || [])[1] || '')}</small></button>`;
        }).join('');
      };
      el.onclick = async e => {
        const b = e.target.closest('.aout-dev'); if (!b || editing() || b.classList.contains('on')) return;
        el.querySelectorAll('.aout-dev').forEach(x => x.classList.toggle('on', x === b));
        try { await post(ctx, '/api/outputs', { id: b.dataset.id }); } catch (err) { ctx.toast(err.message); }
        setTimeout(load, 600);
      };
      load();
      const id = setInterval(load, 15000);
      return { destroy: () => clearInterval(id) };
    },
  };

  // ======================= BRILLO =======================
  W.brightness = {
    name: 'Brillo', desc: 'Brillo del monitor (DDC/CI) o del portátil', size: [4, 1], min: [1, 1],
    fields: [{ key: 'orient', label: 'Orientación', type: 'select', options: [['', 'Automática (según la forma)'], ['h', 'Horizontal'], ['v', 'Vertical']] }],
    create(el, cfg, ctx) {
      el.classList.add('bright');
      const vert = isVertical(el, cfg.orient);
      el.innerHTML = `<div class="m-vol big${vert ? ' vert' : ''}"><span class="br-ico">☀️</span><div class="slider"></div><b class="v-pct">–</b></div>`;
      const pct = el.querySelector('.v-pct');
      let touched = 0;
      const sl = slider(el.querySelector('.slider'), v => {
        touched = Date.now(); pct.textContent = Math.round(v * 100) + '%';
        post(ctx, '/api/brightness', { level: Math.round(v * 100) }).catch(e => ctx.toast(e.message));
      }, vert);
      const load = async () => {
        if (Date.now() - touched < 4000) return;
        try {
          const b = await ctx.api('/api/brightness');
          if (b.level == null) {
            el.innerHTML = '<p class="hint">Tu monitor no deja cambiar el brillo desde el PC. Prueba a activar <b>DDC/CI</b> en el menú del propio monitor.</p>';
            clearInterval(id); return;
          }
          sl.set(b.level / 100); pct.textContent = b.level + '%';
        } catch (e) { pct.textContent = '–'; }
      };
      load();
      const id = setInterval(load, 60000);
      return { destroy: () => clearInterval(id) };
    },
  };

  // ======================= PROCESOS =======================
  W.processes = {
    name: 'Procesos', desc: 'Lo que más gasta, y cerrar apps colgadas', size: [4, 3], min: [3, 2],
    create(el, cfg, ctx) {
      el.classList.add('procs');
      let sort = cfg.sort || 'cpu', list = [], hold = 0;
      el.innerHTML = `<div class="pr-head"><span>Procesos</span><div class="seg"><button data-s="cpu">CPU</button><button data-s="mem">RAM</button></div></div><ul class="pr-list"></ul>`;
      const ul = el.querySelector('.pr-list');
      const paint = () => {
        el.querySelectorAll('[data-s]').forEach(b => b.classList.toggle('on', b.dataset.s === sort));
        const top = list.slice().sort((a, b) => sort === 'cpu' ? b.cpu - a.cpu : b.mem - a.mem).slice(0, 12);
        ul.innerHTML = top.map(p => `<li data-n="${esc(p.name)}"><span class="pr-name">${esc(p.name)}${p.count > 1 ? ` <i>×${p.count}</i>` : ''}</span>
          <b class="${sort === 'cpu' ? 'on' : ''}">${p.cpu}%</b><b class="${sort === 'mem' ? 'on' : ''}">${fmtBytes(p.mem)}</b><button class="pr-kill" aria-label="Cerrar ${esc(p.name)}">✕</button></li>`).join('')
          || '<li class="hint">Cargando…</li>';
      };
      const load = async () => {
        if (Date.now() < hold) return;
        try { list = await ctx.api('/api/procs'); paint(); } catch (e) { ul.innerHTML = `<li class="hint">${esc(e.message)}</li>`; }
      };
      el.onclick = e => {
        if (editing()) return;
        const s = e.target.closest('[data-s]');
        if (s) { sort = s.dataset.s; paint(); return; }
        const k = e.target.closest('.pr-kill'); if (!k) return;
        const name = k.closest('li').dataset.n;
        hold = Date.now() + 3500;
        confirmTap(k, 'Cerrar', async () => {
          try { await post(ctx, '/api/kill', { name }); ctx.toast(`${name} cerrado`); hold = 0; load(); } catch (err) { ctx.toast(err.message); }
        });
      };
      paint(); load();
      const id = setInterval(load, 4000);
      return { destroy: () => clearInterval(id) };
    },
  };

  // ======================= CAPTURA =======================
  W.screenshot = {
    name: 'Captura de pantalla', desc: 'Captura el PC y la ves en la tablet', size: [3, 2], min: [2, 1],
    create(el, cfg, ctx) {
      el.classList.add('shot');
      el.innerHTML = `<div class="shot-prev" hidden><img alt="Última captura"></div>
        <div class="shot-btns"><button class="pick primary" data-a="shot">📸 Capturar</button><button class="pick" data-a="snip">✂️ Recorte</button></div>`;
      const prev = el.querySelector('.shot-prev'), img = prev.querySelector('img');
      let last = null;
      el.onclick = async e => {
        if (editing()) return;
        const a = e.target.closest('[data-a]')?.dataset.a;
        if (a === 'shot') {
          const b = e.target.closest('button'); b.disabled = true; b.textContent = '…';
          try {
            last = await post(ctx, '/api/screenshot');
            img.src = last.image; prev.hidden = false;
            ctx.toast('Guardada en Imágenes › Off Deck');
          } catch (err) { ctx.toast(err.message); }
          b.disabled = false; b.textContent = '📸 Capturar';
        } else if (a === 'snip') {
          post(ctx, '/api/hotkey', { widget: ctx.widgetId, key: 'snip', display: ctx.displayId || '' }).catch(err => ctx.toast(err.message));
        } else if (e.target.closest('.shot-prev') && last) {
          ctx.sheet('Captura', body => {
            body.classList.add('form');
            body.innerHTML = `<img class="shot-big" src="${last.image}" alt="Captura"><p class="muted">${esc(last.file)}</p>`;
          });
        }
      };
    },
  };

  // ======================= ESCRITORIOS =======================
  W.desktops = {
    name: 'Escritorios y ventanas', desc: 'Escritorios virtuales, vista de tareas, notificaciones…', size: [4, 2], min: [2, 1],
    create(el, cfg, ctx) {
      el.classList.add('desk');
      const B = [['prev', '◀', 'Anterior'], ['next', '▶', 'Siguiente'], ['new', '＋', 'Nuevo'], ['close', '✕', 'Cerrar'],
        ['view', '⧉', 'Vista'], ['desktop', '🖥️', 'Escritorio'], ['notif', '🔔', 'Avisos'], ['lock', '🔒', 'Bloquear']];
      el.innerHTML = B.map(([k, i, t]) => `<button class="btn" data-k="${k}"><span class="btn-ico">${i}</span><span class="btn-lbl">${t}</span></button>`).join('');
      el.onclick = e => {
        const b = e.target.closest('[data-k]'); if (!b || editing()) return;
        b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 200);
        post(ctx, '/api/hotkey', { widget: ctx.widgetId, key: b.dataset.k, display: ctx.displayId || '' }).catch(err => ctx.toast(err.message));
      };
    },
  };

  // ======================= DISCORD =======================
  // Modo sencillo (por defecto, sin configurar nada): Micro = micrófono de Windows; Sonido = silencia el audio de Discord.
  // Modo atajos: pulsa las teclas que hayas puesto en Discord. Modo API: la API oficial (avanzado).
  W.discord = {
    name: 'Discord', desc: 'Silenciar el micro y el sonido de Discord', size: [3, 2], min: [2, 1],
    settings(body, cfg, ctx, close) {
      body.classList.add('form');
      const mode = cfg.mode || 'simple';
      body.innerHTML = `<form class="btn-form dc-cfg">
        <label class="dc-mode"><input type="radio" name="mode" value="simple" ${mode === 'simple' ? 'checked' : ''}><span><b>Sencillo</b> (recomendado, no hay que configurar nada)<br><small class="muted">Micro silencia el micrófono del PC (en Discord y en todo lo demás). Sonido silencia solo el audio de Discord.</small></span></label>
        <label class="dc-mode"><input type="radio" name="mode" value="keys" ${mode === 'keys' ? 'checked' : ''}><span><b>Atajos de Discord</b><br><small class="muted">Usa los botones propios de Discord. Hay que grabar dos teclas en Discord una vez.</small></span></label>
        <div class="dc-keys" ${mode === 'keys' ? '' : 'hidden'}>
          <ol class="muted dc-steps"><li>En Discord: <b>Ajustes → Atajos de teclado → Añadir atajo</b> → <b>Activar/desactivar silencio</b>.</li>
            <li>Pulsa <b>Enviar a Discord</b> y, en la cuenta atrás, pulsa <b>Grabar atajo</b> en Discord.</li><li>Repite con ensordecer.</li></ol>
          <label>Atajo de silenciar<input name="muteKeys" placeholder="f13" value="${esc(cfg.muteKeys || '')}"></label>
          <button type="button" class="pick" data-send="mute">Enviar a Discord (silenciar)</button>
          <label>Atajo de ensordecer<input name="deafKeys" placeholder="f14" value="${esc(cfg.deafKeys || '')}"></label>
          <button type="button" class="pick" data-send="deafen">Enviar a Discord (ensordecer)</button>
        </div>
        <label class="dc-mode"><input type="radio" name="mode" value="api" ${mode === 'api' ? 'checked' : ''}><span><b>API oficial</b> (avanzado)<br><small class="muted">Estado real y quién habla en tu canal. Requiere crear una aplicación en el portal de desarrolladores de Discord.</small></span></label>
        <div class="dc-api" ${mode === 'api' ? '' : 'hidden'}>
          <ol class="muted dc-steps"><li><a href="https://discord.com/developers/applications" target="_blank" rel="noopener">discord.com/developers/applications</a> → <b>New Application</b>.</li>
            <li>En <b>OAuth2</b>: copia el <b>Client ID</b> y el <b>Client Secret</b> (Reset Secret). En <b>Redirects</b> añade <code>http://localhost</code> y guarda.</li>
            <li>Desde el PC, pégalos aquí y pulsa <b>Conectar</b>. Acepta la ventana que aparece en Discord.</li></ol>
          <label>Client ID<input name="clientId" inputmode="numeric" autocomplete="off"></label>
          <label>Client Secret<input name="clientSecret" type="password" autocomplete="off"></label>
          <button type="button" class="pick" data-connect>Conectar</button>
        </div>
        <p class="dc-count" aria-live="polite"></p>
        <button class="pick primary">Guardar</button></form>`;
      const f = body.querySelector('form'), count = body.querySelector('.dc-count');
      const msg = t => { count.textContent = t; };
      f.addEventListener('change', e => { if (e.target.name === 'mode') { f.querySelector('.dc-keys').hidden = e.target.value !== 'keys'; f.querySelector('.dc-api').hidden = e.target.value !== 'api'; msg(''); } });
      const store = async () => { cfg.mode = f.mode.value; cfg.muteKeys = f.muteKeys.value.trim(); cfg.deafKeys = f.deafKeys.value.trim(); await ctx.save(); };
      f.querySelectorAll('[data-send]').forEach(b => b.onclick = async () => {
        await store();
        for (let n = 5; n > 0; n--) { msg(`Pulsando en ${n}…`); await new Promise(r => setTimeout(r, 1000)); }
        try { await post(ctx, '/api/hotkey', { widget: ctx.widgetId, key: b.dataset.send, display: ctx.displayId || '' }); msg('✔ Enviado. Si Discord lo ha grabado, ya está listo.'); }
        catch (err) { msg('⚠ ' + err.message); }
      });
      f.querySelector('[data-connect]').onclick = async () => {
        msg('Guardando…');
        try { await post(ctx, '/api/discord/config', { clientId: f.clientId.value, clientSecret: f.clientSecret.value }); }
        catch (err) { return msg('⚠ ' + (/PC/.test(err.message) ? 'Esto se hace desde el PC: el Client Secret no viaja por la red.' : err.message)); }
        msg('Ahora mira Discord en el PC y acepta la ventana de permiso… (si no aparece en 30 s, Discord no ha dado permiso a tu aplicación)');
        try { await post(ctx, '/api/discord/authorize'); msg('✔ Conectado a Discord.'); await store(); }
        catch (err) { msg('⚠ ' + err.message); }
      };
      ctx.api('/api/discord').then(d => { if (cfg.mode === 'api') msg(d.authorized ? '✔ Conectado a Discord.' : d.configured ? (d.running ? 'Falta aceptar el permiso en Discord: pulsa Conectar.' : 'Abre Discord en el PC.') : ''); }).catch(() => {});
      f.onsubmit = async e => { e.preventDefault(); await store(); close(); };
    },
    create(el, cfg, ctx) {
      el.classList.add('dc');
      const mode = cfg.mode || 'simple';
      const st = (window.__offdeckDiscord = window.__offdeckDiscord || {});
      let live = null, micMuted = false, dcMuted = false;
      el.innerHTML = `<div class="dc-btns"><button class="dc-btn" data-k="mute"><span>🎙️</span><b>Micro</b></button><button class="dc-btn" data-k="deafen"><span>🎧</span><b>Sonido</b></button></div><div class="dc-voice" hidden><div class="dc-ch"></div><div class="dc-people"></div></div>`;
      const voice = el.querySelector('.dc-voice');
      const paint = () => {
        let mute, deaf;
        if (live) { mute = live.mute || live.deaf; deaf = live.deaf; }
        else if (mode === 'simple') { mute = micMuted; deaf = dcMuted; }
        else { mute = st.mute || st.deafen; deaf = st.deafen; }
        el.querySelector('[data-k=mute]').classList.toggle('off', !!mute);
        el.querySelector('[data-k=deafen]').classList.toggle('off', !!deaf);
        const ch = live && live.channel;
        voice.hidden = !ch;
        if (ch) {
          el.querySelector('.dc-ch').textContent = '🔊 ' + ch.name;
          el.querySelector('.dc-people').innerHTML = ch.members.map(m => `<span class="dc-p${m.speaking ? ' talk' : ''}${m.mute ? ' muted' : ''}" title="${esc(m.name)}">${m.avatar ? `<img src="${esc(m.avatar)}" alt="">` : `<i>${esc(m.name.slice(0, 1).toUpperCase())}</i>`}<em>${esc(m.name)}</em></span>`).join('');
        }
      };
      const offs = [ctx.on('discord', d => { live = mode === 'api' && d && d.authorized ? d : null; paint(); })];
      let pollId = 0;
      if (mode === 'simple') {
        offs.push(ctx.on('mic', m => { micMuted = !!(m && m.muted); paint(); }));
        const poll = () => ctx.api('/api/mixer').then(list => { const d = (list || []).find(x => /^discord/i.test(x.name)); dcMuted = !!(d && d.muted); paint(); }).catch(() => {});
        poll(); pollId = setInterval(poll, 4000);
      }
      el.onclick = async e => {
        const b = e.target.closest('[data-k]'); if (!b || editing()) return;
        const k = b.dataset.k;
        try {
          if (live) await post(ctx, '/api/discord/toggle', { what: k === 'deafen' ? 'deaf' : 'mute' });
          else if (mode === 'simple') {
            if (k === 'mute') { micMuted = !micMuted; paint(); await ctx.api('/api/mic', { method: 'POST' }); }
            else {
              const list = await ctx.api('/api/mixer'); const d = (list || []).find(x => /^discord/i.test(x.name));
              if (!d) return ctx.toast('Discord no está abierto o aún no ha sonado nada');
              dcMuted = !d.muted; paint(); await post(ctx, '/api/mixer', { name: d.name, mute: true });
            }
          } else { await post(ctx, '/api/hotkey', { widget: ctx.widgetId, key: k, display: ctx.displayId || '' }); st[k] = !st[k]; paint(); }
        } catch (err) { ctx.toast(err.message); }
      };
      el.oncontextmenu = e => { e.preventDefault(); if (mode !== 'keys') return; st.mute = st.deafen = false; paint(); ctx.toast('Estado reiniciado'); };
      paint();
      return { destroy: () => { offs.forEach(f => f()); clearInterval(pollId); } };
    },
  };

  // ======================= TEMPERATURAS =======================
  W.temps = {
    name: 'Temperaturas', desc: 'CPU y gráfica en °C, con aviso de color', size: [3, 2], min: [2, 1],
    fields: [{ key: 'only', label: 'Mostrar', type: 'select', options: [['', 'CPU y gráfica'], ['cpu', 'Solo CPU'], ['gpu', 'Solo gráfica']] }],
    create(el, cfg, ctx) {
      el.classList.add('temps');
      const gauge = (label, v, max) => {
        const p = v == null ? 0 : Math.max(0, Math.min(1, (v - 25) / 75));      // 25 °C → vacío, 100 °C → lleno
        const lvl = v == null ? 'na' : v >= 85 ? 'hot' : v >= 70 ? 'warm' : 'ok';
        const L = 125.66, dash = (L * p).toFixed(1);
        return `<div class="tg ${lvl}"><svg viewBox="0 0 100 60"><path class="tg-bg" d="M10 55 A40 40 0 0 1 90 55"/><path class="tg-fg" d="M10 55 A40 40 0 0 1 90 55" stroke-dasharray="${dash} 200"/></svg>
          <b>${v == null ? '–' : v}<small>°C</small></b><span>${label}</span>${max ? `<em>máx. hoy ${Math.round(max)}°</em>` : ''}</div>`;
      };
      const off = ctx.on('temps', t => {
        const show = [];
        if (cfg.only !== 'gpu') show.push(gauge('CPU', t.cpu, t.max && t.max.cpu));
        if (cfg.only !== 'cpu') show.push(gauge('Gráfica', t.gpu, t.max && t.max.gpu));
        const missingCpu = cfg.only !== 'gpu' && t.cpu == null, missingGpu = cfg.only !== 'cpu' && t.gpu == null;
        el.innerHTML = `<div class="tg-row">${show.join('')}</div>${missingCpu && !t.source ? '<p class="tg-hint">Para la CPU abre <b>LibreHardwareMonitor</b> → Options → <b>Remote Web Server</b> → Run.</p>' : (missingCpu || missingGpu) ? '<button class="linkish tg-why">¿Por qué sale «–»?</button>' : ''}`;
        const why = el.querySelector('.tg-why');
        if (why) why.onclick = () => ctx.sheet('Sensores de temperatura', b => {
          b.classList.add('form');
          b.innerHTML = `<p class="muted">Off Deck lee: <b>${esc(t.source || 'nada')}</b>. Estos son los sensores de temperatura que ve (componente: nombre). Si tu gráfica no aparece, LibreHardwareMonitor no la detecta; si aparece con «?», mándale a Claude una captura de esta lista.</p>
            <ul class="tg-list">${(t.sensors || []).map(x => `<li>${esc(x)}</li>`).join('') || '<li>Ninguno</li>'}</ul>`;
        });
      });
      return { destroy: off };
    },
  };

  // ======================= LUCES (Home Assistant) =======================
  W.lights = {
    name: 'Luces', desc: 'Enciende, apaga y regula tus luces (con Home Assistant)', size: [4, 2], min: [2, 1],
    settings(body, cfg, ctx, close) {
      body.classList.add('form');
      body.innerHTML = `<p class="muted">Off Deck controla las luces a través de <b>Home Assistant</b>, que funciona con casi cualquier marca (Philips Hue, Tapo, Govee, Yeelight, Xiaomi, Tuya…). Si aún no tienes luces, este widget queda listo para cuando las tengas.</p>
        <ol class="muted dc-steps"><li>Instala Home Assistant y añade tus luces.</li><li>En Home Assistant: tu perfil → <b>Seguridad</b> → <b>Tokens de acceso de larga duración</b> → Crear token.</li><li>Pega aquí la dirección y el token <b>desde el PC</b>.</li></ol>
        <form class="btn-form"><label>Dirección de Home Assistant<input name="url" placeholder="http://homeassistant.local:8123"></label>
          <label>Token<input name="token" type="password" autocomplete="off" placeholder="(se queda como está si lo dejas vacío)"></label>
          <label>Mostrar solo estas luces (opcional)<input name="only" value="${esc(cfg.only || '')}" placeholder="salón, escritorio"></label>
          <p class="muted lg-msg"></p><button class="pick primary">Guardar</button></form>`;
      const f = body.querySelector('form'), msg = body.querySelector('.lg-msg');
      ctx.api('/api/lights').then(d => { f.url.value = d.url || ''; msg.textContent = d.configured ? (d.error ? '⚠ ' + d.error : `✔ Conectado: ${d.lights.length} luces encontradas.`) : ''; }).catch(() => {});
      f.onsubmit = async e => {
        e.preventDefault(); cfg.only = f.only.value.trim(); await ctx.save();
        if (f.url.value.trim()) {
          msg.textContent = 'Probando conexión…';
          try { await post(ctx, '/api/lights/config', { url: f.url.value, token: f.token.value }); }
          catch (err) { msg.textContent = /PC/.test(err.message) ? 'La dirección y el token se configuran desde el PC.' : err.message; return; }
        }
        close();
      };
    },
    create(el, cfg, ctx) {
      el.classList.add('lg');
      let list = [];
      const only = String(cfg.only || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
      const paint = d => {
        if (!d.configured) { el.innerHTML = '<div class="empty"><span class="w-ico">💡</span><button class="pick primary">Conectar luces</button></div>'; el.querySelector('button').onclick = () => ctx.openSettings(); return; }
        list = d.lights.filter(l => !only.length || only.some(o => l.name.toLowerCase().includes(o)));
        if (d.error) { el.innerHTML = `<p class="hint">⚠ ${esc(d.error)}</p>`; return; }
        el.innerHTML = list.length ? list.map((l, i) => `<button class="lg-l${l.on ? ' on' : ''}" data-i="${i}" style="${l.color && l.on ? `--lc:${esc(l.color)}` : ''}"><span class="lg-ico">💡</span><b>${esc(l.name)}</b>${l.bri != null && l.on ? `<small>${l.bri}%</small><input type="range" min="1" max="100" value="${l.bri}" aria-label="Brillo de ${esc(l.name)}">` : ''}</button>`).join('') : '<p class="hint">No hay luces en Home Assistant.</p>';
      };
      const load = () => ctx.api('/api/lights').then(paint).catch(err => { el.innerHTML = `<p class="hint">${esc(err.message)}</p>`; });
      el.addEventListener('click', async e => {
        if (e.target.matches('input[type=range]') || editing()) return;
        const b = e.target.closest('.lg-l'); if (!b) return;
        const l = list[+b.dataset.i]; b.classList.toggle('on');
        try { await post(ctx, '/api/lights', { id: l.id, op: 'toggle' }); } catch (err) { ctx.toast(err.message); }
        setTimeout(load, 600);
      });
      el.addEventListener('change', async e => {
        if (!e.target.matches('input[type=range]')) return;
        const l = list[+e.target.closest('.lg-l').dataset.i];
        try { await post(ctx, '/api/lights', { id: l.id, op: 'bri', value: e.target.value }); } catch (err) { ctx.toast(err.message); }
        setTimeout(load, 600);
      });
      load(); const id = setInterval(load, 15000);
      return { destroy: () => clearInterval(id) };
    },
  };

  // ======================= VENTANAS =======================
  // Actúa sobre la última ventana que usaste en el PC (no sobre Off Deck)
  W.windows = {
    name: 'Ventanas', desc: 'Mueve la ventana activa a otro monitor, a un lado o maximízala', size: [3, 2], min: [2, 1],
    create(el, cfg, ctx) {
      el.classList.add('wm');
      const OPS = [['next', '⇆', 'Otro monitor'], ['left', '◧', 'Izquierda'], ['right', '◨', 'Derecha'], ['max', '⬚', 'Maximizar'], ['min', '▁', 'Minimizar'], ['center', '⊡', 'Centrar'], ['desktop', '🖥️', 'Escritorio'], ['close', '✕', 'Cerrar']];
      el.innerHTML = `<div class="wm-app">Ventana: <b>–</b></div><div class="wm-grid">${OPS.map(([op, i, t]) => `<button data-op="${op}" title="${t}"><span>${i}</span><small>${t}</small></button>`).join('')}</div>`;
      const off = ctx.on('fg', d => { if (d && d.name && !/^(off ?deck|electron|explorer)$/i.test(d.name)) el.querySelector('.wm-app b').textContent = d.name; });
      el.onclick = e => {
        const b = e.target.closest('[data-op]'); if (!b || editing()) return;
        const go = () => post(ctx, '/api/window', { op: b.dataset.op }).then(r => { if (r && r.title) el.querySelector('.wm-app b').textContent = r.title; }).catch(err => ctx.toast(err.message));
        if (b.dataset.op === 'close') confirmTap(b, '¿Cerrar?', go); else go();
      };
      return { destroy: off };
    },
  };

  // ======================= BATERÍAS =======================
  const BAT_ICO = { mouse: '🖱️', keyboard: '⌨️', headset: '🎧', gamepad: '🎮', watch: '⌚', other: '🔋' };
  W.battery = {
    name: 'Baterías', desc: 'La batería de ratón, teclado, auriculares y mandos (Bluetooth y Logitech G HUB)', size: [4, 3], min: [2, 2],
    fields: [
      { key: 'hide', label: 'Ocultar estos aparatos (nombres separados por comas)', placeholder: 'Ej.: AirPods, Mando' },
      { key: 'note', type: 'note', label: 'Se leen solos los aparatos Bluetooth que muestran la batería en Windows, y los de Logitech si tienes G HUB abierto. Avisa al 20 % y al 10 %.' },
    ],
    create(el, cfg, ctx) {
      el.classList.add('bt');
      const paint = d => {
        if (!d) return;
        const hide = String(cfg.hide || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean);
        const list = (d.devices || []).filter(x => !hide.some(h => x.name.toLowerCase().includes(h)));
        if (!list.length) {
          el.innerHTML = `<div class="empty"><span class="w-ico">🔋</span><small class="muted">${d.at ? 'No veo ningún aparato con batería' : 'Buscando aparatos…'}</small><button class="bt-why">¿Qué aparatos salen?</button></div>`;
          return;
        }
        el.classList.toggle('few', list.length <= 2);
        el.innerHTML = `<div class="bt-list">${list.map(x => {
          const lv = x.pct == null ? 'na' : x.pct <= 20 ? 'low' : x.pct <= 50 ? 'mid' : 'ok';
          return `<div class="bt-row ${lv}${x.charging ? ' chg' : ''}" title="${esc(x.src || '')}"><span class="bt-ico">${BAT_ICO[x.kind] || '🔋'}</span><div class="bt-mid"><b>${esc(x.name)}</b><i><u style="width:${Math.max(3, x.pct || 0)}%"></u></i></div><span class="bt-pct">${x.pct == null ? '–' : x.pct + '%'}${x.charging ? '<em>⚡</em>' : ''}</span></div>`;
        }).join('')}</div>`;
      };
      el.addEventListener('click', e => {
        if (!e.target.closest('.bt-why') || editing()) return;
        ctx.sheet('Batería de los periféricos', b => {
          b.innerHTML = `<p>Off Deck lee la batería de:</p><ul class="dc-steps">
            <li><b>Aparatos Bluetooth</b> (auriculares, ratones, teclados, mandos): los que en Windows, en <i>Configuración → Bluetooth y dispositivos</i>, enseñan el porcentaje.</li>
            <li><b>Logitech</b> con receptor Lightspeed o Bluetooth: deja <b>G HUB</b> abierto (puede estar minimizado).</li></ul>
            <p class="muted">Razer Synapse, SteelSeries GG, Corsair iCUE y los mandos con el adaptador inalámbrico de Xbox no dejan leer la batería desde fuera. Si usas alguno, dímelo y miro cómo sacarlo.</p>
            <button class="pick primary" data-r><strong>Buscar otra vez</strong><span>Vuelve a mirar los aparatos ahora</span></button>`;
          b.querySelector('[data-r]').onclick = () => { post(ctx, '/api/battery/refresh').then(() => { ctx.toast('Buscando… tarda unos segundos'); ctx.closeSheet(); }).catch(err => ctx.toast(err.message)); };
        });
      });
      const off = ctx.on('battery', paint);
      return { destroy: off };
    },
  };

  // ======================= ESTADO DE SERVICIOS =======================
  const SVC = [['discord', 'Discord'], ['riot', 'League / TFT'], ['steam', 'Steam'], ['epic', 'Epic Games'], ['psn', 'PlayStation'], ['xbox', 'Xbox'], ['twitch', 'Twitch'], ['youtube', 'YouTube'], ['spotify', 'Spotify'], ['netflix', 'Netflix'], ['whatsapp', 'WhatsApp'], ['instagram', 'Instagram'], ['x', 'X (Twitter)'], ['reddit', 'Reddit'], ['gmail', 'Gmail'], ['outlook', 'Outlook'], ['claude', 'Claude'], ['chatgpt', 'ChatGPT'], ['github', 'GitHub'], ['cloudflare', 'Cloudflare']];
  const SVC_DEF = ['discord', 'riot', 'steam', 'spotify', 'youtube', 'whatsapp'];
  const SVC_TXT = { ok: 'Funciona', minor: 'Con fallos', major: 'Caído', maint: 'En mantenimiento', down: 'No responde', unknown: 'Sin datos' };
  W.services = {
    name: 'Estado de servicios', desc: '¿Se ha caído Discord, Steam o el LoL? Páginas de estado oficiales + enlace a Downdetector', size: [4, 3], min: [2, 2],
    fields: [
      { key: 'note', type: 'note', label: 'Elige qué servicios vigilar. Tocar uno abre su página de Downdetector en el PC, con los reportes de la gente.' },
      ...SVC.map(([k, n]) => ({ key: 'on_' + k, label: n, type: 'checkbox' })),
      { key: 'custom', label: 'Otros (nombre=web de estado, separados por comas)', placeholder: 'Ej.: Notion=https://www.notion-status.com' },
    ],
    create(el, cfg, ctx) {
      el.classList.add('sv');
      if (!SVC.some(([k]) => ('on_' + k) in cfg)) for (const k of SVC_DEF) cfg['on_' + k] = true;
      const items = () => {
        const list = SVC.filter(([k]) => cfg['on_' + k]).map(([k]) => k);
        for (const part of String(cfg.custom || '').split(',')) {
          const m = part.match(/^\s*([^=]+?)\s*=\s*(https:\/\/\S+)\s*$/); if (m) list.push({ id: 'c:' + m[1].toLowerCase(), name: m[1], url: m[2] });
        }
        return list;
      };
      let data = null, busy = false;
      const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'ahora' : `hace ${m} min`; };
      const paint = () => {
        if (!data) { el.innerHTML = '<div class="empty"><small class="muted">Mirando…</small></div>'; return; }
        const its = data.items || [];
        const bad = its.filter(x => x.level !== 'ok' && x.level !== 'unknown').length;
        el.innerHTML = `<div class="sv-top"><b class="${bad ? 'bad' : 'good'}">${data.offline ? '📡 Parece que tu PC no tiene internet' : bad ? `⚠️ ${bad} con problemas` : '✓ Todo funciona'}</b><button class="sv-re" aria-label="Actualizar">↻ <small>${ago(data.at)}</small></button></div>
          <div class="sv-grid">${its.map(x => `<button class="sv-it lv-${x.level}" data-dd="${esc(x.dd || '')}" title="${esc(x.text || '')}"><i></i><span class="sv-n">${esc(x.icon || '')} ${esc(x.name)}</span><small>${esc(x.level === 'ok' ? SVC_TXT.ok : x.text || SVC_TXT[x.level])}</small></button>`).join('')}</div>`;
      };
      const load = force => {
        if (busy) return; busy = true;
        post(ctx, '/api/svc', { items: items(), force }).then(d => { data = d; paint(); }).catch(err => { if (!data) el.innerHTML = `<p class="hint">${esc(err.message)}</p>`; }).finally(() => { busy = false; });
      };
      el.addEventListener('click', e => {
        if (editing()) return;
        if (e.target.closest('.sv-re')) { load(true); return; }
        const b = e.target.closest('.sv-it'); if (!b) return;
        if (!b.dataset.dd) { ctx.toast(b.title || 'Sin enlace a Downdetector'); return; }
        post(ctx, '/api/svc/open', { url: b.dataset.dd }).then(() => ctx.toast('Abriendo Downdetector en el PC')).catch(err => ctx.toast(err.message));
      });
      const off = ctx.on('svc', s => {
        if (!s || !data) return;
        const mine = new Set(items().map(x => typeof x === 'string' ? x : x.id));
        const upd = (s.items || []).filter(x => mine.has(x.id)); if (!upd.length) return;
        const map = new Map(data.items.map(x => [x.id, x])); for (const x of upd) map.set(x.id, x);
        data = { items: [...map.values()], offline: s.offline, at: s.at }; paint();
      });
      paint(); load(false);
      const id = setInterval(() => load(false), 180000);
      return { destroy: () => { off(); clearInterval(id); } };
    },
  };

  // ======================= NOTIFICACIONES =======================
  W.notifs = {
    name: 'Notificaciones', desc: 'Los avisos de Windows (WhatsApp, Discord, correo…) en la tablet', size: [4, 3], min: [2, 2],
    fields: [{ key: 'hideText', label: 'Ocultar el texto de los mensajes (solo app y remitente)', type: 'checkbox' }, { key: 'toast', label: 'Avisar también con un aviso flotante', type: 'checkbox' }],
    create(el, cfg, ctx) {
      el.classList.add('nt');
      let seen = null;
      const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : new Date(t).toLocaleDateString('es-ES'); };
      let last = null;
      const render = d => {
        if (!d) return; last = d;
        if (d.error && !(d.items || []).length) { el.innerHTML = `<p class="hint">${esc(d.error)}</p>`; return; }
        const items = (d.items || []).slice(0, 12);
        if (seen != null && cfg.toast) { const nw = items.filter(n => n.id > seen); if (nw.length) ctx.toast(`🔔 ${nw[0].app}: ${nw[0].title}`); }
        seen = items.length ? Math.max(...items.map(n => n.id)) : (seen || 0);
        el.innerHTML = items.length ? `<div class="nt-list">${items.map(n => `<div class="nt-item"><span class="nt-ico">${esc(n.icon || '🔔')}</span><div class="nt-txt"><b>${esc(n.title || n.app)}</b>${!cfg.hideText && n.body ? `<span>${esc(n.body)}</span>` : ''}<small>${esc(n.app)} · ${ago(n.at)}</small></div></div>`).join('')}</div>`
          : '<div class="empty"><span class="w-ico">🔔</span><small class="muted">Sin notificaciones</small></div>';
      };
      const off = ctx.on('notifs', render);
      const id = setInterval(() => { if (last) { const keep = cfg.toast; cfg.toast = false; render(last); cfg.toast = keep; } }, 60000);   // refresca "hace X min"
      return { destroy: () => { off(); clearInterval(id); } };
    },
  };

  // ======================= PRIORIDADES =======================
  W.prios = {
    name: 'Prioridades', desc: 'Lista corta de lo importante, con prioridad y proyecto', size: [4, 3], min: [2, 2],
    create(el, cfg, ctx) {
      el.classList.add('pr');
      let list = [];
      const P = { 1: 'Alta', 2: 'Media', 3: 'Baja' };
      const paint = () => {
        const open = list.filter(t => !t.done).sort((a, b) => a.prio - b.prio || a.at - b.at), done = list.filter(t => t.done).slice(0, 3);
        el.innerHTML = `<form class="pr-add"><input name="t" placeholder="Añadir… (#proyecto)" maxlength="80" autocomplete="off"><button aria-label="Añadir">＋</button></form>
          <ul class="pr-list">${open.map(t => `<li class="p${t.prio}" data-id="${t.id}"><button class="pr-chk" aria-label="Hecho"></button><span class="pr-t">${esc(t.text)}${t.project ? ` <em>#${esc(t.project)}</em>` : ''}</span><button class="pr-p" title="Cambiar prioridad">${P[t.prio]}</button></li>`).join('')}
          ${done.map(t => `<li class="done" data-id="${t.id}"><button class="pr-chk on" aria-label="Deshacer"></button><span class="pr-t">${esc(t.text)}</span><button class="pr-del" aria-label="Borrar">✕</button></li>`).join('')}
          ${!list.length ? '<li class="pr-empty muted">Nada pendiente 🎉</li>' : ''}</ul>`;
      };
      const save = l => ctx.api('/api/prios', { method: 'PUT', body: JSON.stringify(l) }).catch(err => ctx.toast(err.message));
      const off = ctx.on('prios', l => { list = Array.isArray(l) ? l : []; if (!el.contains(document.activeElement) || document.activeElement.name !== 't') paint(); });
      el.addEventListener('submit', e => {
        e.preventDefault(); if (editing()) return;
        let text = e.target.t.value.trim(); if (!text) return;
        const m = text.match(/#([\wáéíóúñ-]+)/i); const project = m ? m[1] : '';
        text = text.replace(/#[\wáéíóúñ-]+/i, '').trim() || project;
        list.push({ id: Date.now(), text, project, prio: 2, done: false, at: Date.now() }); paint(); save(list);
        el.querySelector('[name=t]').focus();
      });
      el.addEventListener('click', e => {
        const b = e.target.closest('button'); const li = e.target.closest('li[data-id]'); if (!b || !li || editing()) return;
        const t = list.find(x => String(x.id) === li.dataset.id); if (!t) return;
        if (b.classList.contains('pr-chk')) { t.done = !t.done; t.doneAt = Date.now(); }
        else if (b.classList.contains('pr-p')) t.prio = t.prio % 3 + 1;
        else if (b.classList.contains('pr-del')) list = list.filter(x => x !== t);
        paint(); save(list);
      });
      return { destroy: off };
    },
  };

  // ======================= APPS DE OFFSCRIPT: PRIOR Y HOI =======================
  // Ajustes comunes: entrar con la cuenta de la app (solo desde el PC; se guarda la sesión, no la contraseña)
  function oxLogin(app, label, body, cfg, ctx, close, extra) {
    body.classList.add('form');
    ctx.api('/api/ox/' + app).then(st => {
      body.innerHTML = `<form class="btn-form">
        ${st.connected ? `<p>✔ Conectado a ${label}${st.email ? ' como <b>' + esc(st.email) + '</b>' : ''}.</p><button type="button" class="pick" data-out>Cerrar sesión</button>`
          : `<p class="muted">Entra con tu cuenta de ${label} (la misma de la app). Off Deck guarda solo la sesión, nunca la contraseña.</p>
          <label>Email<input name="email" type="email" autocomplete="username"></label>
          <label>Contraseña<input name="password" type="password" autocomplete="current-password"></label>
          <button type="button" class="pick primary" data-in>Entrar</button>`}
        ${extra || ''}<p class="muted ox-msg"></p><button class="pick">Guardar</button></form>`;
      const f = body.querySelector('form'), msg = body.querySelector('.ox-msg');
      const i = f.querySelector('[data-in]');
      if (i) i.onclick = async () => { msg.textContent = 'Entrando…'; try { await post(ctx, `/api/ox/${app}/login`, { email: f.email.value, password: f.password.value }); oxLogin(app, label, body, cfg, ctx, close, extra); } catch (err) { msg.textContent = '⚠ ' + err.message; } };
      const o = f.querySelector('[data-out]');
      if (o) o.onclick = async () => { await post(ctx, `/api/ox/${app}/logout`).catch(() => {}); oxLogin(app, label, body, cfg, ctx, close, extra); };
      f.onsubmit = async e => { e.preventDefault(); f.querySelectorAll('[data-cfg]').forEach(x => { cfg[x.name] = x.type === 'checkbox' ? x.checked : x.value; }); await ctx.save(); close(); };
    }).catch(err => { body.textContent = err.message; });
  }

  W.prior = {
    name: 'Prior', desc: 'Lo que toca hacer ahora, desde tu app Prior', size: [4, 4], min: [3, 2],
    settings: (body, cfg, ctx, close) => oxLogin('prior', 'Prior', body, cfg, ctx, close),
    create(el, cfg, ctx) {
      el.classList.add('pri');
      const off = ctx.on('prior', st => {
        if (!st || !st.connected) { el.innerHTML = '<div class="empty"><span class="w-ico">🎯</span><button class="pick primary">Conectar Prior</button></div>'; el.querySelector('button').onclick = () => ctx.openSettings(); return; }
        if (st.error && !st.picks) { el.innerHTML = `<p class="hint">⚠ ${esc(st.error)}</p>`; return; }
        el.innerHTML = `<div class="pri-head"><b>Ahora</b><span>${st.pending} pendientes · ${st.doing} en marcha · ✓ ${st.doneToday} hoy</span></div>
          <div class="pri-list">${(st.picks || []).slice(0, cfg.count ? +cfg.count : 3).map((c, i) => `<div class="pri-card${i === 0 ? ' first' : ''}" data-id="${esc(c.id)}">
              <div class="pri-txt"><b>${esc(c.title)}</b><small>${c.why ? `<em>${esc(c.why)}</em>` : ''}${c.project ? `<i style="--pc:${esc(c.project.color || 'var(--accent)')}">${esc(c.project.icon || '')} ${esc(c.project.name)}</i>` : '<i>Bandeja</i>'}</small></div>
              ${c.status !== 'doing' ? '<button data-op="start" title="Empezar">▶</button>' : '<span class="pri-doing" title="En marcha">●</span>'}<button data-op="done" class="pri-done" title="Hecho">✓</button></div>`).join('') || '<p class="muted">Nada pendiente 🎉</p>'}</div>
          <form class="pri-add"><input name="t" placeholder="Apuntar en Prior…" maxlength="200" autocomplete="off"><button>＋</button></form>`;
      });
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-op]'); if (!b || editing()) return;
        b.disabled = true;
        post(ctx, '/api/ox/prior', { op: b.dataset.op, id: b.closest('[data-id]').dataset.id }).then(() => { if (b.dataset.op === 'done') ctx.toast('✓ Hecho en Prior'); }).catch(err => { b.disabled = false; ctx.toast(err.message); });
      });
      el.addEventListener('submit', e => {
        e.preventDefault(); if (editing()) return;
        const t = e.target.t.value.trim(); if (!t) return;
        post(ctx, '/api/ox/prior', { op: 'add', title: t }).then(() => ctx.toast('Apuntado en la bandeja de Prior')).catch(err => ctx.toast(err.message));
      });
      return { destroy: off };
    },
  };

  W.hoi = {
    name: 'Hoi', desc: 'Tus chats de Hoi: quién te ha escrito y responder rápido', size: [4, 4], min: [2, 2],
    settings: (body, cfg, ctx, close) => oxLogin('hoi', 'Hoi', body, cfg, ctx, close, `<label class="check"><input type="checkbox" name="hideText" data-cfg ${cfg.hideText ? 'checked' : ''}>Ocultar el texto de los mensajes</label>`),
    create(el, cfg, ctx) {
      el.classList.add('hoiw');
      let st = null;
      const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'ahora' : m < 60 ? m + ' min' : m < 1440 ? Math.round(m / 60) + ' h' : new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }); };
      const off = ctx.on('hoi', d => {
        st = d;
        if (!d || !d.connected) { el.innerHTML = '<div class="empty"><span class="w-ico">💬</span><button class="pick primary">Conectar Hoi</button></div>'; el.querySelector('button').onclick = () => ctx.openSettings(); return; }
        if (d.error && !d.chats) { el.innerHTML = `<p class="hint">⚠ ${esc(d.error)}</p>`; return; }
        el.innerHTML = `<div class="hoi-head"><b>Hoi</b>${d.unread ? `<span class="hoi-badge">${d.unread}</span>` : '<span class="muted">Todo leído</span>'}</div>
          <div class="hoi-list">${(d.chats || []).map(c => `<button class="hoi-chat${c.unread ? ' unread' : ''}" data-id="${esc(c.id)}">
            <span class="hoi-av" style="${c.color ? `--hc:${esc(c.color)}` : ''}">${c.avatar ? `<img src="${esc(c.avatar)}" alt="">` : esc((c.name || '?').slice(0, 1).toUpperCase())}</span>
            <span class="hoi-txt"><b>${c.pinned ? '📌 ' : ''}${esc(c.name)}${c.muted ? ' 🔕' : ''}</b><small>${c.last ? (c.last.mine ? 'Tú: ' : '') + (cfg.hideText && c.last.text && !/^.️? /.test(c.last.text) ? 'Mensaje' : esc(c.last.text)) : ''}</small></span>
            <span class="hoi-meta"><small>${ago(c.last && c.last.at)}</small>${c.unread ? `<i>${c.unread}</i>` : ''}</span></button>`).join('') || '<p class="muted">Sin chats</p>'}</div>`;
      });
      el.addEventListener('click', e => {
        const b = e.target.closest('.hoi-chat'); if (!b || editing() || !st) return;
        const c = (st.chats || []).find(x => x.id === b.dataset.id); if (!c) return;
        ctx.sheet(c.name, sheet => {
          sheet.classList.add('form');
          sheet.innerHTML = `<form class="btn-form">${c.last && !cfg.hideText ? `<p class="muted">Último: ${c.last.mine ? 'tú' : esc(c.name)} · ${esc(c.last.text || '')}</p>` : ''}
            <textarea name="t" rows="3" placeholder="Escribe a ${esc(c.name)}…"></textarea>
            <div class="row2"><button type="button" class="pick" data-buzz>📳 Zumbido</button><button type="button" class="pick" data-read>Marcar leído</button><button class="pick primary">Enviar</button></div></form>`;
          const f = sheet.querySelector('form');
          const act = (op, text) => post(ctx, '/api/ox/hoi', { op, chat: c.id, text }).then(() => { ctx.closeSheet(); ctx.toast(op === 'send' ? 'Enviado' : op === 'buzz' ? '📳 Zumbido enviado' : 'Marcado como leído'); }).catch(err => ctx.toast(err.message));
          f.onsubmit = ev => { ev.preventDefault(); const t = f.t.value.trim(); if (t) act('send', t); };
          f.querySelector('[data-buzz]').onclick = () => act('buzz');
          f.querySelector('[data-read]').onclick = () => act('read');
          setTimeout(() => f.t.focus(), 100);
        });
      });
      return { destroy: off };
    },
  };

  // ======================= OBS =======================
  W.obs = {
    name: 'OBS Studio', desc: 'Escenas, grabar, emitir y silenciar micro', size: [4, 3], min: [3, 2],
    create(el, cfg, ctx) {
      el.classList.add('obsw');
      const off = ctx.on('obs', o => {
        if (!o.enabled) {
          el.innerHTML = '<div class="empty"><span class="w-ico">🎬</span><button class="pick primary">Conectar OBS</button></div>';
          el.querySelector('button').onclick = () => ctx.openSettings();
          return;
        }
        if (!o.connected) {
          el.innerHTML = `<div class="obs-head"><span class="dot bad"></span><b>OBS</b></div><p class="hint">${esc(o.error || 'Conectando…')}</p>`;
          return;
        }
        el.innerHTML = `<div class="obs-head"><span class="dot ok"></span><b>OBS</b>
            <span class="obs-live">${o.streaming ? '<i class="live">EN DIRECTO</i>' : ''}${o.recording ? '<i class="rec">● REC</i>' : ''}</span></div>
          <div class="obs-scenes">${o.scenes.map(s => `<button class="obs-scene${s === o.current ? ' on' : ''}" data-scene="${esc(s)}">${esc(s)}</button>`).join('')}</div>
          <div class="obs-ctrl">
            <button class="obs-rec${o.recording ? ' on' : ''}" data-op="record">${o.recording ? '■ Parar' : '● Grabar'}</button>
            <button class="obs-stream${o.streaming ? ' on' : ''}" data-op="stream">${o.streaming ? '■ Terminar' : '📡 Emitir'}</button>
            <button class="obs-clip${o.replay ? ' on' : ''}" data-op="clip" title="${o.replay ? 'Guardar los últimos segundos' : 'Encender el búfer de repetición'}">🎬 Clip</button>
            ${o.inputs.map(i => `<button class="obs-in${i.muted ? ' muted' : ''}" data-input="${esc(i.name)}" title="${esc(i.name)}">${i.kind === 'mic' ? (i.muted ? '🔇' : '🎙️') : (i.muted ? '🔇' : '🔊')}</button>`).join('')}
          </div>`;
      });
      el.onclick = e => {
        if (editing()) return;
        const b = e.target.closest('button'); if (!b) return;
        const run = body => post(ctx, '/api/obs', body).catch(err => ctx.toast(err.message));
        if (b.dataset.scene) run({ op: 'scene', scene: b.dataset.scene });
        else if (b.dataset.input) run({ op: 'mute', input: b.dataset.input });
        else if (b.dataset.op === 'record') run({ op: 'record' });
        else if (b.dataset.op === 'clip') post(ctx, '/api/obs', { op: 'clip' }).then(r => { if (r && r.message) ctx.toast(r.message); }).catch(err => ctx.toast(err.message));
        else if (b.dataset.op === 'stream') confirmTap(b, b.classList.contains('on') ? '¿Terminar?' : '¿Emitir?', () => run({ op: 'stream' }));
      };
      return { destroy: off };
    },
    settings(body, cfg, ctx, done) {
      body.classList.add('form');
      ctx.api('/api/obs').then(o => {
        body.innerHTML = `<form class="btn-form">
          <p class="muted">En OBS: <b>Herramientas → Ajustes del servidor WebSocket</b> → marca "Activar servidor WebSocket". En "Mostrar información de conexión" verás el puerto y la contraseña.</p>
          <div class="two"><label>Dirección<input name="host" value="${esc(o.host || '127.0.0.1')}"></label><label>Puerto<input name="port" type="number" value="${o.port || 4455}"></label></div>
          <label>Contraseña<input name="password" type="password" placeholder="${o.hasPassword ? '•••••• (guardada; escribe para cambiarla)' : 'La del servidor WebSocket de OBS'}" autocomplete="off"></label>
          <label class="check"><input type="checkbox" name="enabled" ${o.enabled || !o.hasPassword ? 'checked' : ''}>Conectar con OBS</label>
          <button class="pick primary">Guardar</button></form>`;
        body.querySelector('form').onsubmit = async e => {
          e.preventDefault();
          const f = e.target.elements;
          try { await post(ctx, '/api/obs/config', { host: f.host.value.trim(), port: +f.port.value, password: f.password.value, enabled: f.enabled.checked }); done(); }
          catch (err) { ctx.toast(err.message); }
        };
      }).catch(e => { body.innerHTML = `<p class="hint">${esc(e.message)}</p>`; });
    },
  };

  // ======================= YOUTUBE =======================
  W.youtube = {
    name: 'YouTube', desc: 'Suscriptores, visitas y tu último vídeo', size: [4, 2], min: [2, 2],
    create(el, cfg, ctx) {
      el.classList.add('yt');
      const load = async () => {
        let d;
        try { d = await ctx.api('/api/youtube'); }
        catch (e) {
          if (/Configura/.test(e.message)) {
            el.innerHTML = '<div class="empty"><span class="w-ico">▶️</span><button class="pick primary">Conectar mi canal</button></div>';
            el.querySelector('button').onclick = () => ctx.openSettings();
          } else el.innerHTML = `<p class="hint">${esc(e.message)}</p>`;
          return;
        }
        const today = d.subsToday ? `<i class="${d.subsToday > 0 ? 'up' : 'down'}">${d.subsToday > 0 ? '+' : ''}${d.subsToday} hoy</i>` : '';
        el.innerHTML = `<div class="yt-head">${d.thumb ? `<img src="${esc(d.thumb)}" alt="">` : ''}<b>${esc(d.title)}</b></div>
          <div class="yt-stats">
            <div class="yt-subs"><b>${d.subs == null ? 'Oculto' : d.subs.toLocaleString('es-ES')}</b><span>suscriptores ${today}</span></div>
            <div><b>${fmtNum(d.views)}</b><span>visitas</span></div><div><b>${d.videos}</b><span>vídeos</span></div>
          </div>
          ${d.latest ? `<div class="yt-last">${d.latest.thumb ? `<img src="${esc(d.latest.thumb)}" alt="">` : ''}<div><small>Último vídeo</small><p>${esc(d.latest.title)}</p>
            <small>${d.latest.views != null ? fmtNum(d.latest.views) + ' visitas' : ''}${d.latest.likes != null ? ' · ' + fmtNum(d.latest.likes) + ' me gusta' : ''}</small></div></div>` : ''}`;
      };
      load();
      const id = setInterval(load, 10 * 60000);
      return { destroy: () => clearInterval(id) };
    },
    settings(body, cfg, ctx, done) {
      body.classList.add('form');
      ctx.api('/api/youtube/config').then(c => {
        body.innerHTML = `<form class="btn-form">
          <label>Tu canal<input name="channel" value="${esc(c.channel)}" placeholder="@tucanal"></label>
          <label>Clave de la API de YouTube<input name="apiKey" type="password" placeholder="${c.hasKey ? '•••••• (guardada; escribe para cambiarla)' : 'AIza…'}" autocomplete="off"></label>
          <details class="muted"><summary>Cómo conseguir la clave (gratis, 3 minutos)</summary>
            <ol><li>Entra en <b>console.cloud.google.com</b> con tu cuenta de Google y crea un proyecto.</li>
            <li>En "APIs y servicios → Biblioteca" busca <b>YouTube Data API v3</b> y pulsa Habilitar.</li>
            <li>En "Credenciales" → Crear credenciales → <b>Clave de API</b>. Cópiala aquí.</li>
            <li>Recomendado: en la clave, "Restringir clave" → solo YouTube Data API v3.</li></ol>
            <p>La clave se guarda solo en tu PC (no en la tablet).</p></details>
          <button class="pick primary">Guardar</button></form>`;
        body.querySelector('form').onsubmit = async e => {
          e.preventDefault();
          const f = e.target.elements;
          try { await post(ctx, '/api/youtube/config', { channel: f.channel.value, apiKey: f.apiKey.value }); done(); }
          catch (err) { ctx.toast(err.message); }
        };
      }).catch(e => { body.innerHTML = `<p class="hint">${esc(e.message)}</p>`; });
    },
  };

  // ======================= WEB =======================
  const WEB_PRESETS = [
    ['MetaTFT · comps', 'https://www.metatft.com/comps'],
    ['TFT Academy', 'https://tftacademy.com/tierlist/comps'],
    ['tactics.tools', 'https://tactics.tools/team-compositions'],
    ['Mobalytics', 'https://mobalytics.gg/tft/team-comps'],
  ];
  const openFull = url => {
    if (window.OffDeckApp && window.OffDeckApp.openWeb) window.OffDeckApp.openWeb(url);
    else window.open(url, '_blank', 'noopener');
  };
  W.web = {
    name: 'Web', desc: 'Una web dentro del panel (comps de TFT, guías, lo que quieras)', size: [6, 5], min: [3, 2],
    create(el, cfg, ctx) {
      el.classList.add('webw');
      el.closest('.widget').classList.add('bleed');
      if (!cfg.url) {
        el.innerHTML = `<div class="empty"><span class="w-ico">🌐</span><div class="web-presets">${WEB_PRESETS.map(([n, u]) => `<button class="pick" data-u="${esc(u)}">${esc(n)}</button>`).join('')}</div>
          <button class="linkish" data-other>Otra web…</button></div>`;
        el.onclick = e => {
          const b = e.target.closest('[data-u]');
          if (b) { cfg.url = b.dataset.u; ctx.save(); W.web.create(el, cfg, ctx); return; }
          if (e.target.closest('[data-other]')) ctx.openSettings();
        };
        return;
      }
      const z = Math.max(0.4, Math.min(1, (+cfg.zoom || 100) / 100));
      el.innerHTML = `<div class="web-frame"><iframe src="${esc(cfg.url)}" style="width:${100 / z}%;height:${100 / z}%;transform:scale(${z})"
          referrerpolicy="no-referrer-when-downgrade" allow="clipboard-write; fullscreen" loading="lazy" title="${esc(cfg.url)}"></iframe></div>
        <div class="web-bar"><button data-a="reload" aria-label="Recargar">↻</button><button data-a="full" aria-label="Abrir a pantalla completa">⤢</button></div>
        <p class="web-tip">¿Se queda en blanco? Esa web no se deja mostrar dentro de otra: pulsa ⤢.</p>`;
      const frame = el.querySelector('iframe');
      setTimeout(() => { const t = el.querySelector('.web-tip'); if (t) t.remove(); }, 12000);
      el.querySelector('.web-bar').onclick = e => {
        const a = e.target.closest('[data-a]')?.dataset.a; if (!a || editing()) return;
        if (a === 'reload') frame.src = cfg.url;
        if (a === 'full') openFull(cfg.url);
      };
    },
    settings(body, cfg, ctx, done) {
      body.classList.add('form');
      body.innerHTML = `<form class="btn-form">
        <div class="web-presets">${WEB_PRESETS.map(([n, u]) => `<button type="button" class="pick" data-u="${esc(u)}">${esc(n)}</button>`).join('')}</div>
        <label>Dirección<input name="url" type="url" value="${esc(cfg.url || '')}" placeholder="https://…"></label>
        <label>Zoom<select name="zoom">${[100, 90, 80, 70, 60, 50].map(v => `<option value="${v}" ${(+cfg.zoom || 100) === v ? 'selected' : ''}>${v} %</option>`).join('')}</select></label>
        <p class="muted">Con menos zoom cabe más contenido de la web en el widget.</p>
        <button class="pick primary">Guardar</button></form>`;
      const f = body.querySelector('form');
      f.onclick = e => { const b = e.target.closest('[data-u]'); if (b) f.elements.url.value = b.dataset.u; };
      f.onsubmit = e => {
        e.preventDefault();
        const u = f.elements.url.value.trim();
        if (u && !/^https?:\/\//i.test(u)) return ctx.toast('La dirección debe empezar por https://');
        cfg.url = u; cfg.zoom = +f.elements.zoom.value; ctx.save(); done();
      };
    },
  };
})();
