import type { FrameInfo } from './CanvasStage';
import type { MembranEngine } from '../simulation/engine';
import { BOX_H, BOX_W, MEMBRANE_X } from '../simulation/engine';
import { PARTICLE_SPECIES } from '../simulation/particles';
import { formatNumber } from './format';

/** Liefert true, wenn neu gezeichnet werden muss (Daten geändert oder Größe geändert). Spart Akku bei Pause. */
export function createDirtyGuard() {
  let revision = -1;
  let width = 0;
  let height = 0;
  return (f: FrameInfo, currentRevision: number): boolean => {
    const dirty = currentRevision !== revision || f.width !== width || f.height !== height;
    revision = currentRevision;
    width = f.width;
    height = f.height;
    return dirty;
  };
}

/** Auswahl der Kurve im Zeitverlauf-Diagramm. */
export type ChartKey = 'gly' | 'glu' | 'salt' | 'vol';

/** Farben der Teilchen sorten – ausschließlich aus den Design-Token gelesen (theme.ts). */
export function speciesColors(theme: FrameInfo['theme']): string[] {
  return [theme.blue, theme.lime, theme.gold, theme.coral, theme.violet];
}

/**
 * Bühne: Tank mit zwei Kompartimenten, Flüssigkeitsspiegel nach Volumen, Phospholipid-Doppelschicht
 * als Membran, kollidierende Teilchenpunkte und Pfeil für den Wassernetzfluss.
 */
export function drawMembraneScene(f: FrameInfo, engine: MembranEngine): void {
  const { ctx, width: w, height: h, theme } = f;
  ctx.clearRect(0, 0, w, h); // Hintergrund kommt aus dem CSS der Bühne

  const sx = w / BOX_W;
  const sy = h / BOX_H;
  const colors = speciesColors(theme);
  const st = engine.state;
  const surfL = (600 - (Math.min(st.V[0], 180) / 180) * 510) * sy;
  const surfR = (600 - (Math.min(st.V[1], 180) / 180) * 510) * sy;
  const floor = 600 * sy;

  // Flüssigkeit und Spiegel
  ctx.fillStyle = theme.teal;
  ctx.globalAlpha = 0.07;
  ctx.fillRect(10, surfL, w / 2 - 10, floor - surfL);
  ctx.fillRect(w / 2, surfR, w / 2 - 10, floor - surfR);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = theme.teal;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(10, surfL);
  ctx.lineTo(w / 2 - 6, surfL);
  ctx.moveTo(w / 2 + 6, surfR);
  ctx.lineTo(w - 10, surfR);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Tankwand (Boden und Seiten)
  ctx.strokeStyle = theme.lineStrong;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(10, 14);
  ctx.lineTo(10, floor);
  ctx.lineTo(w - 10, floor);
  ctx.lineTo(w - 10, 14);
  ctx.stroke();

  // Membran: Phospholipid-Doppelschicht (Köpfchen + Schwänze)
  const mx = MEMBRANE_X * sx;
  const memTop = 20;
  if (st.membran) {
    ctx.strokeStyle = theme.gold;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx - 3.5 * sx, memTop);
    ctx.lineTo(mx - 3.5 * sx, floor);
    ctx.moveTo(mx + 3.5 * sx, memTop);
    ctx.lineTo(mx + 3.5 * sx, floor);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.coral;
    for (let y = memTop + 3; y < floor - 2; y += 7) {
      ctx.beginPath();
      ctx.arc(mx - 3.5 * sx, y, 1.8 * sx, 0, Math.PI * 2);
      ctx.arc(mx + 3.5 * sx, y, 1.8 * sx, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    //-offene Membran: nur eine feine Linie als Erinnerung, keine Barriere
    ctx.strokeStyle = theme.line;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(mx, memTop);
    ctx.lineTo(mx, floor);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Teilchenpunkte
  const p = engine.particles;
  for (let i = 0; i < p.count; i++) {
    const sp = p.species[i];
    ctx.fillStyle = colors[sp];
    ctx.globalAlpha = sp === 0 ? 0.5 : 0.95;
    ctx.beginPath();
    ctx.arc(p.x[i] * sx, p.y[i] * sy, Math.max(1.5, PARTICLE_SPECIES[sp].radius * sx * 0.85), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Pfeil für den Wassernettofluss
  if (Math.abs(st.Jv) > 1e-7) {
    const dir = st.Jv > 0 ? 1 : -1;
    const cy = (surfL + surfR) / 2 - 26 * sy;
    ctx.strokeStyle = theme.teal;
    ctx.fillStyle = theme.teal;
    ctx.lineWidth = 2.5;
    const x0 = mx - dir * 34 * sx;
    const x1 = mx + dir * 34 * sx;
    ctx.beginPath();
    ctx.moveTo(x0, cy);
    ctx.lineTo(x1, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x1 + dir * 8 * sx, cy);
    ctx.lineTo(x1, cy - 5 * sx);
    ctx.lineTo(x1, cy + 5 * sx);
    ctx.closePath();
    ctx.fill();
  }

  // Beschriftung: Kompartimente und Volumina
  ctx.fillStyle = theme.muted;
  ctx.font = `12px ${theme.fontMono}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText('links', 16, 18);
  ctx.textAlign = 'right';
  ctx.fillText('rechts', w - 16, 18);
  ctx.textAlign = 'center';
  ctx.fillText(`${formatNumber(st.V[0], 0)} mL`, w * 0.25, floor - 20 * sy);
  ctx.fillText(`${formatNumber(st.V[1], 0)} mL`, w * 0.75, floor - 20 * sy);
  ctx.textAlign = 'left';
  ctx.fillText(st.membran ? 'Membran (semipermeabel)' : 'Membran entfernt', 16, floor + 8 > h - 14 ? h - 16 : floor + 8);
}

// Puffer für das Diagramm (keine Allokation pro Frame)
const CAP = 900;
const bufT = new Float64Array(CAP);
const bufL = new Float64Array(CAP);
const bufR = new Float64Array(CAP);

/** Zeitverlauf der gewählten Größe: links durchgezogen, rechts gestrichelt; goldener Marker per Maus/Taste. */
export function drawChart(f: FrameInfo, engine: MembranEngine, key: ChartKey, markerT: number | null): void {
  const { ctx, width: w, height: h, theme } = f;
  ctx.clearRect(0, 0, w, h);

  const padL = 56;
  const padR = 14;
  const padT = 26;
  const padB = 30;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  if (pw < 40 || ph < 40) return;

  // Samples sammeln
  let n = 0;
  let maxVal = key === 'vol' ? 180 : 20;
  engine.forEachSample((s) => {
    if (n >= CAP) return;
    bufT[n] = s.t;
    if (key === 'vol') {
      bufL[n] = s.v[0];
      bufR[n] = s.v[1];
    } else {
      const idx = key === 'gly' ? 0 : key === 'glu' ? 1 : 2; // gly, glu, na (Salz = Na⁺-Konzentration)
      bufL[n] = s.c[idx];
      bufR[n] = s.c[idx + 4];
    }
    maxVal = Math.max(maxVal, bufL[n], bufR[n]);
    n++;
  });
  if (n === 0) return;
  maxVal *= 1.15;

  // Scrollendes Zeitfenster: die Kurve füllt immer die volle Breite (kein Auslaufen nach dem Puffer-Wrap)
  const win = engine.windowSeconds;
  const tEnd = Math.max(bufT[n - 1], win * 0.25);
  const tStart = Math.max(0, tEnd - win);
  const X = (t: number) => padL + ((t - tStart) / Math.max(1e-6, tEnd - tStart)) * pw;
  const Y = (v: number) => padT + (1 - v / maxVal) * ph;

  // Raster
  ctx.font = `12px ${theme.fontMono}`;
  ctx.fillStyle = theme.muted;
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const v = (maxVal * i) / 4;
    ctx.beginPath();
    ctx.moveTo(padL, Y(v));
    ctx.lineTo(padL + pw, Y(v));
    ctx.stroke();
    ctx.fillText(formatNumber(v, key === 'vol' ? 0 : 0), padL - 8, Y(v));
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const tStep = tEnd - tStart > 120 ? 30 : tEnd - tStart > 60 ? 15 : 10;
  for (let t = Math.ceil(tStart / tStep) * tStep; t <= tEnd; t += tStep) {
    ctx.fillText(formatNumber(t, 0), X(t), padT + ph + 8);
  }
  ctx.textAlign = 'left';
  ctx.fillText(key === 'vol' ? 'V in mL' : 'c in mM', 6, 2);
  ctx.textAlign = 'right';
  ctx.fillText('t in s', w - padR, 2);

  ctx.save();
  ctx.beginPath();
  ctx.rect(padL, padT, pw, ph);
  ctx.clip();

  const color = key === 'gly' ? theme.lime : key === 'glu' ? theme.gold : key === 'salt' ? theme.coral : theme.blue;

  // links: durchgezogen
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(X(bufT[0]), Y(bufL[0]));
  for (let i = 1; i < n; i++) ctx.lineTo(X(bufT[i]), Y(bufL[i]));
  ctx.stroke();
  // rechts: gestrichelt
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  ctx.moveTo(X(bufT[0]), Y(bufR[0]));
  for (let i = 1; i < n; i++) ctx.lineTo(X(bufT[i]), Y(bufR[i]));
  ctx.stroke();
  ctx.setLineDash([]);

  // Marker
  if (markerT !== null && Number.isFinite(markerT)) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.abs(bufT[i] - markerT);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const xm = X(bufT[best]);
    ctx.strokeStyle = theme.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(xm, padT);
    ctx.lineTo(xm, padT + ph);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(xm, Y(bufL[best]), 4, 0, Math.PI * 2);
    ctx.arc(xm, Y(bufR[best]), 4, 0, Math.PI * 2);
    ctx.fill();
    const unit = key === 'vol' ? 'mL' : 'mM';
    const label = `t = ${formatNumber(bufT[best], 1)} s · links ${formatNumber(bufL[best], 0)} ${unit} · rechts ${formatNumber(bufR[best], 0)} ${unit}`;
    ctx.font = `12px ${theme.fontMono}`;
    const tw = ctx.measureText(label).width + 16;
    const bx = Math.min(Math.max(padL, xm - tw / 2), padL + pw - tw);
    ctx.fillStyle = theme.surface;
    ctx.fillRect(bx, padT + 4, tw, 22);
    ctx.strokeStyle = theme.lineStrong;
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, padT + 4, tw, 22);
    ctx.fillStyle = theme.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 8, padT + 15);
  } else if (n < 2) {
    ctx.fillStyle = theme.muted;
    ctx.font = `12px ${theme.fontBody}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Kurve mit Maus/Touch antippen oder Pfeiltasten ← → nutzen, um Werte zu lesen', padL + pw / 2, padT + ph / 2);
  }
  ctx.restore();
}