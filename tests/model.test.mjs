/* tests/model.test.mjs – fachliche Modelltests (node:test, keine Abhängigkeiten).
 * Ausführen: node --test tests/   (oder: node tests/model.test.mjs)
 * Die Erwartungen leiten sich aus dem Modellwissen ab (Erhaltung, Richtungen,
 * van 't Hoff, Stokes-Einstein, Schrittweiten-Unabhängigkeit, Randfälle).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import model from '../model.js';

const { createState, setConc, step, conc, effOsm, osmoticPa, resetTo, diffusionFactor, SUBS, P } = model;
const IDS = SUBS.map(s => s.id);

const totalN = (s, id) => s.n.L[id] + s.n.R[id];
const totalV = s => s.V.L + s.V.R;
const runFor = (s, seconds, h = 1 / 60) => { for (let t = 0; t < seconds; t += h) step(s, h); };

test('Nullsystem bleibt null (Referenzfall)', () => {
  const s = createState();
  runFor(s, 60);
  for (const id of IDS) {
    assert.equal(conc(s, 'L', id), 0);
    assert.equal(conc(s, 'R', id), 0);
  }
  assert.equal(s.V.L, P.V0);
  assert.equal(s.V.R, P.V0);
  assert.equal(s.Jw, 0);
});

test('Glycerin gleicht sich aus und erhält die Stoffmenge', () => {
  const s = createState();
  setConc(s, 'L', 'glycerol', 200);
  const n0 = totalN(s, 'glycerol');
  runFor(s, 120);
  assert.ok(Math.abs(conc(s, 'L', 'glycerol') - 100) < 0.5, 'links ≈ 100 mM');
  assert.ok(Math.abs(conc(s, 'R', 'glycerol') - 100) < 0.5, 'rechts ≈ 100 mM');
  assert.ok(Math.abs(totalN(s, 'glycerol') - n0) < 1e-9, 'Stoffmenge erhalten');
  assert.ok(model.atEquilibrium(s, 0.02, 1.0), 'Gleichgewicht erkannt');
});

test('Auf 0gesetzte Glycerin-Seite bleibt leer (Senken-Regel)', () => {
  const s = createState();
  setConc(s, 'L', 'glycerol', 200);
  runFor(s, 20);
  setConc(s, 'L', 'glycerol', 0);
  runFor(s, 60);
  assert.equal(conc(s, 'L', 'glycerol'), 0, 'linke Seite bleibt 0 mM');
  assert.ok(conc(s, 'R', 'glycerol') > 0, 'rechte Seite behält Glycerin');
});

test('Osmose-Richtung und Volumenerhaltung (Glucose rechts)', () => {
  const s = createState();
  setConc(s, 'R', 'glucose', 250);
  const v0 = totalV(s);
  runFor(s, 10);
  const jw10 = s.Jw;
  runFor(s, 20);
  const jw30 = s.Jw;
  assert.ok(s.V.R > s.V.L, 'Wasser fließt zur Zuckerseite');
  assert.ok(jw30 < jw10, 'Fluss klingt zum Gleichgewicht ab');
  assert.ok(Math.abs(totalV(s) - v0) < 1e-9, 'Gesamtvolumen erhalten');
  runFor(s, 300);
  assert.ok(model.atEquilibrium(s, 0.05, 1.0), 'Gleichgewicht nach 5 Minuten');
});

test('Isotonisch: kein Wasser-Nettofluss', () => {
  const s = createState();
  setConc(s, 'L', 'glucose', 150);
  setConc(s, 'R', 'glucose', 150);
  const vl = s.V.L;
  runFor(s, 10);
  assert.ok(Math.abs(s.V.L - vl) < 1e-6, 'Volumen unverändert');
  assert.ok(Math.abs(s.Jw) < 1e-6, 'kein Fluss');
});

test('NaCl zählt doppelt (Dissoziation, van ' + "'" + 't Hoff)', () => {
  const s = createState();
  setConc(s, 'L', 'nacl', 150);
  assert.equal(effOsm(s, 'L'), 300, '150 mM NaCl = 300 mM Teilchen');
  const expected = 300 * model.R_GAS * (22 + 273.15);
  assert.ok(Math.abs(osmoticPa(s, 'L') - expected) < 1, 'π = c·R·T');
});

test('Gleiche mM Salz wirkt stärker als gleicher mM Zucker', () => {
  const a = createState(); setConc(a, 'L', 'nacl', 150);
  const b = createState(); setConc(b, 'L', 'glucose', 150);
  assert.ok(osmoticPa(a, 'L') > 1.9 * osmoticPa(b, 'L'), 'i = 2 für NaCl');
});

test('Temperatur: höher bedeutet schneller diffundieren und höheres π', () => {
  assert.ok(diffusionFactor(40) > diffusionFactor(20), 'D steigt mit T');
  assert.ok(diffusionFactor(5) < diffusionFactor(20), 'D fällt mit sinkendem T');
  const s20 = createState(); setConc(s20, 'L', 'glycerol', 200); s20.tempC = 20;
  const s40 = createState(); setConc(s40, 'L', 'glycerol', 200); s40.tempC = 40;
  runFor(s20, 10); runFor(s40, 10);
  assert.ok(conc(s40, 'R', 'glycerol') > conc(s20, 'R', 'glycerol'), 'Diffusion bei 40 °C schneller');
  // π ∝ T – gemessen an einem impermeablen Stoff (Glycerin hat σ = 0)
  const p20 = createState(); setConc(p20, 'L', 'glucose', 200); p20.tempC = 20;
  const p40 = createState(); setConc(p40, 'L', 'glucose', 200); p40.tempC = 40;
  const ratio = osmoticPa(p40, 'L') / osmoticPa(p20, 'L');
  assert.ok(Math.abs(ratio - (313.15 / 293.15)) < 0.01, 'π ∝ T');
});

test('Schrittweiten-Unabhängigkeit (h vs h/4)', () => {
  const run = h => {
    const s = createState();
    setConc(s, 'R', 'glucose', 250);
    setConc(s, 'L', 'glycerol', 150);
    runFor(s, 60, h);
    return s;
  };
  const a = run(1 / 60), b = run(1 / 240);
  assert.ok(Math.abs(a.V.R - b.V.R) < 0.05, 'Volumen stimmen überein');
  assert.ok(Math.abs(conc(a, 'L', 'glycerol') - conc(b, 'L', 'glycerol')) < 0.5, 'Konzentrationen stimmen überein');
});

test('Extremwerte bleiben endlich und in Grenzen', () => {
  const s = createState();
  setConc(s, 'L', 'glucose', 300);
  setConc(s, 'R', 'glycerol', 300);
  runFor(s, 300);
  for (const side of ['L', 'R']) {
    assert.ok(s.V[side] >= P.VMIN - 1e-9 && s.V[side] <= P.VMAX + 1e-9, 'Volumen in Grenzen');
    for (const id of IDS) {
      const c = conc(s, side, id);
      assert.ok(Number.isFinite(c) && c >= 0, 'endlich und ≥ 0');
    }
  }
});

test('Ohne Membran mischen sich alle Stoffe und Nivellement', () => {
  const s = createState();
  s.membran = false;
  setConc(s, 'L', 'glucose', 200);   // ohne Membran nicht abgeprallt
  setConc(s, 'R', 'nacl', 100);
  runFor(s, 120);
  assert.ok(Math.abs(conc(s, 'L', 'glucose') - conc(s, 'R', 'glucose')) < 1, 'Glucose gemischt');
  assert.ok(Math.abs(conc(s, 'L', 'nacl') - conc(s, 'R', 'nacl')) < 1, 'NaCl gemischt');
  assert.ok(Math.abs(s.V.L - s.V.R) < 0.5, 'Wasserstände nivelliert');
  assert.ok(model.atEquilibrium(s, 0.05, 1.0), 'Gleichgewicht ohne Membran');
});

test('Reset ist deterministisch', () => {
  const s = createState();
  setConc(s, 'L', 'glucose', 200);
  runFor(s, 5);
  const cl = { glucose: 100, glycerol: 0, nacl: 0 };
  const cr = { glucose: 0, glycerol: 50, nacl: 0 };
  resetTo(s, cl, cr, true);
  const s2 = createState();
  resetTo(s2, cl, cr, true);
  assert.equal(s.t, 0);
  assert.equal(s.V.L, P.V0);
  assert.equal(conc(s, 'L', 'glucose'), 100);
  assert.equal(conc(s, 'R', 'glycerol'), 50);
  assert.deepEqual(s.hold, { L: false, R: false });
  assert.equal(JSON.stringify(s.n), JSON.stringify(s2.n), 'identischer Startzustand');
});