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
  };
})();
