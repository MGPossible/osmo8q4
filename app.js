/*! app.js – Darstellung und Bedienung der Membran-Simulation.
 * Liesst ausschließlich den berechneten Zustand aus SimModel (model.js) und
 * verändert die Physik nicht. requestAnimationFrame ist nur Render-Takt:
 * die Simulation läuft in festen Schritten (h = 1/60 s) über einen Zeit-Akkumulator.
 */
'use strict';
(function () {
  const M = window.SimModel;

  /* ---------------- Visuelle Metadaten (Darstellung, keine Physik) ---------------- */
  const VIS = {
    glycerol: { farbe: '#34d399', r: 5 },
    glucose:  { farbe: '#fb923c', r: 6.5 },
    nacl:     { farbe: '#f472b6', r: 4, paar: true }
  };
  const COL = {
    bg: '#0e1a24', wand: '#46617a',
    fluessig0: 'rgba(103,212,203,0.16)', fluessig1: 'rgba(103,212,203,0.04)',
    spiegel: 'rgba(103,212,203,0.9)', wasser: 'rgba(103,212,203,0.30)',
    membranFlaeche: 'rgba(239,143,168,0.07)', kopf: '#ef8fa8', schwanz: '#e5b567',
    pfeil: '#67d4cb', titel: '#dfe9f0', sekundar: '#93a7b8', volumen: '#67d4cb',
    gold: '#efc16f'
  };
  const TANK = { x0: 46, x1: 854, y0: 64, y1: 470, mx: 450, hs: 9 };
  const H = 1 / 60;              // fester Simulationszeitschritt [s]
  const P_CROSS = 0.35;          // Darstellungsparameter: Durchgangswahrscheinlichkeit pro Kontakt

  /* ---------------- Zustand der Darstellung ---------------- */
  const ui = {
    running: true, geschw: 1,
    layers: { wasser: true, teilchen: true, pfeil: true, beschriftung: true },
    chartSub: 'glycerol',
    chart: [], markerIdx: null,
    reduced: false
  };
  const state = M.createState();

  const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  ui.reduced = mqReduce.matches;
  const onReduce = () => { ui.reduced = mqReduce.matches; };
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', onReduce);
  else if (mqReduce.addListener) mqReduce.addListener(onReduce);

  const $ = s => document.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt0 = v => v.toLocaleString('de-DE', { maximumFractionDigits: 0 });
  const fmt1 = v => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  const fmtNumField = v => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  function parseNum(raw) {
    const v = parseFloat(String(raw).replace(',', '.').trim());
    return Number.isFinite(v) ? clamp(v, 0, 300) : null;
  }

  /* ---------------- Geometrie-Hilfen (Darstellung) ---------------- */
  function surfaceY(side) { return TANK.y1 - (state.V[side] / M.P.VMAX) * (TANK.y1 - TANK.y0); }
  function sideRect(side) {
    if (!state.membran) {
      const surf = Math.min(surfaceY('L'), surfaceY('R'));
      return { xMin: TANK.x0 + 3, xMax: TANK.x1 - 3, yMin: surf + 3, yMax: TANK.y1 - 3 };
    }
    const surf = surfaceY(side);
    return {
      xMin: side === 'L' ? TANK.x0 + 3 : TANK.mx + TANK.hs + 3,
      xMax: side === 'L' ? TANK.mx - TANK.hs - 3 : TANK.x1 - 3,
      yMin: surf + 3, yMax: TANK.y1 - 3
    };
  }

  /* ---------------- Teilchen (nur Darstellung) ---------------- */
  const parts = { L: {}, R: {} };
  const water = { L: [], R: [] };
  for (const side of ['L', 'R']) { for (const s of M.SUBS) parts[side][s.id] = []; water[side] = []; }

  function spawn(side, subId) {
    const r = sideRect(side);
    const sp = subId ? 22 : 16;
    return {
      x: r.xMin + Math.random() * Math.max(1, r.xMax - r.xMin),
      y: r.yMin + Math.random() * Math.max(1, r.yMax - r.yMin),
      vx: (Math.random() * 2 - 1) * sp, vy: (Math.random() * 2 - 1) * sp, flash: 0
    };
  }
  function crossMembrane(p, from, to, subId) {
    const arr = parts[from][subId];
    const i = arr.indexOf(p);
    if (i >= 0) arr.splice(i, 1);
    const rTo = sideRect(to);
    p.x = to === 'R' ? TANK.mx + TANK.hs + 5 : TANK.mx - TANK.hs - 5;
    p.y = clamp(p.y, rTo.yMin, Math.max(rTo.yMin, rTo.yMax));
    p.vx = (to === 'R' ? 1 : -1) * Math.abs(p.vx || 15);
    p.flash = 0.7;
    parts[to][subId].push(p);
  }
  function moveParticle(p, side, subId, rect, dt, tf) {
    p.x += p.vx * dt * tf * 3;
    p.y += p.vy * dt * tf * 3;
    if (p.flash > 0) p.flash -= dt;
    if (p.x < rect.xMin) { p.x = rect.xMin; p.vx = Math.abs(p.vx); }
    else if (p.x > rect.xMax) {
      if (state.membran) {
        const sub = subId ? M.SUBS.find(s => s.id === subId) : null;
        if (sub && sub.permeabel && Math.random() < P_CROSS) { crossMembrane(p, side, side === 'L' ? 'R' : 'L', subId); return; }
      }
      p.x = rect.xMax; p.vx = -Math.abs(p.vx);
    }
    if (p.y < rect.yMin) { p.y = rect.yMin; p.vy = Math.abs(p.vy); }
    else if (p.y > rect.yMax) { p.y = rect.yMax; p.vy = -Math.abs(p.vy); }
    if (Math.random() < 0.02) { // Brownsche Richtungssprünge
      const a = Math.random() * Math.PI * 2, sp = Math.hypot(p.vx, p.vy) || 18;
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
    }
  }
  function transferWater() {
    if (Math.abs(state.Jw) < 1e-9) return;
    const from = state.Jw > 0 ? 'L' : 'R', to = state.Jw > 0 ? 'R' : 'L';
    const src = water[from];
    if (!src.length) return;
    let bi = 0, bd = Infinity;
    for (let k = 0; k < 8; k++) {
      const i = Math.floor(Math.random() * src.length);
      const d = Math.abs(src[i].x - TANK.mx);
      if (d < bd) { bd = d; bi = i; }
    }
    const p = src.splice(bi, 1)[0];
    const rTo = sideRect(to);
    p.x = to === 'R' ? TANK.mx + TANK.hs + 4 : TANK.mx - TANK.hs - 4;
    p.y = rTo.yMin + Math.random() * Math.max(1, rTo.yMax - rTo.yMin);
    p.vx = (to === 'R' ? 1 : -1) * (10 + Math.random() * 18);
    p.flash = ui.reduced ? 0 : 0.6;
    water[to].push(p);
  }
  function updateParticles(dt) {
    const rm = ui.reduced ? 0.35 : 1;
    for (const side of ['L', 'R']) {
      const rect = sideRect(side);
      for (const sub of M.SUBS) {
        const arr = parts[side][sub.id];
        const target = Math.min(Math.round(M.conc(state, side, sub.id) * 0.45), 150);
        let add = 0;
        while (arr.length < target && add < 3) { arr.push(spawn(side, sub.id)); add++; }
        if (arr.length > target) arr.splice(0, Math.min(3, arr.length - target));
        for (const p of arr) moveParticle(p, side, sub.id, rect, dt, rm);
      }
      const warr = water[side];
      const wtarget = clamp(Math.round(state.V[side]), 6, 130);
      let add = 0;
      while (warr.length < wtarget && add < 4) { warr.push(spawn(side, null)); add++; }
      if (warr.length > wtarget) warr.splice(0, Math.min(4, warr.length - wtarget));
      for (const p of warr) moveParticle(p, side, null, rect, dt, rm * 0.7);
    }
    waterAcc += Math.abs(state.Jw) * 5.5 * dt;
    while (waterAcc >= 1) { waterAcc -= 1; transferWater(); }
  }
  let waterAcc = 0;

  /* ---------------- Canvas ---------------- */
  const cv = $('#sim'), ctx = cv.getContext('2d');
  function fitCanvas(canvas, cssW, cssH) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = cssW * dpr; canvas.height = cssH * dpr;
    canvas.style.width = '100%';
    canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function drawMembrane() {
    if (!state.membran) return;
    const { mx, hs, y0, y1 } = TANK;
    ctx.fillStyle = COL.membranFlaeche;
    ctx.fillRect(mx - hs - 4, y0 - 10, (hs + 4) * 2, y1 - y0 + 10);
    ctx.strokeStyle = COL.schwanz; ctx.lineWidth = 2; ctx.fillStyle = COL.kopf;
    for (let y = y0 - 4; y <= y1; y += 11) {
      ctx.beginPath(); ctx.moveTo(mx - 5.5, y); ctx.lineTo(mx - 1.5, y + 2.5); ctx.stroke();
      ctx.beginPath(); ctx.arc(mx - 7, y, 4, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(mx + 5.5, y); ctx.lineTo(mx + 1.5, y + 2.5); ctx.stroke();
      ctx.beginPath(); ctx.arc(mx + 7, y, 4, 0, 7); ctx.fill();
    }
  }
  function drawSideParticles(side, filter) {
    if (ui.layers.wasser) {
      ctx.fillStyle = COL.wasser;
      for (const p of water[side]) {
        if (filter && !filter(p)) continue;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, 7); ctx.fill();
      }
    }
    if (!ui.layers.teilchen) return;
    for (const sub of M.SUBS) {
      const v = VIS[sub.id];
      const arr = parts[side][sub.id];
      for (const p of arr) {
        if (filter && !filter(p)) continue;
        if (p.flash > 0 && !ui.reduced) {
          ctx.globalAlpha = clamp(p.flash, 0, 1);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(p.x, p.y, v.r + 3, 0, 7); ctx.fill();
          ctx.globalAlpha = 1;
        }
        if (v.paar) {
          ctx.font = 'bold 6px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#f87171';
          ctx.beginPath(); ctx.arc(p.x - 3, p.y, 3.4, 0, 7); ctx.fill();
          ctx.fillStyle = '#a78bfa';
          ctx.beginPath(); ctx.arc(p.x + 3, p.y, 3.4, 0, 7); ctx.fill();
          ctx.fillStyle = '#0c151c';
          ctx.fillText('+', p.x - 3, p.y + 0.5);
          ctx.fillText('−', p.x + 3, p.y + 0.5);
        } else {
          ctx.fillStyle = v.farbe;
          ctx.beginPath(); ctx.arc(p.x, p.y, v.r, 0, 7); ctx.fill();
          if (sub.id === 'glucose') {
            ctx.strokeStyle = 'rgba(12,21,28,0.55)'; ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.arc(p.x, p.y, v.r - 2, 0, 7); ctx.stroke();
          }
        }
      }
    }
  }
  function drawFlowArrow() {
    if (!ui.layers.pfeil || Math.abs(state.Jw) < 0.03) return;
    const dir = state.Jw > 0 ? 1 : -1;
    const yMid = clamp((surfaceY('L') + surfaceY('R')) / 2, TANK.y0 + 30, TANK.y1 - 30);
    const len = 18 + Math.min(46, Math.abs(state.Jw) * 10);
    const x2 = TANK.mx + dir * (len / 2 + 6), x1 = TANK.mx - dir * (len / 2 + 6);
    ctx.strokeStyle = COL.pfeil; ctx.fillStyle = COL.pfeil;
    ctx.lineWidth = 2.5 + Math.min(3, Math.abs(state.Jw));
    ctx.beginPath(); ctx.moveTo(x1, yMid); ctx.lineTo(x2, yMid); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2 + dir * 8, yMid); ctx.lineTo(x2 - dir * 2, yMid - 5); ctx.lineTo(x2 - dir * 2, yMid + 5);
    ctx.closePath(); ctx.fill();
    ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.fillText('H₂O', TANK.mx, yMid - 8);
  }
  function drawLabels() {
    if (!ui.layers.beschriftung) return;
    ctx.textBaseline = 'alphabetic';
    ctx.font = '600 15px sans-serif'; ctx.fillStyle = COL.titel; ctx.textAlign = 'center';
    ctx.fillText('Kompartiment A – links', (TANK.x0 + TANK.mx) / 2, 28);
    ctx.fillText('Kompartiment B – rechts', (TANK.mx + TANK.x1) / 2, 28);
    ctx.font = '12.5px sans-serif'; ctx.fillStyle = COL.sekundaer;
    if (state.membran) {
      ctx.fillText(fmt0(M.effOsm(state, 'L')) + ' mOsm osmotisch wirksam', (TANK.x0 + TANK.mx) / 2, 46);
      ctx.fillText(fmt0(M.effOsm(state, 'R')) + ' mOsm osmotisch wirksam', (TANK.mx + TANK.x1) / 2, 46);
    } else {
      ctx.fillText('Membran entfernt – freier Diffusionsraum', (TANK.x0 + TANK.mx) / 2, 46);
      ctx.fillText('alle Stoffe mischen sich frei', (TANK.mx + TANK.x1) / 2, 46);
    }
    ctx.font = '12.5px sans-serif'; ctx.fillStyle = COL.volumen;
    const sL = surfaceY('L'), sR = surfaceY('R');
    ctx.textAlign = 'left'; ctx.fillText(fmt0(state.V.L) + ' mL', TANK.x0 + 8, sL - 6);
    ctx.textAlign = 'right'; ctx.fillText(fmt0(state.V.R) + ' mL', TANK.x1 - 8, sR - 6);
  }
  function drawAll() {
    ctx.clearRect(0, 0, 900, 520);
    ctx.fillStyle = COL.bg;
    ctx.fillRect(TANK.x0, TANK.y0, TANK.x1 - TANK.x0, TANK.y1 - TANK.y0);
    for (const side of ['L', 'R']) {
      const surf = surfaceY(side);
      const x = state.membran ? (side === 'L' ? TANK.x0 : TANK.mx + TANK.hs) : (side === 'L' ? TANK.x0 : TANK.mx);
      const w = state.membran ? (side === 'L' ? TANK.mx - TANK.hs - TANK.x0 : TANK.x1 - (TANK.mx + TANK.hs)) : (side === 'L' ? TANK.mx - TANK.x0 : TANK.x1 - TANK.mx);
      const g = ctx.createLinearGradient(0, surf, 0, TANK.y1);
      g.addColorStop(0, COL.fluessig0); g.addColorStop(1, COL.fluessig1);
      ctx.fillStyle = g;
      ctx.fillRect(x, surf, w, TANK.y1 - surf);
      ctx.strokeStyle = COL.spiegel; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, surf); ctx.lineTo(x + w, surf); ctx.stroke();
    }
    drawMembrane();
    for (const side of ['L', 'R']) {
      const surf = surfaceY(side);
      const x = state.membran ? (side === 'L' ? TANK.x0 : TANK.mx + TANK.hs) : (side === 'L' ? TANK.x0 : TANK.mx);
      const w = state.membran ? (side === 'L' ? TANK.mx - TANK.hs - TANK.x0 : TANK.x1 - (TANK.mx + TANK.hs)) : (side === 'L' ? TANK.mx - TANK.x0 : TANK.x1 - TANK.mx);
      ctx.save();
      ctx.beginPath(); ctx.rect(x, surf, w, TANK.y1 - surf); ctx.clip();
      const srcs = state.membran ? [side] : ['L', 'R'];
      const inLiquid = p => p.x >= x && p.x <= x + w && p.y >= surf;
      for (const src of srcs) drawSideParticles(src, state.membran ? null : inLiquid);
      ctx.restore();
    }
    ctx.strokeStyle = COL.wand; ctx.lineWidth = 3;
    ctx.strokeRect(TANK.x0, TANK.y0, TANK.x1 - TANK.x0, TANK.y1 - TANK.y0);
    drawFlowArrow();
    drawLabels();
  }

  /* ---------------- Diagramm (SVG) ---------------- */
  const svg = $('#chart');
  const NS = 'http://www.w3.org/2000/svg';
  const CH = { W: 900, H: 320, l: 56, r: 16, t: 18, b: 30 };
  function el(name, attrs, parent) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function chartSeries() {
    if (ui.chartSub === 'dv') {
      return [
        { label: 'Volumen links', color: '#67d4cb', dash: '', get: d => d.vL },
        { label: 'Volumen rechts', color: '#efc16f', dash: '6 4', get: d => d.vR }
      ];
    }
    const c = { glycerol: '#34d399', glucose: '#fb923c', nacl: '#f472b6' }[ui.chartSub];
    return [
      { label: 'links', color: c, dash: '', get: d => d.c[ui.chartSub][0] },
      { label: 'rechts', color: c, dash: '6 4', get: d => d.c[ui.chartSub][1] }
    ];
  }
  function drawChartSVG() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const data = ui.chart;
    el('rect', { x: 0, y: 0, width: CH.W, height: CH.H, fill: COL.bg, rx: 8 }, svg);
    if (data.length < 2) {
      const t = el('text', { x: CH.W / 2, y: CH.H / 2, 'text-anchor': 'middle', fill: COL.sekundaer, 'font-size': 13 }, svg);
      t.textContent = 'Sammle Daten – die Kurve erscheint gleich …';
      return;
    }
    const series = chartSeries();
    const t1 = data[data.length - 1].t, t0 = Math.max(0, t1 - 60), span = Math.max(1, t1 - t0);
    let ymax = 10;
    for (const d of data) { if (d.t < t0) continue; for (const s of series) ymax = Math.max(ymax, s.get(d)); }
    ymax *= 1.15;
    const X = t => CH.l + (t - t0) / span * (CH.W - CH.l - CH.r);
    const Y = v => CH.H - CH.b - (v / ymax) * (CH.H - CH.t - CH.b);
    const gGrid = el('g', {}, svg), gAxis = el('g', {}, svg), gSer = el('g', {}, svg);
    for (let i = 0; i <= 4; i++) {
      const v = ymax * i / 4, y = Y(v);
      el('line', { x1: CH.l, y1: y, x2: CH.W - CH.r, y2: y, stroke: '#1d3242', 'stroke-width': 1 }, gGrid);
      const lt = el('text', { x: CH.l - 6, y: y + 4, 'text-anchor': 'end' }, gGrid);
      lt.textContent = fmt0(v);
    }
    for (let t = Math.ceil(t0 / 10) * 10; t <= t1; t += 10) {
      const x = X(t);
      el('line', { x1: x, y1: CH.H - CH.b, x2: x, y2: CH.H - CH.b + 4, stroke: '#1d3242' }, gAxis);
      const lt = el('text', { x: x, y: CH.H - CH.b + 16, 'text-anchor': 'middle' }, gAxis);
      lt.textContent = t.toFixed(0) + ' s';
    }
    const yt = el('text', { x: 14, y: CH.H / 2, 'text-anchor': 'middle', transform: `rotate(-90 14 ${CH.H / 2})`, fill: COL.sekundaer }, gAxis);
    yt.textContent = ui.chartSub === 'dv' ? 'Volumen (mL)' : 'Konzentration (mM)';
    for (const s of series) {
      let pts = '';
      for (const d of data) { if (d.t < t0) continue; pts += X(d.t).toFixed(1) + ',' + Y(s.get(d)).toFixed(1) + ' '; }
      el('polyline', { points: pts.trim(), fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-dasharray': s.dash || 'none' }, gSer);
    }
    // Legende
    let lx = CH.l + 8;
    for (const s of series) {
      el('line', { x1: lx, y1: CH.t + 2, x2: lx + 18, y2: CH.t + 2, stroke: s.color, 'stroke-width': 2, 'stroke-dasharray': s.dash || 'none' }, svg);
      const lt = el('text', { x: lx + 22, y: CH.t + 6, fill: '#c6d4de' }, svg);
      lt.textContent = s.label;
      lx += 22 + s.label.length * 7 + 14;
    }
    // Marker (Maus/Touch/Tastatur)
    if (ui.markerIdx !== null && ui.markerIdx >= 0 && ui.markerIdx < data.length) {
      const d = data[ui.markerIdx];
      if (d.t >= t0) {
        const x = X(d.t);
        el('line', { x1: x, y1: CH.t, x2: x, y2: CH.H - CH.b, stroke: COL.gold, 'stroke-width': 1.5 }, svg);
        for (const s of series) {
          el('circle', { cx: x, cy: Y(s.get(d)), r: 4, fill: COL.gold, stroke: COL.bg, 'stroke-width': 1.5 }, svg);
        }
        const unit = ui.chartSub === 'dv' ? 'mL' : 'mM';
        const txt = el('text', { x: clamp(x + 8, CH.l, CH.W - 260), y: CH.t + 16, fill: COL.gold }, svg);
        txt.textContent = 't = ' + fmt1(d.t) + ' s · links ' + fmt0(series[0].get(d)) + ' ' + unit +
          ' · rechts ' + fmt0(series[1].get(d)) + ' ' + unit;
      }
    }
  }
  function setMarkerFromClient(clientX) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width || ui.chart.length < 2) return;
    const xv = (clientX - rect.left) / rect.width * CH.W;
    const t1 = ui.chart[ui.chart.length - 1].t, t0 = Math.max(0, t1 - 60);
    const target = t0 + (xv - CH.l) / (CH.W - CH.l - CH.r) * Math.max(1, t1 - t0);
    let best = 0, bd = Infinity;
    for (let i = 0; i < ui.chart.length; i++) {
      const d = Math.abs(ui.chart[i].t - target);
      if (d < bd) { bd = d; best = i; }
    }
    ui.markerIdx = best;
    drawChartSVG();
  }
  svg.addEventListener('pointermove', e => setMarkerFromClient(e.clientX));
  svg.addEventListener('pointerdown', e => setMarkerFromClient(e.clientX));
  svg.addEventListener('keydown', e => {
    if (!ui.chart.length) return;
    const stepIdx = e.shiftKey ? 10 : 1;
    let i = ui.markerIdx === null ? ui.chart.length - 1 : ui.markerIdx;
    if (e.key === 'ArrowRight') i += stepIdx;
    else if (e.key === 'ArrowLeft') i -= stepIdx;
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = ui.chart.length - 1;
    else return;
    e.preventDefault();
    ui.markerIdx = clamp(i, 0, ui.chart.length - 1);
    drawChartSVG();
  });

  /* ---------------- Messwerte, Pills, Chips, Feedback ---------------- */
  function updateReadout() {
    let html = '';
    for (const sub of M.SUBS) {
      const v = VIS[sub.id];
      html += '<tr><td><span class="dot' + (v.paar ? ' pair' : '') + '" style="background:' +
        (v.paar ? '' : v.farbe) + '"></span> ' + sub.name +
        (sub.id === 'nacl' ? ' <span class="unit">→ Na⁺ + Cl⁻</span>' : '') +
        '</td><td class="num">' + fmt0(M.conc(state, 'L', sub.id)) + ' mM</td>' +
        '<td class="num">' + fmt0(M.conc(state, 'R', sub.id)) + ' mM</td>' +
        '<td>' + (sub.permeabel ? 'ja' : 'nein') + '</td></tr>';
    }
    html += '<tr class="sum"><td>Osmotischer Druck π (van ’t Hoff)</td><td class="num">' +
      fmt0(M.osmoticPa(state, 'L') / 1000) + ' kPa</td><td class="num">' +
      fmt0(M.osmoticPa(state, 'R') / 1000) + ' kPa</td><td></td></tr>';
    html += '<tr class="sum"><td>Effektive Osmolarität</td><td class="num">' +
      fmt0(M.effOsm(state, 'L')) + ' mM</td><td class="num">' + fmt0(M.effOsm(state, 'R')) + ' mM</td><td></td></tr>';
    html += '<tr class="sum"><td>Volumen</td><td class="num">' + fmt0(state.V.L) + ' mL</td><td class="num">' +
      fmt0(state.V.R) + ' mL</td><td></td></tr>';
    $('#readout-body').innerHTML = html;

    const eL = M.effOsm(state, 'L'), eR = M.effOsm(state, 'R');
    let ton;
    if (!state.membran) ton = 'Membran entfernt: keine semipermeable Barriere, keine Osmose – alle Stoffe mischen sich frei.';
    else if (Math.abs(eL - eR) < 3) ton = 'Beide Seiten sind zueinander isotonisch wirksam (gleiche osmotisch wirksame Teilchenkonzentration).';
    else {
      const hi = eL > eR ? 'Links' : 'Rechts', lo = eL > eR ? 'rechts' : 'links';
      if (Math.abs(state.Jw) > 0.05) ton = hi + ' ist hypertonic zu ' + lo + ' – Wasser fließt netto dorthin.';
      else ton = hi + ' ist hypertonic zu ' + lo + ', aber der höhere Wasserstand (hydrostatischer Druck) gleicht den osmotischen Sog gerade aus – Gleichgewicht.';
    }
    $('#tonicity').textContent = ton;
  }
  function updatePills() {
    const run = $('#pill-run');
    run.textContent = ui.running ? '▶ Läuft' : '⏸ Pausiert';
    run.classList.toggle('run', ui.running);
    $('#pill-membran').textContent = state.membran ? 'Membran eingesetzt' : 'Membran entfernt';
    const hold = state.hold.L || state.hold.R;
    const ph = $('#pill-hold');
    ph.hidden = !hold;
    if (hold) ph.textContent = (state.hold.L && state.hold.R ? 'Beide Seiten' : (state.hold.L ? 'Linke Seite' : 'Rechte Seite')) + ' auf 0 gesperrt';
    $('#pill-gleich').hidden = !M.atEquilibrium(state);
  }
  function updateChips() {
    const gL = M.conc(state, 'L', 'glycerol'), gR = M.conc(state, 'R', 'glycerol');
    const chips = ['⏱ ' + fmt1(state.t) + ' s', '🌡 ' + state.tempC + ' °C'];
    if (Math.abs(state.Jw) > 0.03)
      chips.push('💧 H₂O: ' + (state.Jw > 0 ? 'links → rechts' : 'rechts → links') + ' · ' + fmt1(Math.abs(state.Jw)) + ' mL/s');
    else chips.push('💧 kein H₂O-Nettofluss');
    if (Math.abs(gL - gR) > 2) chips.push('🟢 Glycerin-Gefälle ' + fmt0(Math.abs(gL - gR)) + ' mM');
    else chips.push('🟢 Glycerin im Gleichgewicht');
    if (M.atEquilibrium(state)) chips.push('<span class="chip ok">⚖ Gleichgewicht</span>');
    $('#chips').innerHTML = chips.map(c => '<span class="chip">' + c + '</span>').join('');
  }
  function updateFeedback() {
    let txt;
    const maxGrad = id => Math.abs(M.conc(state, 'L', id) - M.conc(state, 'R', id));
    if (!state.membran) {
      if (Math.abs(state.Jw) > 0.05) {
        txt = 'Ohne Membran sind die Kompartimente verbunden: Die Wasserstände nivellieren sich, bis beide gleich hoch sind.';
      } else {
        let top = M.SUBS[0];
        for (const s of M.SUBS) if (maxGrad(s.id) > maxGrad(top.id)) top = s;
        if (maxGrad(top.id) > 4) {
          txt = 'Diffusion im freien Raum: ' + top.name + ' wandert von ' +
            (M.conc(state, 'L', top.id) > M.conc(state, 'R', top.id) ? 'links' : 'rechts') +
            ' zur Angleichung (' + fmt0(M.conc(state, 'L', top.id)) + ' mM vs. ' + fmt0(M.conc(state, 'R', top.id)) +
            ' mM), bis alles gleichmäßig verteilt ist.';
        } else {
          txt = 'Gleichgewicht im freien Raum: Alles gleichmäßig verteilt – die Teilchen bewegen sich weiter zufällig (Brownsche Molekularbewegung).';
        }
      }
    } else if (Math.abs(state.Jw) > 0.05) {
      const to = state.Jw > 0 ? 'rechts' : 'links';
      const cHi = state.Jw > 0 ? M.osmoticPa(state, 'R') : M.osmoticPa(state, 'L');
      const cLo = state.Jw > 0 ? M.osmoticPa(state, 'L') : M.osmoticPa(state, 'R');
      txt = 'Osmose: Wasser fließt von ' + (state.Jw > 0 ? 'links' : 'rechts') + ' nach ' + to +
        ', weil dort mehr osmotisch wirksam gelöste Teilchen sind (π = ' + fmt0(cHi / 1000) + ' kPa vs. ' +
        fmt0(cLo / 1000) + ' kPa). Der Wasserstand passt sich an.';
    } else if (Math.abs(M.conc(state, 'L', 'glycerol') - M.conc(state, 'R', 'glycerol')) > 4) {
      txt = 'Diffusion: Glycerin wandert von ' + (M.conc(state, 'L', 'glycerol') > M.conc(state, 'R', 'glycerol') ? 'links' : 'rechts') +
        ' zur Angleichung (' + fmt0(M.conc(state, 'L', 'glycerol')) + ' mM vs. ' + fmt0(M.conc(state, 'R', 'glycerol')) +
        ' mM). Glycerin ist permeabel (σ = 0) und baut daher keinen dauerhaften osmotischen Gradienten auf.' +
        (state.hold.L || state.hold.R ? ' Eine per Regler auf 0 gestellte Seite bleibt davon leer (Senken-Regel).' : '');
    } else if (M.atEquilibrium(state)) {
      txt = 'Gleichgewicht: Keine Nettoflüsse mehr. Die Teilchen bewegen sich weiter zufällig (Brownsche Molekularbewegung) – ein dynamisches Gleichgewicht.';
    } else {
      txt = 'Das System stellt sich ein – beobachte Teilchen, Spiegel und Messwerte.';
    }
    $('#feedback').textContent = txt;
  }

  /* ---------------- Steuerung ---------------- */
  const PRESETS = {
    gly:  { glycerol: [200, 0], glucose: [0, 0], nacl: [0, 0] },
    ose:  { glycerol: [0, 0], glucose: [0, 250], nacl: [0, 0] },
    salz: { glycerol: [0, 0], glucose: [0, 0], nacl: [150, 0] },
    iso:  { glycerol: [0, 0], glucose: [150, 150], nacl: [0, 0] },
    mix:  { glycerol: [150, 0], glucose: [0, 200], nacl: [0, 50] },
    zero: { glycerol: [0, 0], glucose: [0, 0], nacl: [0, 0] }
  };
  function concFromUI(side) {
    const o = {};
    for (const s of M.SUBS) o[s.id] = +$('#sl-' + s.id + '-' + side).value;
    return o;
  }
  function fullReset() {
    M.resetTo(state, concFromUI('L'), concFromUI('R'), state.membran);
    for (const side of ['L', 'R']) {
      for (const s of M.SUBS) parts[side][s.id] = [];
      water[side] = [];
    }
    ui.chart = []; ui.markerIdx = null; waterAcc = 0;
    drawChartSVG();
  }
  function setSideValue(subId, side, v) {
    $('#sl-' + subId + '-' + side).value = v;
    $('#nf-' + subId + '-' + side).value = fmtNumField(v);
    $('#out-' + subId + '-' + side).textContent = fmtNumField(v) + ' mM';
    M.setConc(state, side, subId, v);
  }
  document.querySelectorAll('input[type=range][data-sub]').forEach(sl => {
    sl.addEventListener('input', () => {
      const sub = sl.dataset.sub, side = sl.dataset.side, v = +sl.value;
      $('#nf-' + sub + '-' + side).value = fmtNumField(v);
      $('#out-' + sub + '-' + side).textContent = fmtNumField(v) + ' mM';
      M.setConc(state, side, sub, v);
    });
  });
  document.querySelectorAll('input.numfield[data-sub]').forEach(nf => {
    nf.addEventListener('input', () => {
      const v = parseNum(nf.value);
      if (v === null) return;
      const sub = nf.dataset.sub, side = nf.dataset.side;
      $('#sl-' + sub + '-' + side).value = v;
      $('#out-' + sub + '-' + side).textContent = fmtNumField(v) + ' mM';
      M.setConc(state, side, sub, v);
    });
    nf.addEventListener('blur', () => {
      const v = parseNum(nf.value);
      nf.value = v === null ? '0' : fmtNumField(v);
    });
  });
  document.querySelectorAll('[data-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = PRESETS[btn.dataset.preset];
      for (const s of M.SUBS) for (const side of ['L', 'R']) setSideValue(s.id, side, p[s.id][side === 'L' ? 0 : 1]);
      fullReset();
    });
  });
  const btnPlay = $('#btn-play');
  function togglePlay() {
    ui.running = !ui.running;
    btnPlay.textContent = ui.running ? '⏸ Pause' : '▶ Weiter';
    btnPlay.setAttribute('aria-pressed', String(!ui.running));
    updatePills();
  }
  btnPlay.addEventListener('click', togglePlay);
  $('#btn-reset').addEventListener('click', fullReset);
  $('#btn-reset-top').addEventListener('click', fullReset);
  document.querySelectorAll('[data-speed]').forEach(b => {
    b.addEventListener('click', () => {
      ui.geschw = +b.dataset.speed;
      document.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('active', x === b));
    });
  });
  document.querySelectorAll('[data-csub]').forEach(b => {
    b.addEventListener('click', () => {
      ui.chartSub = b.dataset.csub;
      document.querySelectorAll('[data-csub]').forEach(x => x.classList.toggle('active', x === b));
      drawChartSVG();
    });
  });
  const slTemp = $('#sl-temp');
  slTemp.addEventListener('input', () => {
    state.tempC = +slTemp.value;
    $('#out-temp').textContent = state.tempC + ' °C';
  });
  const chkMembran = $('#chk-membran');
  function setMembranText() { $('#out-membran').textContent = state.membran ? 'eingesetzt' : 'entfernt'; }
  chkMembran.addEventListener('change', () => { state.membran = chkMembran.checked; setMembranText(); updatePills(); });
  document.querySelectorAll('input[data-layer]').forEach(cb => {
    cb.addEventListener('change', () => { ui.layers[cb.dataset.layer] = cb.checked; });
  });
  window.addEventListener('keydown', e => {
    if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) {
      e.preventDefault(); togglePlay();
    }
  });

  /* ---------------- Hauptschleife (fester Zeitschritt + Akkumulator) ---------------- */
  let lastTs = performance.now(), acc = 0, uiAcc = 0, sampleAcc = 0;
  function pushSample() {
    const c = {};
    for (const s of M.SUBS) c[s.id] = [M.conc(state, 'L', s.id), M.conc(state, 'R', s.id)];
    ui.chart.push({ t: state.t, c, vL: state.V.L, vR: state.V.R });
    if (ui.chart.length > 520) ui.chart.shift();
    if (ui.markerIdx !== null && ui.markerIdx > ui.chart.length - 1) ui.markerIdx = ui.chart.length - 1;
  }
  function frame(now) {
    const dtReal = Math.min(0.1, (now - lastTs) / 1000) || 0;
    lastTs = now;
    let simDt = 0;
    if (ui.running) {
      acc += dtReal * ui.geschw;
      let it = 0;
      while (acc >= H && it < 12) { M.step(state, H); acc -= H; it++; simDt += H; }
      if (it >= 12) acc = 0; // Tab-Wechsel: aufgelaufene Zeit verwerfen
      sampleAcc += simDt;
      if (sampleAcc >= 0.25) { sampleAcc = 0; pushSample(); }
    }
    updateParticles(simDt);
    drawAll();
    drawChartSVG();
    uiAcc += dtReal;
    if (uiAcc > 0.2) { uiAcc = 0; updateReadout(); updateChips(); updateFeedback(); updatePills(); }
    requestAnimationFrame(frame);
  }

  /* ---------------- Start ---------------- */
  function init() {
    fitCanvas(cv, 900, 520);
    window.addEventListener('resize', () => fitCanvas(cv, 900, 520));
    setMembranText();
    fullReset();
    updateReadout(); updateChips(); updateFeedback(); updatePills();
    requestAnimationFrame(frame);
  }
  init();
})();