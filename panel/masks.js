/* Off Deck — máscaras: diseños de pantalla completa con todo integrado (no widgets sueltos).
   Cada máscara recibe los mismos datos que los widgets (stats, temperaturas, música, red) y se adapta
   a la forma de la pantalla: tablet (16:10), monitor, o pantallas alargadas tipo barra (hasta 4:1). */
(() => {
  'use strict';
  const { esc, fmtBytes } = window.OD;
  const pct = (u, t) => (t ? Math.round(100 * u / t) : null);
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const num = (v, d = '–') => (v == null || !Number.isFinite(+v) ? d : v);
  const rate = b => (b == null ? '–' : fmtBytes(b) + '/s');

  // Arco de 270° (de las 7:30 a las 4:30) con marcas, como un reloj de coche
  function gaugeSVG(cls, ticks = 40) {
    const R = 90, C = 100, a0 = 135, a1 = 405;
    const pt = (a, r) => { const t = a * Math.PI / 180; return [(C + r * Math.cos(t)).toFixed(2), (C + r * Math.sin(t)).toFixed(2)]; };
    const arc = r => { const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r); return `M${x0} ${y0} A${r} ${r} 0 1 1 ${x1} ${y1}`; };
    let t = '';
    for (let i = 0; i <= ticks; i++) { const a = a0 + (a1 - a0) * i / ticks, big = i % 5 === 0; const [x0, y0] = pt(a, R + 6), [x1, y1] = pt(a, R + (big ? 14 : 10)); t += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" class="tk${big ? ' big' : ''}" data-i="${i}"/>`; }
    const L = (2 * Math.PI * R * 270 / 360).toFixed(1);
    return `<svg class="${cls}" viewBox="-12 -12 224 224"><g class="ticks">${t}</g><path class="trk" d="${arc(R)}"/><path class="val" d="${arc(R)}" stroke-dasharray="0 ${L}" data-len="${L}"/><path class="inner" d="${arc(R - 18)}"/></svg>`;
  }
  function setGauge(svg, frac) {
    if (!svg) return;
    const p = svg.querySelector('.val'), L = +p.dataset.len, f = clamp01(frac || 0);
    p.setAttribute('stroke-dasharray', `${(L * f).toFixed(1)} ${L}`);
    const ticks = svg.querySelectorAll('.tk'), n = ticks.length - 1;
    ticks.forEach((tk, i) => tk.classList.toggle('on', i / n <= f && f > 0));
  }
  function ringSVG(cls) { return `<svg class="${cls}" viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="42"/><circle class="val" cx="50" cy="50" r="42" pathLength="100" stroke-dasharray="0 100"/></svg>`; }
  function setRing(svg, frac) { if (svg) svg.querySelector('.val').setAttribute('stroke-dasharray', `${(100 * clamp01(frac || 0)).toFixed(1)} 100`); }
  const level = t => (t == null ? '' : t >= 85 ? 'hot' : t >= 70 ? 'warm' : '');

  // Datos comunes: se juntan las piezas que llegan por separado
  function feed(ctx, paint) {
    const d = { stats: null, temps: null, media: null, net: [] , now: new Date() };
    const offs = [
      ctx.on('stats', s => { d.stats = s; if (s && s.net) { d.net.push((s.net.rx || 0) + (s.net.tx || 0)); if (d.net.length > 40) d.net.shift(); } paint(d); }),
      ctx.on('temps', t => { d.temps = t; paint(d); }),
      ctx.on('media', m => { d.media = m; paint(d); }),
    ];
    const id = setInterval(() => { d.now = new Date(); paint(d); }, 1000);
    paint(d);
    return () => { offs.forEach(f => f()); clearInterval(id); };
  }
  function values(d) {
    const s = d.stats || {}, t = d.temps || {}, x = t.extra || {};
    return {
      cpu: s.cpu, gpu: x.gpuLoad != null ? x.gpuLoad : s.gpu, cpuT: t.cpu, gpuT: t.gpu, cpuMhz: x.cpuMhz, gpuMhz: x.gpuMhz, vram: x.vram, fan: x.fan, cpuW: x.cpuW, gpuW: x.gpuW,
      ram: s.ram ? pct(s.ram.used, s.ram.total) : null, ramUsed: s.ram ? s.ram.used : null, ramTotal: s.ram ? s.ram.total : null,
      disk: s.disk ? pct(s.disk.used, s.disk.total) : null, rx: s.net ? s.net.rx : null, tx: s.net ? s.net.tx : null,
      cpuName: (s.cpuName || '').replace(/\(R\)|\(TM\)|CPU|Processor|\d+-Core/gi, '').replace(/\s+/g, ' ').trim(),
      time: d.now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }), sec: String(d.now.getSeconds()).padStart(2, '0'),
      date: d.now.toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: 'short' }).replace(/\./g, ''),
      dateNum: d.now.toLocaleDateString('es-ES'),
      media: d.media && d.media.active ? d.media : null, hasTemps: t.cpu != null || t.gpu != null,
    };
  }
  const q = (el, s) => el.querySelector(s);
  const txt = (el, s, v) => { const e = q(el, s); if (e && e.textContent !== String(v)) e.textContent = v; };
  const tint = (el, cfg) => { if (cfg.color) el.style.setProperty('--mk', cfg.color); else el.style.removeProperty('--mk'); };
  const sparkPath = (arr, w = 100, h = 30) => { if (arr.length < 2) return ''; const m = Math.max(...arr, 1); return arr.map((v, i) => `${i ? 'L' : 'M'}${(i * w / (arr.length - 1)).toFixed(1)} ${(h - h * v / m).toFixed(1)}`).join(' '); };
  const hint = v => (v.hasTemps ? '' : '<div class="mk-hint">Para temperaturas y frecuencias abre LibreHardwareMonitor (Remote Web Server)</div>');

  window.MASKS = {
    // ===================== REACTOR: dos esferas grandes, rojo =====================
    reactor: {
      name: 'Reactor', desc: 'Dos esferas grandes de CPU y gráfica, estilo gaming rojo',
      color: '#ff2d3d', swatch: 'radial-gradient(circle at 30% 60%, #ff2d3d66, transparent 45%), radial-gradient(circle at 75% 60%, #ff2d3d55, transparent 45%), #08070a', slots: ['music', 'discord', 'buttons'],
      create(el, cfg, ctx) {
        tint(el, cfg);
        el.innerHTML = `<div class="mk-bg"></div>
          <header><span class="rx-date"></span><b class="rx-title">${esc(cfg.title || 'OFF DECK')}</b><span class="rx-time"></span></header>
          <section class="rx-orb rx-cpu">${gaugeSVG('rx-g')}<div class="rx-in"><em>CPU</em><b class="t">–</b><span class="mhz">– MHz</span><span class="load">–%</span><i class="bar"><u></u></i></div></section>
          <section class="rx-mid">
            <div><em>RAM (uso)</em><b class="ram">–</b></div><div><em>Disco (uso)</em><b class="disk">–</b></div>
            <div><em>Red</em><b class="net">–</b></div><div class="rx-sm"><em>VRAM</em><b class="vram">–</b></div>
          </section>
          <section class="rx-orb rx-gpu">${gaugeSVG('rx-g')}<div class="rx-in"><em>GPU</em><b class="t">–</b><span class="mhz">– MHz</span><span class="load">–%</span><i class="bar"><u></u></i></div></section>
          <footer class="rx-foot"></footer>`;
        const orb = (sel, t, mhz, load) => {
          const o = q(el, sel); o.className = o.className.replace(/ (hot|warm)/g, '') + (level(t) ? ' ' + level(t) : '');
          setGauge(q(o, 'svg'), t != null ? (t - 20) / 80 : (load || 0) / 100);
          txt(o, '.t', t != null ? `${t}°C` : load != null ? `${load}%` : '–');
          txt(o, '.mhz', mhz != null ? `${mhz} MHz` : ''); txt(o, '.load', load != null ? `${load}%` : '');
          q(o, '.bar u').style.width = (load || 0) + '%';
        };
        const stop = feed(ctx, d => {
            const v = values(d);
            txt(el, '.rx-date', v.dateNum); txt(el, '.rx-time', v.time + ':' + v.sec);
            orb('.rx-cpu', v.cpuT, v.cpuMhz, v.cpu); orb('.rx-gpu', v.gpuT, v.gpuMhz, v.gpu);
            txt(el, '.ram', v.ram != null ? v.ram + '%' : '–'); txt(el, '.disk', v.disk != null ? v.disk + '%' : '–');
            txt(el, '.net', v.rx != null ? `↓${rate(v.rx)}` : '–'); txt(el, '.vram', v.vram != null ? v.vram + '%' : '–');
            q(el, '.rx-foot').innerHTML = v.media ? `♪ ${esc(v.media.title || '')}${v.media.artist ? ' · ' + esc(v.media.artist) : ''}` : hint(v);
        });
        return { destroy: stop };
      },
    },

    // ===================== NEÓN: tres paneles con anillos, morado y rosa =====================
    neon: {
      name: 'Neón', desc: 'Paneles de CPU, gráfica y memoria con anillos y gráficas, morado',
      color: '#ff3fb4', swatch: 'radial-gradient(circle at 0% 100%, #ff3fb466, transparent 50%), radial-gradient(circle at 100% 0%, #8b5cff77, transparent 50%), linear-gradient(135deg, #12052a, #1a0630)', slots: ['music', 'buttons', 'volume'],
      create(el, cfg, ctx) {
        tint(el, cfg);
        const card = (k, title) => `<section class="nn-card nn-${k}"><header><b>${title}</b><span class="nn-sub"></span></header>
          <div class="nn-rings"><div class="nn-r">${ringSVG('nn-ring')}<b class="a">–</b><small>uso %</small></div><div class="nn-r t">${ringSVG('nn-ring')}<b class="b">–</b><small>°C</small></div></div>
          <div class="nn-bars"><i><u></u></i><span class="nn-foot"></span></div></section>`;
        el.innerHTML = `<div class="mk-bg"></div>${card('cpu', 'CPU')}${card('gpu', 'GRÁFICA')}
          <section class="nn-card nn-mem"><header><b>MEMORIA</b><span class="nn-sub"></span></header>
            <div class="nn-rings"><div class="nn-r">${ringSVG('nn-ring')}<b class="a">–</b><small>RAM %</small></div><div class="nn-r">${ringSVG('nn-ring')}<b class="b">–</b><small>disco %</small></div></div>
            <div class="nn-bars"><svg class="nn-spark" viewBox="0 0 100 30" preserveAspectRatio="none"><path/></svg><span class="nn-foot"></span></div></section>
          <section class="nn-strip"><span class="nn-clock"></span><span class="nn-media"></span><span class="nn-net"></span></section>`;
        const fill = (k, a, b, aF, bF, sub, foot, bar) => {
          const c = q(el, '.nn-' + k), rs = c.querySelectorAll('.nn-ring');
          setRing(rs[0], aF); setRing(rs[1], bF);
          txt(c, '.a', num(a)); txt(c, '.b', num(b)); txt(c, '.nn-sub', sub || ''); txt(c, '.nn-foot', foot || '');
          const u = q(c, '.nn-bars u'); if (u) u.style.width = (bar || 0) + '%';
          const tr = q(c, '.nn-r.t'); if (tr) tr.className = 'nn-r t ' + level(b);
        };
        const stop = feed(ctx, d => {
          const v = values(d);
          fill('cpu', v.cpu, v.cpuT, (v.cpu || 0) / 100, v.cpuT != null ? v.cpuT / 100 : 0, v.cpuName, [v.cpuMhz != null ? v.cpuMhz + ' MHz' : '', v.cpuW != null ? v.cpuW + ' W' : ''].filter(Boolean).join(' · '), v.cpu);
          fill('gpu', v.gpu, v.gpuT, (v.gpu || 0) / 100, v.gpuT != null ? v.gpuT / 100 : 0, v.vram != null ? `VRAM ${v.vram}%` : '', [v.gpuMhz != null ? v.gpuMhz + ' MHz' : '', v.gpuW != null ? v.gpuW + ' W' : '', v.fan != null ? v.fan + ' RPM' : ''].filter(Boolean).join(' · '), v.gpu);
          fill('mem', v.ram, v.disk, (v.ram || 0) / 100, (v.disk || 0) / 100, v.ramTotal ? `${fmtBytes(v.ramUsed)} / ${fmtBytes(v.ramTotal)}` : '', v.rx != null ? `↓ ${rate(v.rx)} · ↑ ${rate(v.tx)}` : '');
          q(el, '.nn-spark path').setAttribute('d', sparkPath(d.net));
          txt(el, '.nn-clock', `${v.time} · ${v.date}`);
          q(el, '.nn-media').innerHTML = v.media ? `♪ ${esc(v.media.title || '')}` : hint(v);
        });
        return { destroy: stop };
      },
    },

    // ===================== ÓRBITA: reloj central con órbitas, cian =====================
    orbita: {
      name: 'Órbita', desc: 'Reloj central con órbitas y CPU y gráfica a los lados, cian',
      color: '#22e1ff', swatch: 'repeating-radial-gradient(circle at 50% 50%, transparent 0 9px, #22e1ff22 10px 11px), radial-gradient(ellipse at center, #062a33, #010708)', slots: ['weather', 'music', 'today'],
      create(el, cfg, ctx) {
        tint(el, cfg);
        const side = (k, title) => `<section class="ob-side ob-${k}"><em>${title}</em><div class="ob-dial">${ringSVG('ob-ring')}<b class="t">–</b></div>
          <dl><dt>Uso</dt><dd class="load">–</dd><dt>Frec.</dt><dd class="mhz">–</dd><dt>Consumo</dt><dd class="w">–</dd></dl></section>`;
        el.innerHTML = `<div class="mk-bg"></div>${side('cpu', 'PROCESADOR')}
          <section class="ob-core"><svg class="ob-orbits" viewBox="0 0 200 200"><circle cx="100" cy="100" r="96" class="o1"/><circle cx="100" cy="100" r="84" class="o2"/><circle cx="100" cy="100" r="72" class="o3"/><circle cx="100" cy="4" r="3" class="sat"/></svg>
            <div class="ob-time"><b class="hm">–</b><span class="sec"></span><small class="date"></small><small class="media"></small></div></section>
          ${side('gpu', 'GRÁFICA')}
          <section class="ob-chips"><span><em>RAM</em><b class="ram">–</b></span><span><em>Disco</em><b class="disk">–</b></span><span><em>Bajada</em><b class="rx">–</b></span><span><em>Subida</em><b class="tx">–</b></span><span><em>Ventilador</em><b class="fan">–</b></span></section>`;
        const sideFill = (k, t, load, mhz, w) => {
          const s = q(el, '.ob-' + k); s.className = 'ob-side ob-' + k + (level(t) ? ' ' + level(t) : '');
          setRing(q(s, '.ob-ring'), t != null ? t / 100 : (load || 0) / 100);
          txt(s, '.t', t != null ? `${t}°` : load != null ? `${load}%` : '–');
          txt(s, '.load', load != null ? load + '%' : '–'); txt(s, '.mhz', mhz != null ? mhz + ' MHz' : '–'); txt(s, '.w', w != null ? w + ' W' : '–');
        };
        const stop = feed(ctx, d => {
          const v = values(d);
          sideFill('cpu', v.cpuT, v.cpu, v.cpuMhz, v.cpuW); sideFill('gpu', v.gpuT, v.gpu, v.gpuMhz, v.gpuW);
          txt(el, '.hm', v.time); txt(el, '.sec', v.sec); txt(el, '.date', v.date);
          q(el, '.media').innerHTML = v.media ? '♪ ' + esc(v.media.title || '') : (v.hasTemps ? '' : 'Abre LibreHardwareMonitor para ver temperaturas');
          q(el, '.ob-orbits .sat').style.transform = `rotate(${d.now.getSeconds() * 6}deg)`;
          txt(el, '.ram', v.ram != null ? v.ram + '%' : '–'); txt(el, '.disk', v.disk != null ? v.disk + '%' : '–');
          txt(el, '.rx', rate(v.rx)); txt(el, '.tx', rate(v.tx)); txt(el, '.fan', v.fan != null ? v.fan + ' rpm' : '–');
        });
        return { destroy: stop };
      },
    },
    // ===================== TERMINAL: consola verde de los 80 =====================
    terminal: {
      name: 'Terminal', desc: 'Consola verde de las de antes, con barras de texto y cursor',
      color: '#39ff6a', swatch: 'repeating-linear-gradient(0deg, #39ff6a14 0 1px, transparent 1px 4px), radial-gradient(ellipse at center, #06200c, #010502)', slots: ['processes', 'buttons', 'notifs'],
      create(el, cfg, ctx) {
        tint(el, cfg);
        el.innerHTML = `<div class="mk-bg"></div><div class="tm-scan"></div>
          <section class="tm-log"><div class="tm-cmd">offdeck@pc:~$ <b>estado --vivo</b></div><pre class="tm-pre"></pre><div class="tm-cmd">offdeck@pc:~$ <i class="tm-cur">█</i></div></section>
          <section class="tm-side"><b class="tm-time">–</b><span class="tm-date"></span><span class="tm-media"></span></section>`;
        const bar = (v, n = 18) => { const f = Math.round(n * Math.max(0, Math.min(100, v || 0)) / 100); return '[' + '█'.repeat(f) + '░'.repeat(n - f) + ']'; };
        const pad = (v, n) => String(v).padStart(n);
        const stop = feed(ctx, d => {
          const v = values(d);
          const L = [
            `CPU   ${bar(v.cpu)} ${pad(num(v.cpu), 3)}%  ${v.cpuT != null ? pad(v.cpuT, 3) + '°C' : '   –'}${v.cpuMhz != null ? '  ' + v.cpuMhz + ' MHz' : ''}`,
            `GPU   ${bar(v.gpu)} ${pad(num(v.gpu), 3)}%  ${v.gpuT != null ? pad(v.gpuT, 3) + '°C' : '   –'}${v.vram != null ? '  VRAM ' + v.vram + '%' : ''}`,
            `RAM   ${bar(v.ram)} ${pad(num(v.ram), 3)}%${v.ramTotal ? '  ' + fmtBytes(v.ramUsed) + ' / ' + fmtBytes(v.ramTotal) : ''}`,
            `DISCO ${bar(v.disk)} ${pad(num(v.disk), 3)}%`,
            `RED   ↓ ${rate(v.rx)}   ↑ ${rate(v.tx)}`,
          ];
          if (!v.hasTemps) L.push('# sin temperaturas: abre LibreHardwareMonitor');
          txt(el, '.tm-pre', L.join('\n'));
          txt(el, '.tm-time', v.time); txt(el, '.tm-date', v.date + ' · ' + v.sec + 's');
          txt(el, '.tm-media', v.media ? '♪ ' + (v.media.title || '') : '');
        });
        return { destroy: stop };
      },
    },

    // ===================== CARBONO: salpicadero de carreras =====================
    carbono: {
      name: 'Carbono', desc: 'Salpicadero de coche de carreras: fibra de carbono, luces de cambio y naranja',
      color: '#ff7a1a', swatch: 'repeating-linear-gradient(45deg, #ffffff08 0 4px, transparent 4px 8px), repeating-linear-gradient(-45deg, #ffffff06 0 4px, transparent 4px 8px), linear-gradient(180deg, #ff7a1a33, transparent 30%), #111114', slots: ['tftrank', 'music', 'discord'],
      create(el, cfg, ctx) {
        tint(el, cfg);
        el.innerHTML = `<div class="mk-bg"></div>
          <div class="cb-leds">${Array.from({ length: 15 }, (_, i) => `<i class="${i < 5 ? 'g' : i < 10 ? 'y' : 'r'}"></i>`).join('')}</div>
          <section class="cb-side cb-l"><em>GRÁFICA</em><b class="gT">–</b><span class="gL">–</span><div class="cb-seg">${'<i></i>'.repeat(12)}</div><small class="gX"></small></section>
          <section class="cb-main">${gaugeSVG('cb-g', 30)}<div class="cb-in"><em>CPU</em><b class="cL">–</b><span class="cT">–</span></div></section>
          <section class="cb-side cb-r"><div><em>RAM</em><b class="ram">–</b></div><div><em>DISCO</em><b class="disk">–</b></div><div><em>RED ↓</em><b class="rx">–</b></div></section>
          <footer class="cb-foot"><b class="time"></b><span class="media"></span></footer>`;
        const leds = el.querySelectorAll('.cb-leds i'), segs = el.querySelectorAll('.cb-seg i');
        const stop = feed(ctx, d => {
          const v = values(d), load = v.cpu || 0;
          leds.forEach((l, i) => l.classList.toggle('on', (i + 1) / 15 <= load / 100 + 0.001 && load > 0));
          setGauge(q(el, '.cb-g'), load / 100);
          txt(el, '.cL', num(v.cpu)); txt(el, '.cT', v.cpuT != null ? v.cpuT + '°C' : v.cpuMhz != null ? v.cpuMhz + ' MHz' : 'uso %');
          txt(el, '.gT', v.gpuT != null ? v.gpuT + '°' : num(v.gpu) + '%'); txt(el, '.gL', v.gpu != null ? 'uso ' + v.gpu + '%' : '');
          segs.forEach((s, i) => s.classList.toggle('on', (i + 1) / 12 <= (v.gpu || 0) / 100 + 0.001 && v.gpu > 0));
          txt(el, '.gX', [v.gpuMhz != null ? v.gpuMhz + ' MHz' : '', v.gpuW != null ? v.gpuW + ' W' : ''].filter(Boolean).join(' · '));
          txt(el, '.ram', v.ram != null ? v.ram + '%' : '–'); txt(el, '.disk', v.disk != null ? v.disk + '%' : '–'); txt(el, '.rx', rate(v.rx));
          txt(el, '.time', v.time); q(el, '.media').innerHTML = v.media ? '♪ ' + esc(v.media.title || '') : hint(v);
        });
        return { destroy: stop };
      },
    },

    // ===================== MINIMAL: blanco y negro, solo tipografía =====================
    minimal: {
      name: 'Minimal', desc: 'Negro y blanco, solo letras grandes: hora, fecha y cuatro datos',
      color: '#f2f2f2', swatch: 'linear-gradient(#000, #000)', slots: ['today', 'music'],
      create(el, cfg, ctx) {
        tint(el, cfg);
        el.innerHTML = `<section class="mn-main"><b class="mn-time">–</b><span class="mn-date"></span></section>
          <section class="mn-row"><span><em>CPU</em><b class="cpu">–</b></span><span><em>GPU</em><b class="gpu">–</b></span><span><em>RAM</em><b class="ram">–</b></span><span><em>TEMP</em><b class="tmp">–</b></span></section>
          <span class="mn-media"></span>`;
        const stop = feed(ctx, d => {
          const v = values(d);
          txt(el, '.mn-time', v.time);
          txt(el, '.mn-date', d.now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
          txt(el, '.cpu', v.cpu != null ? v.cpu + '%' : '–'); txt(el, '.gpu', v.gpu != null ? v.gpu + '%' : '–'); txt(el, '.ram', v.ram != null ? v.ram + '%' : '–');
          const t = Math.max(v.cpuT || 0, v.gpuT || 0); txt(el, '.tmp', t ? t + '°' : '–');
          txt(el, '.mn-media', v.media ? `${v.media.title || ''}${v.media.artist ? ' — ' + v.media.artist : ''}` : '');
        });
        return { destroy: stop };
      },
    },

    // ===================== AURORA: cristal sobre luces que se mueven =====================
    aurora: {
      name: 'Aurora', desc: 'Luces de aurora que se mueven despacio detrás de un cristal',
      color: '#6ff7c4', swatch: 'radial-gradient(circle at 20% 30%, #6ff7c488, transparent 45%), radial-gradient(circle at 80% 70%, #7a5cff88, transparent 45%), radial-gradient(circle at 60% 10%, #ff6fb155, transparent 40%), #070b18', slots: ['weather', 'music', 'focus'],
      create(el, cfg, ctx) {
        tint(el, cfg);
        const mini = (k, label) => `<div class="au-m au-${k}">${ringSVG('au-ring')}<b>–</b><small>${label}</small></div>`;
        el.innerHTML = `<div class="mk-bg"><i class="b1"></i><i class="b2"></i><i class="b3"></i></div>
          <section class="au-glass"><span class="au-hi"></span><b class="au-time">–</b><span class="au-date"></span><span class="au-media"></span></section>
          <section class="au-minis">${mini('cpu', 'CPU')}${mini('gpu', 'GPU')}${mini('ram', 'RAM')}${mini('tmp', 'TEMP')}</section>`;
        const set = (k, frac, label) => { const m = q(el, '.au-' + k); setRing(q(m, 'svg'), frac); txt(m, 'b', label); };
        const stop = feed(ctx, d => {
          const v = values(d), h = d.now.getHours();
          txt(el, '.au-hi', h < 6 ? 'Buenas noches' : h < 14 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches');
          txt(el, '.au-time', v.time); txt(el, '.au-date', v.date);
          txt(el, '.au-media', v.media ? '♪ ' + (v.media.title || '') : '');
          const t = Math.max(v.cpuT || 0, v.gpuT || 0) || null;
          set('cpu', (v.cpu || 0) / 100, v.cpu != null ? v.cpu + '%' : '–'); set('gpu', (v.gpu || 0) / 100, v.gpu != null ? v.gpu + '%' : '–');
          set('ram', (v.ram || 0) / 100, v.ram != null ? v.ram + '%' : '–'); set('tmp', t ? t / 100 : 0, t ? t + '°' : '–');
        });
        return { destroy: stop };
      },
    },

    // ===================== SAKURA: tonos pastel, acogedor =====================
    sakura: {
      name: 'Sakura', desc: 'Tonos pastel y claros, acogedor, con saludo y pétalos',
      color: '#ff7aa2', swatch: 'radial-gradient(circle at 80% 20%, #ffc2d4, transparent 50%), linear-gradient(160deg, #fff6ef, #ffe3ec)', slots: ['music', 'focus', 'prios'],
      create(el, cfg, ctx) {
        tint(el, cfg);
        const pill = (k, label) => `<div class="sk-p sk-${k}"><em>${label}</em><b>–</b><i><u></u></i></div>`;
        el.innerHTML = `<div class="mk-bg">${'<i></i>'.repeat(9)}</div>
          <section class="sk-main"><span class="sk-hi"></span><b class="sk-time">–</b><span class="sk-date"></span><span class="sk-media"></span></section>
          <section class="sk-pills">${pill('cpu', 'Procesador')}${pill('gpu', 'Gráfica')}${pill('ram', 'Memoria')}</section>`;
        const set = (k, val, label) => { const p = q(el, '.sk-' + k); txt(p, 'b', label); q(p, 'u').style.width = Math.max(0, Math.min(100, val || 0)) + '%'; };
        const stop = feed(ctx, d => {
          const v = values(d), h = d.now.getHours();
          txt(el, '.sk-hi', h < 6 ? 'A descansar 🌙' : h < 14 ? 'Buenos días ☀️' : h < 21 ? 'Buenas tardes ☕' : 'Buenas noches 🌙');
          txt(el, '.sk-time', v.time); txt(el, '.sk-date', d.now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
          txt(el, '.sk-media', v.media ? '♪ ' + (v.media.title || '') + (v.media.artist ? ' · ' + v.media.artist : '') : '');
          set('cpu', v.cpu, v.cpu != null ? v.cpu + '%' + (v.cpuT != null ? ' · ' + v.cpuT + '°' : '') : '–');
          set('gpu', v.gpu, v.gpu != null ? v.gpu + '%' + (v.gpuT != null ? ' · ' + v.gpuT + '°' : '') : '–');
          set('ram', v.ram, v.ram != null ? v.ram + '%' : '–');
        });
        return { destroy: stop };
      },
    },
  };
})();
