// Off Deck — catálogo de widgets
// Cada widget: { name, desc, size: [ancho, alto], min: [ancho, alto], fields? | settings?, create(el, cfg, ctx) → { destroy? } }
// ctx: on(evento, fn), onConnection(fn), api(ruta, opciones), token, widgetId, sheet(título, fn), closeSheet(), toast(msg), save(), openSettings()

'use strict';
(() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtBytes = b => {
    if (b == null) return '–';
    const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (b >= 100 || i === 0 ? Math.round(b) : b.toFixed(1)) + ' ' + u[i];
  };
  const fmtRate = b => b == null ? '–' : fmtBytes(b) + '/s';
  const fmtNum = n => n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' k' : String(n);
  const pct = (a, b) => b ? Math.round((a / b) * 100) : 0;
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const editing = () => document.body.classList.contains('editing');
  const withKey = (url, ctx) => url + (ctx.token ? (url.includes('?') ? '&' : '?') + 'k=' + encodeURIComponent(ctx.token) : '');

  function sparkline(values, max) {
    const v = (values || []).filter(x => x != null);
    if (v.length < 2) return '';
    const m = max || Math.max(...v, 1);
    const pts = values.map((x, i) => `${((i / (values.length - 1)) * 100).toFixed(1)},${(x == null ? 30 : 30 - (x / m) * 27).toFixed(1)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none"><polyline points="${pts}" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function ring(percent, label, sub) {
    const r = 42, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, percent || 0));
    return `<div class="ring${p > 85 ? ' hot' : ''}"><svg viewBox="0 0 100 100"><circle class="r-bg" cx="50" cy="50" r="${r}"/>
      <circle class="r-fg" cx="50" cy="50" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - p / 100)).toFixed(1)}"/></svg>
      <div class="r-txt"><b>${percent == null ? '–' : Math.round(p) + '%'}</b><span>${label}</span></div>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  }

  const ICON = {
    prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9.5 12z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l10.5-7z"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
    vol: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 5V4L8 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
    mute: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 5V4L8 9zm12.6 3 2.9-2.9-1.4-1.4-2.9 2.9-2.9-2.9-1.4 1.4 2.9 2.9-2.9 2.9 1.4 1.4 2.9-2.9 2.9 2.9 1.4-1.4z"/></svg>',
    mic: '<svg viewBox="0 0 24 24"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1a7 7 0 0 0 6-6.9z"/></svg>',
    micOff: '<svg viewBox="0 0 24 24"><path d="M19 11h-2c0 .7-.2 1.4-.4 2l1.5 1.5c.6-1 .9-2.2.9-3.5zm-4 .2V5a3 3 0 0 0-5.9-.8L15 10v1.2zM4.3 3 3 4.3l6 6V11a3 3 0 0 0 4.4 2.6l1.6 1.6A5 5 0 0 1 7 11H5a7 7 0 0 0 6 6.9V21h2v-3.1c1-.1 1.9-.5 2.7-1l4 4 1.3-1.3z"/></svg>',
  };

  // ---------- tiempo: códigos WMO ----------
  const WMO = {
    0: ['☀️', 'Despejado'], 1: ['🌤️', 'Casi despejado'], 2: ['⛅', 'Parcialmente nublado'], 3: ['☁️', 'Nublado'],
    45: ['🌫️', 'Niebla'], 48: ['🌫️', 'Niebla helada'], 51: ['🌦️', 'Llovizna débil'], 53: ['🌦️', 'Llovizna'], 55: ['🌧️', 'Llovizna intensa'],
    56: ['🌧️', 'Llovizna helada'], 57: ['🌧️', 'Llovizna helada'], 61: ['🌦️', 'Lluvia débil'], 63: ['🌧️', 'Lluvia'], 65: ['🌧️', 'Lluvia fuerte'],
    66: ['🌧️', 'Lluvia helada'], 67: ['🌧️', 'Lluvia helada'], 71: ['🌨️', 'Nieve débil'], 73: ['🌨️', 'Nieve'], 75: ['❄️', 'Nieve fuerte'],
    77: ['🌨️', 'Granizo fino'], 80: ['🌦️', 'Chubascos'], 81: ['🌧️', 'Chubascos'], 82: ['⛈️', 'Chubascos fuertes'],
    85: ['🌨️', 'Chubascos de nieve'], 86: ['🌨️', 'Chubascos de nieve'], 95: ['⛈️', 'Tormenta'], 96: ['⛈️', 'Tormenta con granizo'], 99: ['⛈️', 'Tormenta con granizo'],
  };
  const wmo = (c, day = true) => {
    if (!day && c === 0) return ['🌙', 'Despejado'];
    if (!day && c === 1) return ['🌙', 'Casi despejado'];
    return WMO[c] || ['🌡️', '—'];
  };
  // Si el PC no puede consultar el tiempo, la tablet lo pide directamente
  async function weatherDirect(city) {
    const tries = [city, city.split(',')[0].trim()].filter((v, i, a) => v && a.indexOf(v) === i);
    let place = null;
    for (const name of tries) {
      const g = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&name=${encodeURIComponent(name)}`)).json();
      if (g.results && g.results[0]) { place = g.results[0]; break; }
    }
    if (!place) throw new Error(`No encuentro "${city}". Prueba solo con el nombre de la ciudad.`);
    const q = new URLSearchParams({
      latitude: place.latitude, longitude: place.longitude, timezone: 'auto', forecast_days: '6',
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min',
    });
    const f = await (await fetch(`https://api.open-meteo.com/v1/forecast?${q}`)).json();
    return {
      place: place.name,
      now: { temp: f.current.temperature_2m, feels: f.current.apparent_temperature, humidity: f.current.relative_humidity_2m, code: f.current.weather_code, wind: f.current.wind_speed_10m, day: !!f.current.is_day },
      days: f.daily.time.map((d, i) => ({ date: d, code: f.daily.weather_code[i], max: f.daily.temperature_2m_max[i], min: f.daily.temperature_2m_min[i] })),
    };
  }

  const appName = id => {
    const s = String(id || '').toLowerCase();
    if (s.includes('spotify')) return 'Spotify';
    if (s.includes('chrome')) return 'Chrome';
    if (s.includes('msedge') || s.includes('edge')) return 'Edge';
    if (s.includes('firefox')) return 'Firefox';
    if (s.includes('zunemusic') || s.includes('media')) return 'Reproductor';
    return s ? s.split(/[\\!_.]/).filter(Boolean).pop() : '';
  };

  // ---------- deslizador propio (sin saltos al tocar) ----------
  // Arrastrar mueve el valor desde donde estaba; un toque suelto sube o baja un 5 %.
  function slider(box, onChange, vertical) {
    box.classList.toggle('vertical', !!vertical);
    box.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal');
    box.innerHTML = '<div class="sl-track"><div class="sl-fill"></div><div class="sl-thumb"></div></div>';
    const track = box.querySelector('.sl-track'), fill = box.querySelector('.sl-fill'), thumb = box.querySelector('.sl-thumb');
    let value = 0, drag = null;
    const paint = v => {
      if (vertical) { fill.style.height = (v * 100) + '%'; thumb.style.bottom = (v * 100) + '%'; }
      else { fill.style.width = (v * 100) + '%'; thumb.style.left = (v * 100) + '%'; }
    };
    box.addEventListener('pointerdown', e => {
      if (editing()) return;
      e.preventDefault();
      box.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, v: value, size: (vertical ? track.clientHeight : track.clientWidth) || 1, moved: false, id: e.pointerId };
      box.classList.add('active');
    });
    box.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = vertical ? drag.y - e.clientY : e.clientX - drag.x;     // hacia arriba = más
      if (Math.abs(d) > 4) drag.moved = true;
      if (!drag.moved) return;
      value = Math.max(0, Math.min(1, drag.v + d / drag.size));
      paint(value); onChange(value, false);
    });
    const end = e => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved) {
        const r = track.getBoundingClientRect();
        const below = vertical ? e.clientY > r.bottom - value * r.height : e.clientX < r.left + value * r.width;
        value = Math.max(0, Math.min(1, value + (below ? -0.05 : 0.05)));
        paint(value);
      }
      drag = null; box.classList.remove('active');
      onChange(value, true);
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    return { set(v) { if (!drag) { value = v; paint(v); } }, get value() { return value; } };
  }
  // ¿Vertical? "v"/"h" forzado, o automático si el widget es más alto que ancho
  const isVertical = (el, mode) => mode === 'v' || (mode !== 'h' && el.closest('.widget').clientHeight > el.closest('.widget').clientWidth * 1.15);

  function volumeControl(box, ctx, vertical) {
    box.insertAdjacentHTML('afterbegin', `<button class="v-mute" aria-label="Silenciar">${ICON.vol}</button>`);
    const holder = document.createElement('div');
    holder.className = 'slider';
    holder.setAttribute('role', 'slider');
    holder.setAttribute('aria-label', 'Volumen');
    box.querySelector('.v-mute').after(holder);
    const mute = box.querySelector('.v-mute'), pctEl = box.querySelector('.v-pct');
    let lastTouch = 0, busy = false, next = null;
    const showPct = (v, muted) => { if (pctEl) pctEl.textContent = muted ? 'Mute' : Math.round(v * 100) + '%'; holder.setAttribute('aria-valuenow', Math.round(v * 100)); };
    // Una petición cada vez; si mientras tanto mueves más, se manda solo el último valor
    const push = async v => {
      next = v;
      if (busy) return;
      busy = true;
      while (next != null) {
        const val = next; next = null;
        try { await ctx.api('/api/volume', { method: 'POST', body: JSON.stringify({ level: val }) }); }
        catch (e) { ctx.toast(e.message); next = null; }
      }
      busy = false;
    };
    if (vertical) box.classList.add('vert');
    const sl = slider(holder, (v, final) => {
      lastTouch = Date.now();
      showPct(v, false); box.classList.remove('muted');
      push(Math.round(v * 100) / 100);
    }, vertical);
    const off = ctx.on('vol', v => {
      if (Date.now() - lastTouch < 1500) return;        // ignora ecos mientras lo estás moviendo
      sl.set(v.level);
      mute.innerHTML = v.muted ? ICON.mute : ICON.vol;
      box.classList.toggle('muted', v.muted);
      showPct(v.level, v.muted);
    });
    mute.addEventListener('click', () => { if (!editing()) ctx.api('/api/volume', { method: 'POST', body: JSON.stringify({ mute: true }) }).catch(e => ctx.toast(e.message)); });
    return off;
  }

  // ---------- temporizadores: sobreviven aunque el widget se redibuje ----------
  const timers = window.__offdeckTimers = window.__offdeckTimers || {};
  function beep() {
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.35, 0.7].forEach(t => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(ac.destination);
        g.gain.setValueAtTime(0.0001, ac.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.4, ac.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.28);
        o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.3);
      });
    } catch {}
  }

  window.WIDGETS = {

    // ======================= RELOJ =======================
    clock: {
      name: 'Reloj', desc: 'Hora y fecha', size: [4, 2], min: [2, 1],
      fields: [{ key: 'seconds', label: 'Mostrar segundos', type: 'checkbox' }],
      create(el, cfg) {
        el.innerHTML = '<div class="clock-time"></div><div class="clock-date"></div>';
        const t = el.querySelector('.clock-time'), d = el.querySelector('.clock-date');
        el.classList.add('clock'); t.classList.toggle('has-sec', !!cfg.seconds);
        const tick = () => {
          const now = new Date();
          t.innerHTML = now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) +
            (cfg.seconds ? `<small>${String(now.getSeconds()).padStart(2, '0')}</small>` : '');
          d.textContent = cap(now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
        };
        tick();
        const id = setInterval(tick, 1000);
        return { destroy: () => clearInterval(id) };
      },
    },

    // ======================= TIEMPO =======================
    weather: {
      name: 'Tiempo', desc: 'Ahora y próximos días', size: [4, 2], min: [2, 2],
      fields: [{ key: 'city', label: 'Ciudad', type: 'text', placeholder: 'Ej.: Sevilla' }],
      create(el, cfg, ctx) {
        el.classList.add('weather');
        const paint = w => {
          const [ico, txt] = wmo(w.now.code, w.now.day);
          const days = w.days.slice(1, 6).map(d => {
            const [di] = wmo(d.code);
            const name = cap(new Date(d.date + 'T12:00').toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', ''));
            return `<div class="wd"><span>${name}</span><b>${di}</b><span>${Math.round(d.max)}° <i>${Math.round(d.min)}°</i></span></div>`;
          }).join('');
          el.innerHTML = `
            <div class="w-now"><div class="w-ico">${ico}</div>
              <div><div class="w-temp">${Math.round(w.now.temp)}°</div><div class="w-desc">${esc(txt)}</div></div></div>
            <div class="w-meta">${esc(w.place)} · sensación ${Math.round(w.now.feels)}° · ${Math.round(w.now.wind)} km/h · ${w.now.humidity}%</div>
            <div class="w-days">${days}</div>`;
        };
        const load = async () => {
          if (!cfg.city) {
            el.innerHTML = '<div class="empty"><span class="w-ico">⛅</span><button class="pick primary">Elegir ciudad</button></div>';
            el.querySelector('button').onclick = () => ctx.openSettings();
            return;
          }
          try { paint(await ctx.api('/api/weather?city=' + encodeURIComponent(cfg.city))); }
          catch (e) {
            try { paint(await weatherDirect(cfg.city)); }
            catch (e2) { el.innerHTML = `<p class="hint">${esc(/No encuentro/.test(e.message) ? e.message : e2.message || e.message)}</p>`; }
          }
        };
        load();
        const id = setInterval(load, 15 * 60000);
        return { destroy: () => clearInterval(id) };
      },
    },

    // ======================= ESTADÍSTICAS =======================
    stats: {
      name: 'Estadísticas del PC', desc: 'CPU, RAM, disco, GPU y red (barras o anillos)', size: [4, 3], min: [2, 2],
      fields: [{ key: 'view', label: 'Vista', type: 'select', options: [['', 'Barras y gráfica'], ['rings', 'Anillos (circular)']] }],
      create(el, cfg, ctx) {
        if (cfg.view === 'rings') {
          el.classList.add('stats-rings');
          el.innerHTML = '<div class="rings"></div><div class="st-net"><span>↓ <b class="rx">–</b></span><span>↑ <b class="tx">–</b></span></div>';
          const box = el.querySelector('.rings');
          // Coloca los anillos en una fila o en 2×2 según la forma del widget
          const layoutRings = () => {
            const n = box.children.length || 4, W = box.clientWidth, H = box.clientHeight;
            const cols = W / Math.max(H, 1) > 1.7 ? n : Math.min(2, n), rows = Math.ceil(n / cols);
            box.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
            box.style.setProperty('--rs', Math.max(50, Math.min(W / cols, H / rows) - 22) + 'px');
          };
          const ro = new ResizeObserver(layoutRings); ro.observe(box);
          let count = 0;
          const off = ctx.on('stats', s => {
            box.innerHTML = ring(s.cpu, 'CPU') + ring(pct(s.ram.used, s.ram.total), 'RAM', fmtBytes(s.ram.used)) +
              (s.gpu != null ? ring(s.gpu, 'GPU') : '') +
              (s.disk ? ring(pct(s.disk.used, s.disk.total), 'Disco', fmtBytes(s.disk.total - s.disk.used) + ' libres') : '');
            el.querySelector('.rx').textContent = fmtRate(s.net && s.net.rx);
            el.querySelector('.tx').textContent = fmtRate(s.net && s.net.tx);
            if (box.children.length !== count) { count = box.children.length; layoutRings(); }
          });
          return { destroy: () => { off(); ro.disconnect(); } };
        }
        el.classList.add('stats');
        const row = (key, label) => `<div class="st" data-k="${key}"><div class="st-top"><span>${label}</span><b>–</b></div><div class="bar"><i></i></div><small></small></div>`;
        el.innerHTML = `<div class="st-cpu"><div class="st-big"><b>–</b><span>CPU</span></div><div class="st-spark"></div></div>
          ${row('ram', 'RAM')}${row('disk', 'Disco')}${row('gpu', 'GPU')}
          <div class="st-net"><span>↓ <b class="rx">–</b></span><span>↑ <b class="tx">–</b></span></div>`;
        const set = (k, value, percent, sub) => {
          const r = el.querySelector(`[data-k="${k}"]`);
          r.hidden = value == null;
          if (value == null) return;
          r.querySelector('b').textContent = value;
          r.querySelector('.bar i').style.width = (percent || 0) + '%';
          r.querySelector('.bar i').classList.toggle('hot', percent > 85);
          r.querySelector('small').textContent = sub || '';
        };
        const off = ctx.on('stats', s => {
          el.querySelector('.st-big b').textContent = s.cpu + '%';
          el.querySelector('.st-spark').innerHTML = sparkline(s.cpuHistory, 100);
          set('ram', pct(s.ram.used, s.ram.total) + '%', pct(s.ram.used, s.ram.total), `${fmtBytes(s.ram.used)} de ${fmtBytes(s.ram.total)}`);
          if (s.disk) set('disk', pct(s.disk.used, s.disk.total) + '%', pct(s.disk.used, s.disk.total), `${s.disk.label} · ${fmtBytes(s.disk.total - s.disk.used)} libres`);
          else set('disk', null);
          set('gpu', s.gpu == null ? null : s.gpu + '%', s.gpu, '');
          el.querySelector('.rx').textContent = fmtRate(s.net && s.net.rx);
          el.querySelector('.tx').textContent = fmtRate(s.net && s.net.tx);
        });
        return { destroy: off };
      },
    },

    // ======================= MÚSICA =======================
    music: {
      name: 'Música', desc: 'Se adapta a Spotify o YouTube y puede cambiarte de página', size: [4, 3], min: [3, 2],
      settings(body, cfg, ctx, close) {
        body.classList.add('form');
        const opts = sel => '<option value="">No cambiar de página</option>' + ctx.pages().map(p => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>Ir a «${esc(p.name)}»</option>`).join('');
        body.innerHTML = `<form class="btn-form">
          <label class="check"><input type="checkbox" name="hideVolume" ${cfg.hideVolume ? 'checked' : ''}>Ocultar el volumen</label>
          <label class="check"><input type="checkbox" name="plain" ${cfg.plain ? 'checked' : ''}>Diseño neutro (sin colores de Spotify/YouTube)</label>
          <label class="check"><input type="checkbox" name="hideCover" ${cfg.hideCover ? 'checked' : ''}>Ocultar siempre la carátula</label>
          <p class="muted">Cuando empiece a sonar…</p>
          <label>Spotify<select name="pageSpotify">${opts(cfg.pageSpotify)}</select></label>
          <label>YouTube (navegador)<select name="pageYoutube">${opts(cfg.pageYoutube)}</select></label>
          <button class="pick primary">Guardar</button></form>`;
        const f = body.querySelector('form');
        f.onsubmit = async e => { e.preventDefault(); cfg.hideVolume = f.hideVolume.checked; cfg.plain = f.plain.checked; cfg.hideCover = f.hideCover.checked; cfg.pageSpotify = f.pageSpotify.value; cfg.pageYoutube = f.pageYoutube.value; await ctx.save(); close(); };
      },
      create(el, cfg, ctx) {
        el.classList.add('music'); el.classList.toggle('no-cover', !!cfg.hideCover);
        el.innerHTML = `
          <div class="m-bg"></div>
          <div class="m-cover empty"></div>
          <div class="m-info"><div class="m-app"><i class="m-logo"></i><span></span></div><div class="m-title">No suena nada</div><div class="m-artist"></div></div>
          <div class="m-ctrl">
            <button data-op="prev" aria-label="Anterior">${ICON.prev}</button>
            <button data-op="toggle" class="m-play" aria-label="Reproducir o pausar">${ICON.play}</button>
            <button data-op="next" aria-label="Siguiente">${ICON.next}</button>
          </div>
          ${cfg.hideVolume ? '' : '<div class="m-vol"></div>'}`;
        const cover = el.querySelector('.m-cover'), play = el.querySelector('.m-play'), bg = el.querySelector('.m-bg');
        let playing = false, lastSrc = '', wasPlaying = false;
        const sourceOf = app => { const a = String(app || '').toLowerCase(); if (a.includes('spotify')) return 'spotify'; if (/chrome|msedge|edge|firefox|opera|brave|vivaldi|youtube/.test(a)) return 'youtube'; return a ? 'other' : ''; };
        const offM = ctx.on('media', m => {
          const src = m.active ? sourceOf(m.app) : '';
          el.classList.toggle('idle', !m.active);
          ['spotify', 'youtube', 'other'].forEach(k => el.classList.toggle('src-' + k, !cfg.plain && src === k));
          el.querySelector('.m-title').textContent = m.unavailable ? 'Controles de música no disponibles' : m.active ? (m.title || 'Sin título') : 'No suena nada';
          el.querySelector('.m-artist').textContent = m.active ? (m.artist || '') : '';
          el.querySelector('.m-app span').textContent = !m.active ? '' : src === 'youtube' ? 'YouTube · ' + appName(m.app) : appName(m.app);
          const img = m.active && m.cover ? `url("${m.cover}")` : '';
          cover.style.backgroundImage = img; bg.style.backgroundImage = cfg.plain || cfg.hideCover || src === 'youtube' ? '' : img;
          cover.classList.toggle('empty', !img);
          playing = m.active && m.status === 'Playing';
          play.innerHTML = playing ? ICON.pause : ICON.play;
          // Cambio de página automático al empezar a sonar Spotify o YouTube
          if (playing && (!wasPlaying || src !== lastSrc)) {
            const target = src === 'spotify' ? cfg.pageSpotify : src === 'youtube' ? cfg.pageYoutube : '';
            if (target && ctx.goPageId) ctx.goPageId(target);
          }
          wasPlaying = playing; if (src) lastSrc = src;
        });
        el.querySelector('.m-ctrl').addEventListener('click', async e => {
          const b = e.target.closest('button'); if (!b || editing()) return;
          if (b.dataset.op === 'toggle') { playing = !playing; play.innerHTML = playing ? ICON.pause : ICON.play; }
          try { await ctx.api('/api/media', { method: 'POST', body: JSON.stringify({ op: b.dataset.op }) }); }
          catch (err) { ctx.toast(err.message); }
        });
        const offV = cfg.hideVolume ? () => {} : volumeControl(el.querySelector('.m-vol'), ctx);
        return { destroy: () => { offM(); offV(); } };
      },
    },

    // ======================= VOLUMEN =======================
    volume: {
      name: 'Volumen', desc: 'Volumen general del PC (horizontal o vertical)', size: [4, 1], min: [1, 1],
      fields: [{ key: 'orient', label: 'Orientación', type: 'select', options: [['', 'Automática (según la forma)'], ['h', 'Horizontal'], ['v', 'Vertical']] }],
      create(el, cfg, ctx) {
        el.classList.add('volume');
        el.innerHTML = '<div class="m-vol big"><b class="v-pct">–</b></div>';
        return { destroy: volumeControl(el.querySelector('.m-vol'), ctx, isVertical(el, cfg.orient)) };
      },
    },

    // ======================= MICRÓFONO =======================
    mic: {
      name: 'Micrófono', desc: 'Silenciar o activar el micro del PC', size: [2, 2], min: [1, 1],
      create(el, cfg, ctx) {
        el.classList.add('micw');
        el.innerHTML = `<button class="mic-btn" aria-label="Silenciar micrófono">${ICON.mic}</button><span class="mic-lbl">–</span>`;
        const btn = el.querySelector('.mic-btn'), lbl = el.querySelector('.mic-lbl');
        const off = ctx.on('mic', m => {
          el.classList.toggle('muted', !!m.muted);
          el.classList.toggle('na', !m.available);
          btn.innerHTML = m.muted ? ICON.micOff : ICON.mic;
          lbl.textContent = !m.available ? 'Sin micrófono' : m.muted ? 'Micro silenciado' : 'Micro activo';
        });
        btn.onclick = () => { if (!editing()) ctx.api('/api/mic', { method: 'POST' }).catch(e => ctx.toast(e.message)); };
        return { destroy: off };
      },
    },

    // ======================= BOTONES =======================
    buttons: {
      name: 'Botones', desc: 'Apps, webs, carpetas, atajos y acciones del PC', size: [4, 3], min: [1, 1],
      create(el, cfg, ctx) {
        const list = cfg.buttons || [];
        if (!list.length) {
          el.innerHTML = '<div class="empty"><span class="w-ico">🎛️</span><button class="pick primary">Añadir botones</button></div>';
          el.querySelector('button').onclick = () => ctx.openSettings();
          return;
        }
        el.classList.add('buttons', 'ico-' + (cfg.iconSize || 'm'));
        if (cfg.hideLabels) el.classList.add('no-labels');
        el.innerHTML = list.map((b, i) => {
          const [w, h] = (b.size || '1x1').split('x').map(Number);
          return `<button class="btn${b.visual === 'photo' && b.image ? ' photo' : ''}" data-i="${i}" style="grid-column:span ${w};grid-row:span ${h};${b.color ? `--btn:${esc(b.color)}` : ''}">
            ${btnVisual(b, ctx)}<span class="btn-lbl">${esc(b.label || '')}</span></button>`;
        }).join('');
        const fit = () => {
          const W = el.clientWidth, H = el.clientHeight;
          const cells = list.reduce((n, b) => { const [w, h] = (b.size || '1x1').split('x').map(Number); return n + w * h; }, 0);
          const widest = Math.max(...list.map(b => +(b.size || '1x1')[0]));
          let cols = +cfg.cols || Math.round(Math.sqrt((cells * W) / Math.max(H, 1)));
          cols = Math.max(widest, Math.min(cols, cells));
          el.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
          el.style.gridTemplateRows = `repeat(${Math.max(1, Math.ceil(cells / cols))}, 1fr)`;
        };
        const ro = new ResizeObserver(fit); ro.observe(el); fit();
        const armed = new Map();
        el.addEventListener('click', async e => {
          const b = e.target.closest('.btn'); if (!b || editing()) return;
          const item = list[+b.dataset.i];
          // Apagar y reiniciar piden un segundo toque
          if (item.action && item.action.type === 'system' && ['shutdown', 'restart'].includes(item.action.op) && !armed.get(b)) {
            armed.set(b, true); b.classList.add('armed');
            const lbl = b.querySelector('.btn-lbl'), old = lbl.textContent;
            lbl.textContent = 'Toca otra vez';
            setTimeout(() => { armed.delete(b); b.classList.remove('armed'); lbl.textContent = old; }, 3000);
            return;
          }
          b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 250);
          try {
            const r = await ctx.api('/api/action', { method: 'POST', body: JSON.stringify({ widget: ctx.widgetId, index: +b.dataset.i, display: ctx.displayId || '' }) });
            if (r && r.page && ctx.goPageId) ctx.goPageId(r.page);      // "Ir a página" lo hace el panel
          } catch (err) { ctx.toast(err.message); }
        });
        return { destroy: () => ro.disconnect() };
      },
      settings: buttonsEditor,
    },

    // ======================= CALENDARIO =======================
    calendar: {
      name: 'Calendario', desc: 'Mes y próximos eventos', size: [4, 4], min: [3, 3],
      create(el, cfg, ctx) {
        el.classList.add('cal');
        let events = [];
        const month = new Date(); month.setDate(1);
        const load = async () => { try { events = await ctx.api('/api/calendar'); } catch { events = []; } render(); };
        const render = () => {
          const today = ymd(new Date());
          const y = month.getFullYear(), m = month.getMonth();
          const startDow = (month.getDay() + 6) % 7;
          const daysIn = new Date(y, m + 1, 0).getDate();
          const byDay = {};
          for (const e of events) (byDay[e.date] = byDay[e.date] || []).push(e);
          let cells = '';
          for (let i = 0; i < startDow; i++) cells += '<span></span>';
          for (let d = 1; d <= daysIn; d++) {
            const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            cells += `<button class="day${key === today ? ' today' : ''}${byDay[key] ? ' has' : ''}" data-d="${key}">${d}</button>`;
          }
          const upcoming = events.filter(e => e.date >= today)
            .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 6)
            .map(e => `<li><b>${esc(cap(new Date(e.date + 'T12:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })))}${e.time ? ' · ' + e.time : ''}</b>${esc(e.title)}</li>`).join('');
          el.innerHTML = `
            <div class="cal-month">
              <div class="cal-head"><button data-nav="-1" aria-label="Mes anterior">‹</button>
                <span>${cap(month.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }))}</span>
                <button data-nav="1" aria-label="Mes siguiente">›</button></div>
              <div class="cal-grid">${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(d => `<i>${d}</i>`).join('')}${cells}</div>
            </div>
            <ul class="cal-up">${upcoming || '<li class="hint">Sin eventos próximos. Toca un día para añadir uno.</li>'}</ul>`;
        };
        el.addEventListener('click', e => {
          if (editing()) return;
          const nav = e.target.closest('[data-nav]');
          if (nav) { month.setMonth(month.getMonth() + +nav.dataset.nav); render(); return; }
          const day = e.target.closest('.day');
          if (day) openDay(day.dataset.d);
        });
        const openDay = date => ctx.sheet(cap(new Date(date + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })), body => {
          body.classList.add('form');
          const list = events.filter(e => e.date === date).sort((a, b) => a.time.localeCompare(b.time));
          body.innerHTML = `<ul class="ev-list">${list.map(e => `<li><span><b>${e.time || 'Todo el día'}</b> ${esc(e.title)}</span><button data-del="${e.id}" aria-label="Borrar">✕</button></li>`).join('') || '<li class="hint">Nada este día.</li>'}</ul>
            <form class="ev-add"><input name="title" placeholder="Nuevo evento" required maxlength="120" aria-label="Título"><input name="time" type="time" aria-label="Hora (opcional)"><button class="pick primary">Añadir</button></form>`;
          body.querySelector('.ev-add').onsubmit = async ev => {
            ev.preventDefault();
            const f = ev.target;
            try { await ctx.api('/api/calendar', { method: 'POST', body: JSON.stringify({ date, title: f.title.value, time: f.time.value }) }); ctx.closeSheet(); load(); }
            catch (err) { ctx.toast(err.message); }
          };
          body.querySelector('.ev-list').onclick = async ev => {
            const id = ev.target.closest('[data-del]')?.dataset.del; if (!id) return;
            await ctx.api('/api/calendar/' + id, { method: 'DELETE' }); ctx.closeSheet(); load();
          };
        });
        const off = ctx.on('calendar', load);
        load();
        const hourly = setInterval(render, 60 * 60000);
        return { destroy: () => { off(); clearInterval(hourly); } };
      },
    },

    // ======================= CUENTA ATRÁS =======================
    countdown: {
      name: 'Cuenta atrás', desc: 'Días que faltan para algo', size: [3, 2], min: [2, 1],
      fields: [
        { key: 'title', label: '¿Para qué?', type: 'text', placeholder: 'Ej.: Concurso de prototipos' },
        { key: 'date', label: 'Fecha', type: 'date' },
      ],
      create(el, cfg, ctx) {
        el.classList.add('cd');
        const paint = () => {
          if (!cfg.date) {
            el.innerHTML = '<div class="empty"><span class="w-ico">⏳</span><button class="pick primary">Elegir fecha</button></div>';
            el.querySelector('button').onclick = () => ctx.openSettings();
            return;
          }
          const target = new Date(cfg.date + 'T00:00'), today = new Date(); today.setHours(0, 0, 0, 0);
          const days = Math.round((target - today) / 86400000);
          const big = days === 0 ? '¡Hoy!' : Math.abs(days);
          const sub = days === 0 ? '' : days > 0 ? (days === 1 ? 'día' : 'días') : (days === -1 ? 'día desde' : 'días desde');
          el.innerHTML = `<div class="cd-num">${big}<small>${sub}</small></div><div class="cd-title">${esc(cfg.title || '')}</div>
            <div class="cd-date">${cap(target.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</div>`;
        };
        paint();
        const id = setInterval(paint, 30 * 60000);
        return { destroy: () => clearInterval(id) };
      },
    },

    // ======================= TEMPORIZADOR =======================
    timer: {
      name: 'Temporizador', desc: 'Cuenta atrás con aviso (vale para pomodoro)', size: [3, 2], min: [2, 2],
      fields: [{ key: 'presets', label: 'Minutos de los botones rápidos', type: 'text', placeholder: '5, 10, 25' }],
      create(el, cfg, ctx) {
        el.classList.add('tm');
        const st = timers[ctx.widgetId] = timers[ctx.widgetId] || { total: 25 * 60, left: 25 * 60, end: 0, running: false };
        const presets = String(cfg.presets || '5, 10, 25').split(/[,; ]+/).map(Number).filter(n => n > 0 && n < 1000).slice(0, 4);
        el.innerHTML = `<div class="tm-time"></div><div class="tm-bar"><i></i></div>
          <div class="tm-ctrl"><button class="tm-go pick primary"></button><button class="tm-reset pick" aria-label="Reiniciar">↺</button></div>
          <div class="tm-presets">${presets.map(m => `<button data-m="${m}">${m}′</button>`).join('')}</div>`;
        const tEl = el.querySelector('.tm-time'), bar = el.querySelector('.tm-bar i'), go = el.querySelector('.tm-go');
        const fmt = s => { s = Math.max(0, Math.ceil(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
        const paint = () => {
          if (st.running) st.left = (st.end - Date.now()) / 1000;
          if (st.running && st.left <= 0) {
            st.running = false; st.left = 0;
            beep(); el.closest('.widget').classList.add('ring-alert');
            setTimeout(() => el.closest('.widget')?.classList.remove('ring-alert'), 8000);
            ctx.toast('⏰ ¡Tiempo!');
          }
          tEl.textContent = fmt(st.left);
          bar.style.width = (st.total ? 100 * (1 - st.left / st.total) : 0) + '%';
          go.textContent = st.running ? 'Pausa' : st.left < st.total && st.left > 0 ? 'Seguir' : 'Empezar';
        };
        go.onclick = () => {
          if (editing()) return;
          if (st.running) { st.left = (st.end - Date.now()) / 1000; st.running = false; }
          else { if (st.left <= 0) st.left = st.total; st.end = Date.now() + st.left * 1000; st.running = true; }
          paint();
        };
        el.querySelector('.tm-reset').onclick = () => { if (editing()) return; st.running = false; st.left = st.total; paint(); };
        el.querySelector('.tm-presets').onclick = e => {
          const b = e.target.closest('[data-m]'); if (!b || editing()) return;
          st.total = st.left = +b.dataset.m * 60; st.end = Date.now() + st.left * 1000; st.running = true; paint();
        };
        paint();
        const id = setInterval(paint, 250);
        return { destroy: () => clearInterval(id) };
      },
    },

    // ======================= HOY =======================
    today: {
      name: 'Hoy', desc: 'Tu día de un vistazo: tiempo, citas, prioridades y concentración', size: [4, 4], min: [3, 2],
      fields: [{ key: 'city', label: 'Ciudad para el tiempo (opcional)', type: 'text', placeholder: 'Ej.: Ceuta' }],
      create(el, cfg, ctx) {
        el.classList.add('hoy');
        const st = { weather: null, events: [], prios: [], focus: null, tft: null };
        const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
        const paint = () => {
          const now = new Date(), h = now.getHours();
          const hi = h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches';
          const w = st.weather, [wi, wt] = w ? wmo(w.now.code, w.now.day) : ['', ''];
          const ev = st.events.filter(e => e.date === todayKey()).sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
          const pr = st.prios.filter(t => !t.done).sort((a, b) => a.prio - b.prio).slice(0, 3);
          const f = st.focus && st.focus.stats ? st.focus.stats.today : null;
          const games = st.tft ? (st.tft.history || []).filter(g => g.at && new Date(g.at).toDateString() === now.toDateString()) : [];
          el.innerHTML = `<div class="hoy-head"><div><b>${hi}</b><span>${esc(cap(now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })))}</span></div>
              ${w ? `<div class="hoy-w"><span>${wi}</span><b>${Math.round(w.now.temp)}°</b><small>${esc(wt)}<br>${Math.round(w.days[0].max)}° / ${Math.round(w.days[0].min)}°</small></div>` : ''}</div>
            <div class="hoy-sec"><h4>📅 Hoy</h4>${ev.length ? ev.slice(0, 3).map(e => `<p>${e.time ? `<em>${esc(e.time)}</em> ` : ''}${esc(e.title)}</p>`).join('') : '<p class="muted">Sin citas</p>'}</div>
            <div class="hoy-sec"><h4>🎯 Prioridades</h4>${pr.length ? pr.map(t => `<p class="p${t.prio}">${esc(t.text)}${t.project ? ` <em>#${esc(t.project)}</em>` : ''}</p>`).join('') : '<p class="muted">Nada pendiente</p>'}</div>
            <div class="hoy-foot">${f ? `<span>🍅 ${f.min} min de concentración</span>` : ''}${games.length ? `<span>♟️ ${games.length} partida${games.length > 1 ? 's' : ''} de TFT${games.some(g => g.placement) ? ' · media ' + (games.filter(g => g.placement).reduce((a, g, _, x) => a + g.placement / x.length, 0)).toFixed(1) : ''}</span>` : ''}</div>`;
        };
        const offs = [ctx.on('prios', l => { st.prios = l || []; paint(); }), ctx.on('focus', d => { st.focus = d; paint(); }), ctx.on('tftrank', d => { st.tft = d; paint(); }), ctx.on('calendar', () => loadCal())];
        const loadCal = () => ctx.api('/api/calendar').then(l => { st.events = Array.isArray(l) ? l : []; paint(); }).catch(() => {});
        const loadW = () => cfg.city ? ctx.api('/api/weather?city=' + encodeURIComponent(cfg.city)).then(w => { st.weather = w; paint(); }).catch(() => {}) : null;
        loadCal(); loadW(); paint();
        const id = setInterval(() => { loadW(); paint(); }, 15 * 60000);
        return { destroy: () => { clearInterval(id); offs.forEach(f => f()); } };
      },
    },

    // ======================= POMODORO (concentración) =======================
    focus: {
      name: 'Pomodoro', desc: 'Bloques de concentración con estadísticas de la semana', size: [4, 3], min: [2, 2],
      settings(body, cfg, ctx, close) {
        body.classList.add('form');
        ctx.api('/api/focus').then(st => {
          const c = st.cfg;
          body.innerHTML = `<form class="btn-form">
            <div class="two"><label>Concentración (min)<input name="work" type="number" min="1" max="180" value="${c.work}"></label><label>Descanso (min)<input name="brk" type="number" min="1" max="60" value="${c.brk}"></label></div>
            <div class="two"><label>Descanso largo (min)<input name="long" type="number" min="1" max="90" value="${c.long}"></label><label>Descanso largo cada<input name="every" type="number" min="2" max="10" value="${c.every}"></label></div>
            <label class="check"><input type="checkbox" name="autoBreak" ${c.autoBreak ? 'checked' : ''}>Empezar el descanso automáticamente</label>
            <p class="muted">El Pomodoro es el mismo en la tablet y en las pantallas, y las estadísticas se guardan en el PC.</p>
            <button class="pick primary">Guardar</button></form>`;
          const f = body.querySelector('form');
          f.onsubmit = async e => { e.preventDefault(); try { await ctx.api('/api/focus', { method: 'POST', body: JSON.stringify({ op: 'config', work: f.work.value, brk: f.brk.value, long: f.long.value, every: f.every.value, autoBreak: f.autoBreak.checked }) }); close(); } catch (err) { ctx.toast(err.message); } };
        }).catch(err => { body.textContent = err.message; });
      },
      create(el, cfg, ctx) {
        el.classList.add('fc');
        el.innerHTML = `<div class="fc-main"><div class="fc-ring"><svg viewBox="0 0 100 100"><circle class="fc-bg" cx="50" cy="50" r="44"/><circle class="fc-fg" cx="50" cy="50" r="44"/></svg>
            <div class="fc-txt"><b class="fc-time">25:00</b><span class="fc-phase">Listo</span></div></div>
          <div class="fc-side"><div class="fc-ctrl"><button class="pick primary fc-go">Empezar</button><button class="pick fc-reset" aria-label="Reiniciar">↺</button></div>
            <div class="fc-today"><b>0</b> min hoy · <span class="fc-streak"></span></div>
            <div class="fc-week"></div></div></div>`;
        const ring = el.querySelector('.fc-fg'), L = 2 * Math.PI * 44; ring.style.strokeDasharray = L.toFixed(1);
        let st = null, skew = 0;
        const fmt = x => { x = Math.max(0, Math.ceil(x)); return Math.floor(x / 60) + ':' + String(x % 60).padStart(2, '0'); };
        const PH = { idle: 'Listo', focus: 'Concentración', break: 'Descanso', long: 'Descanso largo' };
        const paint = () => {
          if (!st) return;
          const left = st.running ? (st.end - (Date.now() + skew)) / 1000 : st.left;
          el.querySelector('.fc-time').textContent = fmt(left);
          ring.style.strokeDashoffset = (L * (1 - (st.total ? Math.max(0, left) / st.total : 1))).toFixed(1);
        };
        const off = ctx.on('focus', d => {
          if (!d) return;
          if (d.ended && st) { beep(); el.closest('.widget')?.classList.add('ring-alert'); setTimeout(() => el.closest('.widget')?.classList.remove('ring-alert'), 6000); }
          st = d; skew = d.now ? d.now - Date.now() : 0;
          el.dataset.phase = d.phase; el.classList.toggle('running', d.running);
          el.querySelector('.fc-phase').textContent = PH[d.phase] + (d.phase !== 'idle' && !d.running ? ' · pausa' : '');
          el.querySelector('.fc-go').textContent = d.running ? 'Pausa' : d.phase === 'idle' ? 'Empezar' : 'Seguir';
          const s = d.stats, max = Math.max(60, ...s.days.map(x => x.min));
          el.querySelector('.fc-today b').textContent = s.today.min;
          el.querySelector('.fc-streak').textContent = s.streak ? `🔥 ${s.streak} día${s.streak > 1 ? 's' : ''}` : `${Math.round(s.week / 6) / 10} h esta semana`;
          el.querySelector('.fc-week').innerHTML = s.days.map((x, i) => `<div class="fc-bar${i === 6 ? ' today' : ''}" title="${x.min} min"><i style="height:${Math.round(100 * x.min / max)}%"></i><span>${x.label}</span></div>`).join('');
          paint();
        });
        const post = op => ctx.api('/api/focus', { method: 'POST', body: JSON.stringify({ op }) }).catch(err => ctx.toast(err.message));
        el.querySelector('.fc-go').onclick = () => { if (!editing() && st) post(st.running ? 'pause' : 'start'); };
        el.querySelector('.fc-reset').onclick = () => { if (!editing()) post('reset'); };
        el.querySelector('.fc-ring').onclick = () => { if (!editing() && st) post(st.running ? 'pause' : 'start'); };   // en tamaño pequeño, tocar el círculo
        const id = setInterval(paint, 500);
        return { destroy: () => { clearInterval(id); off(); } };
      },
    },

    // ======================= FOTOS =======================
    photos: {
      name: 'Fotos', desc: 'Marco con fotos de una carpeta del PC', size: [4, 3], min: [2, 2],
      fields: [
        { key: 'folder', label: 'Carpeta del PC (vacío = Imágenes)', type: 'text', placeholder: 'C:\\Users\\…\\Pictures\\Viajes' },
        { key: 'interval', label: 'Segundos entre fotos', type: 'number', placeholder: '20' },
        { key: 'fit', label: 'Encajar la foto entera (sin recortar)', type: 'checkbox' },
      ],
      create(el, cfg, ctx) {
        el.classList.add('photos');
        el.closest('.widget').classList.add('bleed');
        el.innerHTML = '<img alt=""><img alt=""><p class="hint"></p>';
        const [a, b] = el.querySelectorAll('img'), hint = el.querySelector('.hint');
        a.style.objectFit = b.style.objectFit = cfg.fit ? 'contain' : 'cover';
        let count = 0, order = [], pos = 0, front = a, timer = 0, alive = true, fails = 0;
        const shuffle = n => { const o = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };
        const show = () => {
          if (!alive || !count) return;
          if (pos >= order.length) { order = shuffle(count); pos = 0; }
          const back = front === a ? b : a;
          back.onload = () => { fails = 0; back.classList.add('on'); front.classList.remove('on'); front = back; };
          back.onerror = () => { if (++fails < 5) setTimeout(show, 500); };
          back.src = withKey(`/api/photo?w=${ctx.widgetId}&i=${order[pos++]}${ctx.displayId ? '&display=' + encodeURIComponent(ctx.displayId) : ''}`, ctx);
        };
        (async () => {
          try {
            const r = await ctx.api('/api/photos?w=' + ctx.widgetId + (ctx.displayId ? '&display=' + encodeURIComponent(ctx.displayId) : ''));
            count = r.count;
            if (!count) { hint.textContent = `No hay fotos en ${r.folder}`; return; }
            show();
            timer = setInterval(show, Math.max(5, +cfg.interval || 20) * 1000);
          } catch (e) { hint.textContent = e.message; }
        })();
        return { destroy: () => { alive = false; clearInterval(timer); } };
      },
    },

    // ======================= INTERNET =======================
    internet: {
      name: 'Internet', desc: 'Conexión, ping y velocidad', size: [4, 2], min: [2, 2],
      create(el, cfg, ctx) {
        el.classList.add('inet');
        el.innerHTML = `<div class="conn"><span class="dot"></span><span class="i-state">Comprobando…</span><b class="i-ms"></b></div>
          <div class="i-spark"></div>
          <div class="i-speed"><span class="i-res">Sin test de velocidad</span><button class="i-test">Medir</button></div>`;
        const off = ctx.on('net', n => {
          el.querySelector('.dot').className = 'dot ' + (n.online ? 'ok' : n.online === false ? 'bad' : '');
          el.querySelector('.i-state').textContent = n.online ? 'Internet OK' : n.online === false ? 'Sin internet' : 'Comprobando…';
          el.querySelector('.i-ms').textContent = n.latency != null ? n.latency + ' ms' : '';
          el.querySelector('.i-spark').innerHTML = sparkline(n.history);
          const btn = el.querySelector('.i-test');
          btn.disabled = n.testing; btn.textContent = n.testing ? 'Midiendo…' : 'Medir';
          if (n.speed) el.querySelector('.i-res').innerHTML = `↓ <b>${n.speed.down}</b> · ↑ <b>${n.speed.up}</b> Mbps <small>${new Date(n.speed.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</small>`;
        });
        el.querySelector('.i-test').onclick = async () => {
          if (editing()) return;
          try { await ctx.api('/api/speedtest', { method: 'POST' }); } catch (e) { ctx.toast(e.message); }
        };
        return { destroy: off };
      },
    },

    // ======================= CLAUDE =======================
    claude: {
      name: 'Claude', desc: 'Estado del servicio y uso de Claude Code en este PC', size: [4, 2], min: [2, 2],
      create(el, cfg, ctx) {
        el.classList.add('cl');
        const DOT = { operational: 'ok', degraded_performance: 'warn', partial_outage: 'warn', major_outage: 'bad', under_maintenance: 'warn' };
        const TXT = { operational: 'OK', degraded_performance: 'Lento', partial_outage: 'Fallos', major_outage: 'Caído', under_maintenance: 'Mantenimiento' };
        const load = async () => {
          let d; try { d = await ctx.api('/api/claude'); } catch (e) { el.innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
          const s = d.status;
          const main = s ? { none: ['ok', 'Todo funciona'], minor: ['warn', 'Algún problema'], major: ['bad', 'Problemas importantes'], critical: ['bad', 'Caída general'] }[s.indicator] || ['', s.description] : ['', d.statusError || '–'];
          const comps = s ? s.components.filter(c => /claude\.ai|Claude Code|API|Cowork/i.test(c.name)).slice(0, 4)
            .map(c => `<li><span class="dot ${DOT[c.status] || ''}"></span>${esc(c.name.replace(/\s*\(.*\)/, ''))}<i>${TXT[c.status] || ''}</i></li>`).join('') : '';
          const cc = d.code;
          const usage = cc && cc.found
            ? `<div class="cl-use"><div><b>${fmtNum(cc.today.input + cc.today.output)}</b><span>tokens hoy</span></div>
                 <div><b>${fmtNum(cc.window5h.tokens)}</b><span>últimas 5 h</span></div>
                 <div><b>${cc.today.messages}</b><span>respuestas hoy</span></div></div>
               <small class="muted">Claude Code en este PC${cc.last ? ' · último uso ' + new Date(cc.last).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : ''}</small>`
            : '<small class="muted cl-none">Uso: aparece aquí si usas Claude Code en este PC. El límite del plan de claude.ai no se puede leer desde fuera.</small>';
          el.innerHTML = `<div class="cl-head"><span class="cl-logo">✳</span><b>Claude</b><span class="dot ${main[0]}"></span><span class="muted">${esc(main[1])}</span></div>
            <ul class="cl-comps">${comps}</ul>${usage}`;
        };
        load();
        const id = setInterval(load, 60000);
        return { destroy: () => clearInterval(id) };
      },
    },

    // ======================= PORTAPAPELES =======================
    clipboard: {
      name: 'Portapapeles', desc: 'Pasa texto entre la tablet y el PC', size: [3, 2], min: [2, 1],
      create(el, cfg, ctx) {
        el.classList.add('clip');
        el.innerHTML = '<button class="pick" data-a="send">📤 Enviar al PC</button><button class="pick" data-a="get">📥 Ver el del PC</button>';
        el.onclick = async e => {
          const a = e.target.closest('[data-a]')?.dataset.a; if (!a || editing()) return;
          if (a === 'send') {
            ctx.sheet('Enviar al portapapeles del PC', body => {
              body.classList.add('form');
              body.innerHTML = '<form><textarea name="t" rows="5" placeholder="Escribe o pega aquí… luego en el PC haz Ctrl+V" required aria-label="Texto"></textarea><button class="pick primary">Enviar</button></form>';
              const f = body.querySelector('form'); f.t.focus();
              f.onsubmit = async ev => {
                ev.preventDefault();
                try { await ctx.api('/api/clipboard', { method: 'POST', body: JSON.stringify({ text: f.t.value }) }); ctx.closeSheet(); ctx.toast('Copiado en el PC ✓'); }
                catch (err) { ctx.toast(err.message); }
              };
            });
          } else {
            let text = '';
            try { text = (await ctx.api('/api/clipboard')).text; } catch (err) { ctx.toast(err.message); return; }
            ctx.sheet('Portapapeles del PC', body => {
              body.classList.add('form');
              body.innerHTML = `<textarea readonly rows="8" aria-label="Texto del PC">${esc(text || '(vacío o no es texto)')}</textarea><button class="pick primary">Copiar en la tablet</button>`;
              body.querySelector('button').onclick = async () => {
                const ta = body.querySelector('textarea');
                try { await navigator.clipboard.writeText(text); ctx.toast('Copiado ✓'); }
                catch { ta.select(); try { document.execCommand('copy'); ctx.toast('Copiado ✓'); } catch { ctx.toast('Mantén pulsado el texto para copiarlo'); } }
              };
            });
          }
        };
      },
    },

    // ======================= POSDATA =======================
    posdata: {
      name: 'Posdata', desc: 'Notas que te mandas desde el móvil o el PC', size: [4, 3], min: [2, 2],
      create(el, cfg, ctx) {
        el.classList.add('pd');
        const load = async () => {
          let notes = [];
          try { notes = await ctx.api('/api/notes'); } catch {}
          el.innerHTML = `<div class="pd-head"><span>Posdata</span><button class="pd-add" aria-label="Nueva nota">＋</button></div>
            <ul class="pd-list">${notes.slice(0, 12).map(n => `<li class="${n.done ? 'done' : ''}" data-id="${n.id}" data-done="${n.done}">
              <p>${esc(n.text)}</p><small>${esc(n.from || '')}${n.from ? ' · ' : ''}${new Date(n.created).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>
              <button class="pd-del" aria-label="Borrar">✕</button></li>`).join('') || '<li class="hint">Sin notas. Escribe desde la tablet, el móvil o el PC.</li>'}</ul>`;
        };
        el.addEventListener('click', async e => {
          if (editing()) return;
          if (e.target.closest('.pd-add')) {
            ctx.sheet('Nueva nota', body => {
              body.classList.add('form');
              body.innerHTML = '<form><textarea name="t" rows="5" placeholder="Escribe tu nota…" required aria-label="Nota"></textarea><button class="pick primary">Guardar</button></form>';
              const f = body.querySelector('form');
              f.t.focus();
              f.onsubmit = async ev => {
                ev.preventDefault();
                try { await ctx.api('/api/notes', { method: 'POST', body: JSON.stringify({ text: f.t.value, from: 'Tablet' }) }); ctx.closeSheet(); load(); }
                catch (err) { ctx.toast(err.message); }
              };
            });
            return;
          }
          const li = e.target.closest('li[data-id]'); if (!li) return;
          try {
            if (e.target.closest('.pd-del')) await ctx.api('/api/notes/' + li.dataset.id, { method: 'DELETE' });
            else await ctx.api('/api/notes/' + li.dataset.id, { method: 'PATCH', body: JSON.stringify({ done: li.dataset.done !== 'true' }) });
            load();
          } catch (err) { ctx.toast(err.message); }
        });
        const off = ctx.on('notes', load);
        load();
        return { destroy: off };
      },
    },

    // ======================= TEXTO =======================
    text: {
      name: 'Texto', desc: 'Un saludo, una frase o un recordatorio', size: [4, 2], min: [2, 1],
      fields: [
        { key: 'main', label: 'Texto principal (vacío = saludo según la hora)', type: 'text' },
        { key: 'sub', label: 'Texto pequeño', type: 'text' },
      ],
      create(el, cfg) {
        const greet = () => { const h = new Date().getHours(); return h < 6 ? 'Buenas noches' : h < 14 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches'; };
        el.innerHTML = '<div class="text-main"></div><div class="text-sub"></div>';
        const paint = () => { el.querySelector('.text-main').textContent = cfg.main || greet(); };
        el.querySelector('.text-sub').textContent = cfg.sub || '';
        paint();
        const id = setInterval(paint, 60000);
        return { destroy: () => clearInterval(id) };
      },
    },

    // ======================= CONEXIÓN =======================
    connection: {
      name: 'Conexión con el PC', desc: 'Comprueba que la tablet recibe datos', size: [3, 1], min: [2, 1],
      create(el, cfg, ctx) {
        el.innerHTML = '<div class="conn"><span class="dot"></span><span class="conn-text">Conectando…</span></div><div class="conn-sub"></div>';
        const off = ctx.onConnection(s => {
          el.querySelector('.dot').className = 'dot ' + (s.online ? 'ok' : 'bad');
          el.querySelector('.conn-text').textContent = s.online ? `Conectado a ${s.pc || 'tu PC'}` : 'Sin conexión con el PC';
          el.querySelector('.conn-sub').textContent = s.online ? `Off Deck ${s.version || ''}` : 'Reintentando…';
        });
        return { destroy: off };
      },
    },
  };

  // ---------- botones: imagen ----------
  function btnVisual(b, ctx) {
    const a = b.action || {};
    // Botones antiguos sin imagen elegida: si abren una app o archivo, usan su icono
    const visual = b.visual || (!b.icon && (a.type === 'app' || a.type === 'path') ? 'app' : 'emoji');
    if (visual === 'photo' && b.image) return `<img class="btn-photo" src="${esc(withKey('/api/image/' + b.image, ctx))}" alt="">`;
    if (visual === 'app' && (a.type === 'app' || a.type === 'path')) {
      const id = a.type === 'app' ? a.appId : a.path;
      return `<img class="btn-img" src="${esc(withKey('/api/appicon?id=' + encodeURIComponent(id), ctx))}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'btn-ico',textContent:'${a.type === 'app' ? '▶' : '📁'}'}))">`;
    }
    return `<span class="btn-ico">${esc(b.icon || SYS_ICON[a.op] || '▶')}</span>`;
  }
  const SYS_ICON = { lock: '🔒', sleep: '🌙', shutdown: '⏻', restart: '🔄' };

  // Reduce la foto a 256 px en la tablet antes de subirla
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
        const g = c.getContext('2d'), s = Math.min(img.width, img.height);
        g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, S, S);
        URL.revokeObjectURL(img.src);
        resolve(c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('No pude abrir esa imagen'));
      img.src = URL.createObjectURL(file);
    });
  }

  // ---------- editor de botones ----------
  const ACTIONS = [['app', 'Abrir una app'], ['url', 'Abrir una web'], ['path', 'Abrir archivo o carpeta'], ['keys', 'Atajo de teclado'], ['media', 'Música'], ['system', 'Acción del PC'],
    ['macro', '⚡ Macro (varias acciones seguidas)'], ['audio', 'Cambiar salida de audio'], ['discord', 'Discord'], ['obs', 'OBS'], ['window', 'Ventanas'], ['page', 'Ir a una página'], ['webhook', 'Petición web / luces']];
  // Pasos que admite una macro (todo lo anterior más esperar)
  const STEP_TYPES = [['app', 'Abrir app'], ['url', 'Abrir web'], ['path', 'Abrir archivo/carpeta'], ['keys', 'Atajo de teclado'], ['media', 'Música'], ['audio', 'Salida de audio'],
    ['discord', 'Discord'], ['obs', 'OBS'], ['page', 'Ir a página'], ['window', 'Ventanas'], ['webhook', 'Petición web / luces'], ['wait', 'Esperar'], ['system', 'Bloquear / suspender']];
  const DISCORD_OPS = [['mute', 'Silenciar / activar micro'], ['deaf', 'Ensordecer / activar sonido'], ['mute-on', 'Silenciar micro'], ['mute-off', 'Activar micro'], ['deaf-on', 'Ensordecer'], ['deaf-off', 'Activar sonido']];
  const OBS_OPS = [['scene', 'Cambiar a escena'], ['record', 'Grabar / parar'], ['stream', 'Emitir / parar'], ['clip', 'Guardar clip (últimos segundos)']];
  const WIN_STEP = [['next', 'Ventana activa al otro monitor'], ['left', 'Ventana a la izquierda'], ['right', 'Ventana a la derecha'], ['max', 'Maximizar ventana'], ['min', 'Minimizar ventana'], ['center', 'Centrar ventana'], ['desktop', 'Mostrar escritorio']];
  const sel = (name, opts, cur) => `<select name="${name}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(cur ?? '') === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  // Campos de un paso simple (sirve para macros y para botones de un solo paso)
  function stepFields(a, data) {
    const t = a.type;
    if (t === 'app') return sel('appId', [['', data.apps ? 'Elige una app…' : 'Cargando apps…'], ...(data.apps || []).map(x => [x.id, x.name])], a.appId);
    if (t === 'url' || t === 'webhook') return `<input name="url" value="${esc(a.url || '')}" placeholder="https://…">${t === 'webhook' ? '<small class="muted">Se llama a esta dirección (GET). Sirve para luces con Home Assistant, IFTTT, etc.</small>' : ''}`;
    if (t === 'path') return `<input name="path" value="${esc(a.path || '')}" placeholder="C:\\…">`;
    if (t === 'keys') return `<input name="keys" value="${esc(a.keys || '')}" placeholder="ctrl+shift+m">`;
    if (t === 'media') return sel('op', [['toggle', 'Reproducir / pausar'], ['next', 'Siguiente'], ['prev', 'Anterior']], a.op);
    if (t === 'system') return sel('op', [['lock', 'Bloquear el PC'], ['sleep', 'Suspender']], a.op);
    if (t === 'audio') return sel('devid', [['', data.outputs ? 'Elige salida…' : 'Cargando…'], ...(data.outputs || []).map(o => [o.id, o.name])], a.devid);
    if (t === 'discord') return sel('op', DISCORD_OPS, a.op);
    if (t === 'window') return sel('op', WIN_STEP, a.op);
    if (t === 'obs') return sel('op', OBS_OPS, a.op) + `<input name="scene" value="${esc(a.scene || '')}" placeholder="Nombre de la escena">`;
    if (t === 'page') return sel('page', [['', 'Elige página…'], ...data.pages.map(p => [p.id, p.name])], a.page);
    if (t === 'wait') return `<input name="secs" type="number" min="0.2" max="30" step="0.1" value="${esc(a.secs || 1)}"> <small class="muted">segundos</small>`;
    return '';
  }
  function readStep(type, box, data) {
    const v = n => { const e = box.querySelector(`[name="${n}"]`); return e ? e.value.trim() : ''; };
    const a = { type };
    if (type === 'app') { a.appId = v('appId'); const x = (data.apps || []).find(z => z.id === a.appId); a.appName = x ? x.name : ''; if (!a.appId) throw new Error('Elige la app'); }
    if (type === 'url' || type === 'webhook') { a.url = v('url'); if (!/^https?:\/\//i.test(a.url)) throw new Error('La dirección debe empezar por http:// o https://'); }
    if (type === 'path') { a.path = v('path').replace(/^"|"$/g, ''); if (!a.path) throw new Error('Escribe la ruta'); }
    if (type === 'keys') { a.keys = v('keys').toLowerCase(); if (!a.keys) throw new Error('Escribe el atajo'); }
    if (['media', 'system', 'discord', 'obs', 'window'].includes(type)) a.op = v('op');
    if (type === 'obs') { a.scene = v('scene'); if (a.op === 'scene' && !a.scene) throw new Error('Escribe el nombre de la escena de OBS'); }
    if (type === 'audio') { a.devid = v('devid'); const o = (data.outputs || []).find(z => z.id === a.devid); a.devName = o ? o.name : ''; if (!a.devid) throw new Error('Elige la salida de audio'); }
    if (type === 'page') { a.page = v('page'); const p = data.pages.find(z => z.id === a.page); a.pageName = p ? p.name : ''; if (!a.page) throw new Error('Elige la página'); }
    if (type === 'wait') a.secs = Math.max(0.2, Math.min(30, +v('secs') || 1));
    return a;
  }
  const COLORS = ['', '#ffb454', '#ff6b6b', '#4ade80', '#60a5fa', '#c084fc', '#f472b6', '#2dd4bf', '#1f2937'];
  const SIZES = [['1x1', 'Normal'], ['2x1', 'Ancho'], ['1x2', 'Alto'], ['2x2', 'Grande']];

  function describe(a) {
    if (!a) return '';
    if (a.type === 'app') return a.appName || 'App';
    if (a.type === 'url') return a.url.replace(/^https?:\/\//, '').slice(0, 30);
    if (a.type === 'path') return a.path.split(/[\\/]/).pop();
    if (a.type === 'keys') return a.keys;
    if (a.type === 'media') return { toggle: 'Play/pausa', next: 'Siguiente', prev: 'Anterior' }[a.op];
    if (a.type === 'system') return { lock: 'Bloquear', sleep: 'Suspender', shutdown: 'Apagar', restart: 'Reiniciar' }[a.op];
    if (a.type === 'macro') return `Macro · ${(a.steps || []).length} pasos`;
    if (a.type === 'audio') return 'Salida: ' + (a.devName || '');
    if (a.type === 'discord') return 'Discord · ' + ((DISCORD_OPS.find(x => x[0] === a.op) || [])[1] || '');
    if (a.type === 'obs') return 'OBS · ' + (a.op === 'scene' ? a.scene : a.op === 'record' ? 'grabar' : a.op === 'clip' ? 'clip' : 'emitir');
    if (a.type === 'window') return (WIN_STEP.find(x => x[0] === a.op) || [])[1] || 'Ventana';
    if (a.type === 'page') return 'Página: ' + (a.pageName || '');
    if (a.type === 'webhook') return (a.url || '').replace(/^https?:\/\//, '').slice(0, 30);
    if (a.type === 'wait') return `Esperar ${a.secs} s`;
    return '';
  }

  function buttonsEditor(body, cfg, ctx, done) {
    cfg.buttons = cfg.buttons || [];
    body.classList.add('form');

    const list = () => {
      body.innerHTML = `
        <div class="btn-layout">
          <label>Columnas<select name="cols"><option value="">Automático</option>${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `<option ${+cfg.cols === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label>Tamaño de icono<select name="iconSize">${[['s', 'Pequeño'], ['m', 'Mediano'], ['l', 'Grande']].map(([v, t]) => `<option value="${v}" ${(cfg.iconSize || 'm') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="check"><input type="checkbox" name="hideLabels" ${cfg.hideLabels ? 'checked' : ''}>Ocultar nombres</label>
        </div>
        <ul class="ev-list">${cfg.buttons.map((b, i) => `<li><span class="bl-item"><span class="bl-vis">${btnVisual(b, ctx)}</span> ${esc(b.label || '(sin nombre)')} <small class="muted">${esc(describe(b.action))}${b.size && b.size !== '1x1' ? ' · ' + b.size.replace('x', '×') : ''}</small></span>
          <span class="acts"><button data-up="${i}" aria-label="Subir">↑</button><button data-down="${i}" aria-label="Bajar">↓</button><button data-edit="${i}" aria-label="Editar">✎</button><button data-del="${i}" aria-label="Borrar">✕</button></span></li>`).join('') || '<li class="hint">Aún no hay botones.</li>'}</ul>
        <div class="row2"><button class="pick" data-new>＋ Añadir botón</button><button class="pick primary" data-done>Listo</button></div>`;
      body.querySelector('.btn-layout').onchange = e => {
        const t = e.target;
        if (t.name === 'cols') cfg.cols = t.value ? +t.value : 0;
        if (t.name === 'iconSize') cfg.iconSize = t.value;
        if (t.name === 'hideLabels') cfg.hideLabels = t.checked;
        ctx.save();
      };
    };

    const move = (i, d) => { const j = i + d; if (j < 0 || j >= cfg.buttons.length) return; [cfg.buttons[i], cfg.buttons[j]] = [cfg.buttons[j], cfg.buttons[i]]; ctx.save(); list(); };
    body.addEventListener('click', e => {
      const t = e.target.closest('button'); if (!t) return;
      const d = t.dataset;
      if (d.new != null) edit(null);
      else if (d.done != null) done();
      else if (d.cancel != null) list();
      else if (d.edit != null) edit(+d.edit);
      else if (d.del != null) { cfg.buttons.splice(+d.del, 1); ctx.save(); list(); }
      else if (d.up != null) move(+d.up, -1);
      else if (d.down != null) move(+d.down, 1);
    });

    const edit = idx => {
      const b = idx == null ? { label: '', icon: '', color: '', size: '1x1', visual: 'app', action: { type: 'app' } } : JSON.parse(JSON.stringify(cfg.buttons[idx]));
      b.visual = b.visual || 'emoji';
      body.innerHTML = `<form class="btn-form">
        <label>Nombre<input name="label" value="${esc(b.label)}" maxlength="24" placeholder="Ej.: Spotify"></label>
        <label>Qué hace<select name="type">${ACTIONS.map(([v, t]) => `<option value="${v}" ${b.action.type === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <div class="act"></div>
        <div class="two">
          <label>Tamaño<select name="size">${SIZES.map(([v, t]) => `<option value="${v}" ${(b.size || '1x1') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          <label>Imagen<select name="visual">
            <option value="app" ${b.visual === 'app' ? 'selected' : ''}>Icono de la app / archivo</option>
            <option value="emoji" ${b.visual === 'emoji' ? 'selected' : ''}>Emoji</option>
            <option value="photo" ${b.visual === 'photo' ? 'selected' : ''}>Foto</option></select></label>
        </div>
        <div class="vis"></div>
        <div class="lbl">Color de fondo<div class="colors">${COLORS.map(c => `<button type="button" data-c="${c}" class="${c === (b.color || '') ? 'on' : ''}" style="background:${c || 'rgba(127,127,127,.25)'}" aria-label="Color ${c || 'por defecto'}"></button>`).join('')}</div></div>
        <div class="row2"><button type="button" class="pick" data-cancel>Cancelar</button><button type="submit" class="pick primary">Guardar</button></div>
      </form>`;
      const f = body.querySelector('form'), act = f.querySelector('.act'), vis = f.querySelector('.vis');
      let appId = b.action.appId || '', appNameSel = b.action.appName || '';

      f.querySelector('.colors').addEventListener('click', e => {
        const c = e.target.closest('[data-c]'); if (!c) return;
        b.color = c.dataset.c; f.querySelectorAll('.colors button').forEach(x => x.classList.toggle('on', x === c));
      });

      const paintVisual = () => {
        const v = f.elements.visual.value;
        if (v === 'emoji') vis.innerHTML = `<label>Emoji<input name="icon" value="${esc(b.icon)}" maxlength="4" placeholder="🎵"></label>`;
        else if (v === 'photo') {
          vis.innerHTML = `<label class="upload">${b.image ? `<img src="${esc(withKey('/api/image/' + b.image, ctx))}" alt="">` : '<span>📷</span>'}<span>${b.image ? 'Cambiar foto' : 'Elegir foto de la tablet'}</span><input type="file" accept="image/*" hidden></label>`;
          vis.querySelector('input').onchange = async e => {
            const file = e.target.files[0]; if (!file) return;
            try {
              const data = await shrinkImage(file);
              const r = await ctx.api('/api/images', { method: 'POST', body: JSON.stringify({ data }) });
              b.image = r.id; paintVisual();
            } catch (err) { ctx.toast(err.message); }
          };
        } else {
          const t = f.elements.type.value;
          vis.innerHTML = t === 'app' || t === 'path' ? '<p class="muted">Se usará el icono de Windows de esa app o archivo.</p>' : '<p class="muted">Este tipo de botón no tiene icono propio: elige Emoji o Foto.</p>';
        }
      };

      const paintAction = () => {
        const type = f.elements.type.value, a = b.action.type === type ? b.action : { type };
        repaint = null; act.onclick = null; act.onchange = null;
        if (type === 'app') {
          act.innerHTML = `<label>App<input name="q" placeholder="Buscar app…" autocomplete="off"></label><div class="apps">Cargando apps del PC…</div><p class="muted sel">${appNameSel ? 'Elegida: ' + esc(appNameSel) : ''}</p>`;
          ctx.api('/api/apps').then(apps => {
            const box = act.querySelector('.apps'); if (!box) return;
            const paint = q => {
              const ql = q.toLowerCase();
              const hits = apps.filter(x => x.name.toLowerCase().includes(ql)).slice(0, 40);
              box.innerHTML = hits.map(x => `<button type="button" data-id="${esc(x.id)}" data-n="${esc(x.name)}">${esc(x.name)}</button>`).join('') || '<span class="muted">No hay apps con ese nombre.</span>';
            };
            paint('');
            act.querySelector('[name=q]').oninput = e => paint(e.target.value);
            box.onclick = e => {
              const x = e.target.closest('[data-id]'); if (!x) return;
              appId = x.dataset.id; appNameSel = x.dataset.n;
              act.querySelector('.sel').textContent = 'Elegida: ' + appNameSel;
              if (!f.elements.label.value) f.elements.label.value = appNameSel.slice(0, 24);
            };
          }).catch(() => { const box = act.querySelector('.apps'); if (box) box.textContent = 'No pude leer las apps del PC.'; });
        } else if (type === 'url') {
          act.innerHTML = `<label>Dirección web<input name="url" type="url" value="${esc(a.url || '')}" placeholder="https://…"></label>`;
        } else if (type === 'path') {
          act.innerHTML = `<label>Ruta en el PC<input name="path" value="${esc(a.path || '')}" placeholder="C:\\Users\\…\\Documentos"></label><p class="muted">Consejo: en el Explorador, clic derecho sobre el archivo → "Copiar como ruta".</p>`;
        } else if (type === 'keys') {
          act.innerHTML = `<label>Atajo<input name="keys" value="${esc(a.keys || '')}" placeholder="ctrl+shift+esc"></label><p class="muted">Teclas separadas por +. Ej.: win+d, ctrl+alt+t, alt+tab, f5, printscreen.</p>`;
        } else if (type === 'media') {
          act.innerHTML = `<label>Acción<select name="op"><option value="toggle">Reproducir / pausar</option><option value="next">Siguiente</option><option value="prev">Anterior</option></select></label>`;
          if (a.op) f.elements.op.value = a.op;
        } else if (type === 'system') {
          act.innerHTML = `<label>Acción<select name="op"><option value="lock">Bloquear el PC</option><option value="sleep">Suspender</option><option value="restart">Reiniciar</option><option value="shutdown">Apagar</option></select></label><p class="muted">Apagar y reiniciar piden un segundo toque para evitar sustos.</p>`;
          if (a.op) f.elements.op.value = a.op;
        }
        else if (type === 'macro') {
          steps = steps || JSON.parse(JSON.stringify((b.action.type === 'macro' && b.action.steps) || []));
          const paintSteps = () => {
            act.innerHTML = `<p class="muted">Se ejecutan en orden, de arriba abajo. Ej.: abrir TFT → abrir Discord → salida a auriculares → ir a la página TFT.</p>
              <ol class="steps">${steps.map((st, i) => `<li data-i="${i}"><div class="st-head">${sel('stype', STEP_TYPES, st.type)}<span class="acts"><button type="button" data-sup="${i}" aria-label="Subir">↑</button><button type="button" data-sdel="${i}" aria-label="Quitar">✕</button></span></div><div class="st-val">${stepFields(st, data)}</div></li>`).join('')}</ol>
              <button type="button" class="pick" data-sadd>＋ Añadir paso</button>`;
          };
          const sync = () => act.querySelectorAll('.steps > li').forEach(li => { const i = +li.dataset.i; try { steps[i] = readStep(li.querySelector('[name=stype]').value, li, data); } catch { steps[i] = { ...steps[i], type: li.querySelector('[name=stype]').value }; } });
          act.onclick = e => {
            const t = e.target.closest('button'); if (!t) return;
            sync();
            if (t.dataset.sadd != null) steps.push({ type: 'app' });
            else if (t.dataset.sdel != null) steps.splice(+t.dataset.sdel, 1);
            else if (t.dataset.sup != null) { const i = +t.dataset.sup; if (i > 0) [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; }
            else return;
            paintSteps();
          };
          act.onchange = e => { if (e.target.name === 'stype') { sync(); const li = e.target.closest('li'); steps[+li.dataset.i] = { type: e.target.value }; paintSteps(); } };
          repaint = paintSteps; paintSteps();
        } else if (['audio', 'discord', 'obs', 'window', 'page', 'webhook'].includes(type)) {
          const one = () => { act.innerHTML = `<div class="st-val">${stepFields(b.action.type === type ? b.action : { type }, data)}</div>`; };
          repaint = one; one();
        }
        if (type !== 'app' && type !== 'path' && f.elements.visual.value === 'app') f.elements.visual.value = 'emoji';
        paintVisual();
      };
      // Datos para los desplegables de macros (apps, salidas de audio, páginas)
      let steps = null, repaint = null;
      const data = { apps: null, outputs: null, pages: ctx.pages ? ctx.pages() : [] };
      ctx.api('/api/apps').then(x => { data.apps = x; repaint && repaint(); }).catch(() => { data.apps = []; });
      ctx.api('/api/outputs').then(x => { data.outputs = Array.isArray(x) ? x : []; repaint && repaint(); }).catch(() => { data.outputs = []; });
      f.elements.type.onchange = paintAction;
      f.elements.visual.onchange = paintVisual;
      paintAction();

      f.onsubmit = e => {
        e.preventDefault();
        const el = f.elements, type = el.type.value, action = { type };
        if (type === 'app') { if (!appId) return ctx.toast('Elige una app de la lista'); action.appId = appId; action.appName = appNameSel; }
        if (type === 'url') { if (!/^https?:\/\//i.test(el.url.value.trim())) return ctx.toast('La web debe empezar por https://'); action.url = el.url.value.trim(); }
        if (type === 'path') { if (!el.path.value.trim()) return ctx.toast('Escribe la ruta'); action.path = el.path.value.trim().replace(/^"|"$/g, ''); }
        if (type === 'keys') { if (!el.keys.value.trim()) return ctx.toast('Escribe el atajo'); action.keys = el.keys.value.trim().toLowerCase(); }
        if (type === 'media' || type === 'system') action.op = el.op.value;
        try {
          if (type === 'macro') {
            act.querySelectorAll('.steps > li').forEach(li => { steps[+li.dataset.i] = readStep(li.querySelector('[name=stype]').value, li, data); });
            if (!steps.length) return ctx.toast('Añade al menos un paso');
            action.steps = steps.slice(0, 20);
          } else if (['audio', 'discord', 'obs', 'window', 'page', 'webhook'].includes(type)) Object.assign(action, readStep(type, act, data));
        } catch (err) { return ctx.toast(err.message); }
        if (el.visual.value === 'photo' && !b.image) return ctx.toast('Elige una foto o cambia la imagen a Emoji');
        const nb = {
          label: el.label.value.trim(), icon: el.icon ? el.icon.value.trim() : (b.icon || ''), color: b.color || '',
          size: el.size.value, visual: el.visual.value, image: el.visual.value === 'photo' ? b.image : undefined, action,
        };
        if (idx == null) cfg.buttons.push(nb); else cfg.buttons[idx] = nb;
        ctx.save();
        list();
      };
    };
    list();
  }

  // Utilidades compartidas con widgets-pc.js
  window.OD = { esc, fmtBytes, fmtNum, editing, withKey, slider, ICON, ring, isVertical, steps: { types: STEP_TYPES, fields: stepFields, read: readStep } };

  window.DEFAULT_WIDGETS = [
    { type: 'clock', x: 0, y: 0, w: 4, h: 2 },
    { type: 'weather', x: 4, y: 0, w: 4, h: 2 },
    { type: 'internet', x: 8, y: 0, w: 4, h: 2 },
    { type: 'music', x: 0, y: 2, w: 4, h: 3 },
    { type: 'stats', x: 4, y: 2, w: 4, h: 3 },
    { type: 'calendar', x: 8, y: 2, w: 4, h: 5 },
    { type: 'buttons', x: 0, y: 5, w: 4, h: 2 },
    { type: 'posdata', x: 4, y: 5, w: 4, h: 2 },
  ];
})();
