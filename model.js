/*! model.js – Reines Simulationsmodell für das Membran-Experiment „Diffusion & Osmose".
 *
 * Bewusst OHNE DOM, Canvas oder UI-Formatierung: Diese Schicht berechnet nur Physik.
 * Die Darstellung (app.js) liest den berechneten Zustand und ändert ihn nicht.
 *
 * Einheiten intern: n in mmol, V in mL, c in mM (zählerisch = mol/m³), t in s,
 * Druck in Pa, Temperatur in K. Umgerechnet wird ausschließlich hier, nie in der UI.
 *
 * Herkunft und Belegstatus aller Größen: docs/MODELL.md
 *   – Theorie/Konstante: R, Bezugstemperatur, Dichte/Viskosität Wasser (Tabellenwerte)
 *   – Theorie: van 't Hoff (π = c_osm·R·T), Stokes-Einstein (D ∝ T/η(T)),
 *     Dissoziation NaCl (i = 2), Reflektionskoeffizient σ als Membraneigenschaft
 *   – Modellparameter (didaktische Zeitraffung/Skalierung): LP_A_PA, G_GLY_ML_S,
 *     EQ_PER_S, HEAD_PA_PER_ML
 *   – Modellregeln: VMIN/VMAX (Behältergrenzen), Senken-Regel bei Glycerin = 0
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SimModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- Theorie / Konstanten ---------------- */
  const R_GAS = 8.314462618; // J/(mol·K) – universelle Gaskonstante (CODATA)
  const T_REF = 298.15;      // K – Bezugstemperatur (25 °C) für Stokes-Einstein-Bezug
  const RHO_W = 997;         // kg/m³ – Dichte von Wasser bei 25 °C (Tabellenwert)

  // Viskosität von Wasser η(T) in mPa·s – Tabellenwerte (z. B. CRC Handbook / IAPWS),
  // lineare Interpolation dazwischen.
  const ETA_TABLE = [
    [0, 1.791], [5, 1.519], [10, 1.306], [15, 1.138], [20, 1.002],
    [25, 0.890], [30, 0.797], [35, 0.719], [40, 0.653], [50, 0.547]
  ];

  /* ---------------- Modellparameter (siehe docs/MODELL.md) ---------------- */
  const P = {
    V0: 90,              // mL – Startvolumen je Kompartiment
    VMAX: 180,           // mL – Behälterobergrenze je Seite (Modellregel: kein Überlauf)
    VMIN: 6,             // mL – Restvolumen je Seite (Modellregel: Tank bleibt darstellbar)
    LP_A_PA: 4.0e-6,     // mL/(s·Pa) – hydraulische Membrangleitung (didaktische Zeitraffung)
    G_GLY_ML_S: 3.5,     // Glycerin-Permeabilität bei 25 °C (vor der mM→mmol/mL-Umrechnung,
                         // didaktisch: τ ≈ 15 s; s. docs/MODELL.md)
    EQ_PER_S: 0.25,      // 1/s – Wasserausgleich ohne Membran (Verbindungswickweite)
    HEAD_PA_PER_ML: 3700 // Pa pro mL Spiegel-Differenz – didaktisch skalierte Hydrostatik
  };

  /* ---------------- Substanzen (nur fachliche Felder) ---------------- */
  const SUBS = [
    { id: 'glycerol', name: 'Glycerin',    permeabel: true,  sigma: 0 }, // permeabel → kein osmotischer Sog
    { id: 'glucose',  name: 'Glucose',     permeabel: false, sigma: 1 }, // impermeabel → osmotisch wirksam
    { id: 'nacl',     name: 'Salz (NaCl)', permeabel: false, sigma: 2 }  // i = 2: Na⁺ + Cl⁻
  ];

  /* ---------------- Hilfsgrößen ---------------- */
  function etaWater(tempC) {
    const t = Math.max(0, Math.min(50, tempC));
    for (let i = 1; i < ETA_TABLE.length; i++) {
      const t1 = ETA_TABLE[i][0], e1 = ETA_TABLE[i][1];
      const t0 = ETA_TABLE[i - 1][0], e0 = ETA_TABLE[i - 1][1];
      if (t <= t1) return e0 + (e1 - e0) * (t - t0) / (t1 - t0);
    }
    return ETA_TABLE[ETA_TABLE.length - 1][1];
  }

  // Stokes-Einstein: D ∝ T/η(T). Faktor relativ zu 25 °C (dimensionslos).
  function diffusionFactor(tempC) {
    const T = tempC + 273.15;
    return (T / T_REF) * (etaWater(25) / etaWater(tempC));
  }

  function createState() {
    const s = {
      t: 0, tempC: 22, membran: true,
      hold: { L: false, R: false },
      V: { L: P.V0, R: P.V0 },
      n: { L: {}, R: {} },
      Jw: 0 // mL/s, >0 = Wasserfluss von links nach rechts
    };
    for (const side of ['L', 'R']) for (const sub of SUBS) s.n[side][sub.id] = 0;
    return s;
  }

  // Konzentration in mM (mol/m³); n in mmol, V in mL.
  function conc(state, side, id) { return state.n[side][id] * 1000 / state.V[side]; }

  // Konzentration live setzen (0–300 mM begrenzt).
  // Senken-Regel (dokumentierte Modellregel): Wird Glycerin auf 0 gesetzt, wirkt die
  // Seite als Senke und bleibt leer – damit die Angabe korrekt 0 bleibt (UX-Wunsch).
  function setConc(state, side, id, cMm) {
    const c = Math.max(0, Math.min(300, Number(cMm) || 0));
    state.n[side][id] = c * state.V[side] / 1000;
    if (id === 'glycerol') state.hold[side] = (c === 0);
  }

  // Osmotisch wirksame (nicht permeable) Teilchenkonzentration in mM.
  function effOsm(state, side) {
    let s = 0;
    for (const sub of SUBS) s += sub.sigma * conc(state, side, sub.id);
    return s;
  }

  // van 't Hoff: π = c_osm · R · T (c in mol/m³ = mM zählerisch) → Pa.
  function osmoticPa(state, side) { return effOsm(state, side) * R_GAS * (state.tempC + 273.15); }

  // Skalierte hydrostatische Gegenkraft in Pa (HEAD_PA_PER_ML · ΔV).
  function headPa(state) { return P.HEAD_PA_PER_ML * (state.V.R - state.V.L); }

  /* ---------------- Zustand zurücksetzen (deterministisch) ---------------- */
  function resetTo(state, concL, concR, membran) {
    state.V = { L: P.V0, R: P.V0 };
    state.hold = { L: false, R: false };
    if (typeof membran === 'boolean') state.membran = membran;
    for (const sub of SUBS) {
      state.n.L[sub.id] = Math.max(0, Number(concL[sub.id]) || 0) * P.V0 / 1000;
      state.n.R[sub.id] = Math.max(0, Number(concR[sub.id]) || 0) * P.V0 / 1000;
    }
    state.t = 0;
    state.Jw = 0;
  }

  /* ---------------- Zeitschritt (fester Euler-Schritt) ----------------
   * Das Modell ist linear und langsam (längerste Zeitkonstante τ ≈ 13 s),
   * der Euler-Fehler bei h = 1/60 s ist daher vernachlässigbar; das wird durch
   * einen Schrittweiten-Unabhängigkeitstest geprüft (tests/model.test.mjs).
   */
  function step(state, dt) {
    if (!(dt > 0)) return;
    // --- Wasservolumenstrom ---
    let dVt;
    if (state.membran) {
      // Jv = Lp·A·(Δπ − Δp_hydro); Δπ nach van 't Hoff, Δp_hydro skaliert.
      const drive = (osmoticPa(state, 'R') - osmoticPa(state, 'L')) - headPa(state);
      dVt = P.LP_A_PA * drive * dt;
    } else {
      // Ohne Membran: verbundenen Räume, kein osmotischer Sog, Nivellement.
      dVt = -P.EQ_PER_S * (state.V.R - state.V.L) * dt;
    }
    if (state.V.R + dVt > P.VMAX) dVt = P.VMAX - state.V.R;
    if (state.V.L - dVt < P.VMIN) dVt = P.VMIN - state.V.L;
    state.V.L -= dVt;
    state.V.R += dVt;
    state.Jw = dVt / dt;

    // --- Diffusion ---
    // Permeable Stoffe durch die Membran; ohne Membran mischen sich alle Stoffe frei.
    const df = diffusionFactor(state.tempC);
    for (const sub of SUBS) {
      if (sub.permeabel || !state.membran) {
        let dG = P.G_GLY_ML_S * df * (conc(state, 'L', sub.id) - conc(state, 'R', sub.id)) * dt / 1000;
        if (state.membran && sub.id === 'glycerol') {
          if (state.hold.L && dG < 0) continue; // kein Nachfluss in gesenkte Seite
          if (state.hold.R && dG > 0) continue;
        }
        state.n.L[sub.id] = Math.max(0, state.n.L[sub.id] - dG);
        state.n.R[sub.id] += dG;
      }
    }
    state.t += dt;
  }

  /* ---------------- Auswertungen ---------------- */
  // Gleichgewicht: kein Wasser-Nettofluss und kein Gefälle bei Stoffen, die wandern
  // können (permeabel bzw. alle ohne Membran). Ein Gefälle impermeabler Stoffe zwischen
  // den Kompartimenten ist kein Ungleichgewicht, da sie nicht wandern können.
  function atEquilibrium(state, tolW, tolC) {
    const w = tolW === undefined ? 0.02 : tolW;
    const c = tolC === undefined ? 2 : tolC;
    let g = 0;
    for (const sub of SUBS) {
      if (sub.permeabel || !state.membran) {
        g = Math.max(g, Math.abs(conc(state, 'L', sub.id) - conc(state, 'R', sub.id)));
      }
    }
    return Math.abs(state.Jw) <= w && g <= c;
  }

  return {
    R_GAS, T_REF, RHO_W, ETA_TABLE, P, SUBS,
    etaWater, diffusionFactor,
    createState, conc, setConc, effOsm, osmoticPa, headPa,
    resetTo, step, atEquilibrium
  };
});