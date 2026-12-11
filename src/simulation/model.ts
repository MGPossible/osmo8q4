/**
 * Rechenkern: Diffusion und Osmose an einer semipermeablen Biomembran.
 * Reines TypeScript – kein React, kein DOM (wird von check_project.py erzwungen).
 *
 * Equations (each classified; see UI badges):
 *  - van 't Hoff  π = Σ σᵢ·cᵢ·R·T                       [exact within the ideal-dilute assumption (◇)]
 *  - Osmotic water flow  Jv = Lp·A·(Δπ + Δp_Luft + ρ·g·Δh*)  [◇ didactic: sealed tank; the air pocket
 *    starts at atmospheric pressure and compresses (Boyle) as the column rises; level difference opposes]
 *  - Glycerol permeation  dn = G·(cL − cR)·dt           [✎ didactic permeation rate]
 *  - Free mixing without membrane  dn = EQ·(cL − cR)·V̄·dt [✎ didactic]
 *  - Stokes-Einstein  D(T) ∝ T/η(T)                     [≈ approximation; water table values]
 *
 * Units: concentration mM (≡ mmol/L ≡ mol/m³), volume mL, time s, pressure Pa, temperature K/°C.
 * Fixed Euler step (SIM_DT); the clock (clock.ts) guarantees frame-rate independence.
 */

export type Side = 0 | 1; // 0 = left, 1 = right
export type SubId = 'gly' | 'glu' | 'na' | 'cl';

export interface SubSpec {
  id: SubId;
  label: string;
  symbol: string;
  /** Whether the particle can cross the model membrane (glycerol: yes; the rest: no). */
  permeabel: boolean;
  /** Reflection coefficient σ (van 't Hoff): 0 = freely permeable, 1 = impermeable. NaCl dissociates → i = 2 via na + cl. */
  sigma: number;
  note: string;
}

export const SUBS: readonly SubSpec[] = [
  { id: 'gly', label: 'Glycerin', symbol: 'C₃H₈O₃', permeabel: true, sigma: 0, note: 'Kleines polares Molekül; passiert die Lipidschicht direkt.' },
  { id: 'glu', label: 'Glucose', symbol: 'C₆H₁₂O₆', permeabel: false, sigma: 1, note: 'Großes polares Zucker-Molekül; die Modellmembran hat keinen Kanal dafür.' },
  { id: 'na', label: 'Natrium-Ion', symbol: 'Na⁺', permeabel: false, sigma: 1, note: 'Hydratisiertes Ion; ohne Kanal undurchlässig.' },
  { id: 'cl', label: 'Chlorid-Ion', symbol: 'Cl⁻', permeabel: false, sigma: 1, note: 'Hydratisiertes Ion; ohne Kanal undurchlässig.' },
];

export const SUB_INDEX: Record<SubId, number> = { gly: 0, glu: 1, na: 2, cl: 3 };

/* ------------------------------------------------------------------ parameters */

export interface Params {
  /** User-set target concentration (mM) per substance and side. Salt generates Na⁺ and Cl⁻ in equal parts. */
  gly: [number, number];
  glu: [number, number];
  salt: [number, number];
  /** Temperature in °C. */
  tempC: number;
}

export interface ParamSpec {
  label: string;
  symbol: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  decimals: number;
  initial: number;
  hint: string;
}

/** Single source of truth for ranges, units and defaults (sliders, number fields and clamping use it). */
export const PARAM_SPECS = {
  glyL: { label: 'Glycerin links', symbol: 'c_Gly', unit: 'mM', min: 0, max: 300, step: 1, decimals: 0, initial: 0, hint: 'Permeabler Referenzstoff für die Diffusion.' },
  glyR: { label: 'Glycerin rechts', symbol: 'c_Gly', unit: 'mM', min: 0, max: 300, step: 1, decimals: 0, initial: 0, hint: 'Auf 0 setzen leert beide Kompartimente.' },
  gluL: { label: 'Glucose links', symbol: 'c_Glu', unit: 'mM', min: 0, max: 300, step: 1, decimals: 0, initial: 0, hint: 'Undurchlässig – treibt die Osmose.' },
  gluR: { label: 'Glucose rechts', symbol: 'c_Glu', unit: 'mM', min: 0, max: 300, step: 1, decimals: 0, initial: 0, hint: 'Undurchlässig – treibt die Osmose.' },
  saltL: { label: 'Salz links', symbol: 'c_NaCl', unit: 'mM', min: 0, max: 300, step: 1, decimals: 0, initial: 0, hint: 'Zerfällt in Na⁺ und Cl⁻ (i = 2); undurchlässig.' },
  saltR: { label: 'Salz rechts', symbol: 'c_NaCl', unit: 'mM', min: 0, max: 300, step: 1, decimals: 0, initial: 0, hint: 'Zerfällt in Na⁺ und Cl⁻ (i = 2); undurchlässig.' },
  tempC: { label: 'Temperatur', symbol: 'T', unit: '°C', min: 4, max: 40, step: 1, decimals: 0, initial: 22, hint: 'Beeinflusst osmotischen Druck (π ∝ T) und Diffusion (D ∝ T/η).' },
} as const satisfies Record<string, ParamSpec>;

export function defaultParams(): Params {
  return { gly: [0, 0], glu: [0, 0], salt: [0, 0], tempC: PARAM_SPECS.tempC.initial };
}

/** Clamps all parameters to their range; NaN/Infinity fall back to the default. */
export function clampParams(p: Params): Params {
  const d = defaultParams();
  const num = (v: number, spec: ParamSpec, fb: number) => (Number.isFinite(v) ? Math.min(spec.max, Math.max(spec.min, v)) : fb);
  return {
    gly: [num(p.gly[0], PARAM_SPECS.glyL, d.gly[0]), num(p.gly[1], PARAM_SPECS.glyR, d.gly[1])],
    glu: [num(p.glu[0], PARAM_SPECS.gluL, d.glu[0]), num(p.glu[1], PARAM_SPECS.gluR, d.glu[1])],
    salt: [num(p.salt[0], PARAM_SPECS.saltL, d.salt[0]), num(p.salt[1], PARAM_SPECS.saltR, d.salt[1])],
    tempC: num(p.tempC, PARAM_SPECS.tempC, d.tempC),
  };
}

/* ------------------------------------------------------------------ state */

export interface State {
  /** Simulation time in s. */
  t: number;
  /** Volume per compartment in mL. */
  V: [number, number];
  /** Amount of substance per compartment and substance in mmol. */
  n: Record<SubId, [number, number]>;
  /** Net water volume flow L→R in mL/s (sign: positive = to the right). */
  Jv: number;
  /** Whether the semipermeable membrane is inserted. */
  membran: boolean;
}

export const V0 = 90;
export const VMAX = 180;
export const VMIN = 6;

/** Fixed simulation step in s (independent of refresh rate). */
export const SIM_DT = 1 / 60;

/* ------------------------------------------------------------------ constants */

export const R_GAS = 8.314462618; // J/(mol·K) – CODATA
export const T_REF = 298.15; // K (25 °C)

/** Water viscosity in mPa·s by temperature (table values, e.g. CRC Handbook/IAPWS; ≈). */
export const ETA_TABLE: readonly (readonly [number, number])[] = [
  [4, 1.567],
  [10, 1.306],
  [15, 1.139],
  [20, 1.002],
  [25, 0.89],
  [30, 0.797],
  [35, 0.719],
  [40, 0.653],
];

/** Linear interpolation of η(T); outside the table the nearest value is used. */
export function etaWater(tempC: number): number {
  const t = ETA_TABLE;
  if (tempC <= t[0][0]) return t[0][1];
  if (tempC >= t[t.length - 1][0]) return t[t.length - 1][1];
  for (let i = 1; i < t.length; i++) {
    if (tempC <= t[i][0]) {
      const [t0, e0] = t[i - 1];
      const [t1, e1] = t[i];
      return e0 + ((e1 - e0) * (tempC - t0)) / (t1 - t0);
    }
  }
  return t[t.length - 1][1];
}

/** Stokes-Einstein temperature factor D(T)/D(25 °C) = (T/T₀)·(η(25)/η(T))  [≈]. */
export function diffusionFactor(tempC: number): number {
  const kelvin = Math.max(1, tempC + 273.15);
  const eta25 = etaWater(25);
  return (kelvin / T_REF) * (eta25 / Math.max(1e-6, etaWater(tempC)));
}

/* Model parameters (didactic time compression; see README "Scientific foundations"): */
export const LP_A = 4.0e-6; // Lp·A in mL/(s·Pa)
export const HEAD_PA_PER_ML = 3700; // Pa per mL level difference (✎ didactic scaling of ρ·g·Δh)
export const G_GLY = 0.0035; // mmol/(s·mM) glycerol permeation at 25 °C, area folded in (✎)
export const EQ_PER_S = 0.25; // 1/s free mixing without membrane (✎)

/** Atmospheric pressure in kPa (standard atmosphere). Seeds the trapped air pocket above each liquid surface. */
export const P_ATM_KPA = 101.325;
/** Air headroom above the liquid at start, per side, in mL (sealed tank; ✎ didactic geometry). */
export const HEADROOM_ML = VMAX - V0;

/**
 * Air pressure above compartment s in kPa: the sealed pocket starts at P_ATM and is
 * compressed (Boyle) as the water column rises, so it pushes back against further inflow.
 * This – together with the hydrostatic head – keeps the column finite at any concentration.
 */
export function airPressureKPa(state: State, side: Side): number {
  const headroom = Math.max(1, VMAX - state.V[side]);
  return (P_ATM_KPA * HEADROOM_ML) / headroom;
}

/** Air-pressure difference (L−R) in Pa: the compressed pocket on the higher side pushes water back. */
export function airPressurePa(state: State): number {
  return (airPressureKPa(state, 0) - airPressureKPa(state, 1)) * 1000;
}

/* ------------------------------------------------------------------ derived quantities */

export function conc(nMMol: number, volumeML: number): number {
  return (nMMol * 1000) / Math.max(1e-9, volumeML);
}

/** Osmotically active particle concentration in mM (Σ σᵢ·c). */
export function effOsm(state: State, side: Side): number {
  let sum = 0;
  for (const s of SUBS) {
    if (s.sigma === 0) continue;
    sum += s.sigma * conc(state.n[s.id][side], state.V[side]);
  }
  return sum;
}

/** Osmotic pressure in Pa (van 't Hoff; = within the ideal-dilute assumption). */
export function osmoticPa(state: State, side: Side, tempC: number): number {
  return R_GAS * (tempC + 273.15) * effOsm(state, side);
}

/** Hydrostatic pressure in Pa from the level difference (✎ didactic scaling of ρ·g·Δh): the higher column pushes water toward the lower side. */
export function headPa(state: State): number {
  return HEAD_PA_PER_ML * (state.V[0] - state.V[1]);
}

/** Net water volume flow L→R in mL/s: osmosis pulls toward the side with higher π; the compressed
 * air pocket and the level difference push back (the higher column on the gaining side opposes). */
export function waterFlux(state: State, tempC: number): number {
  const dPi = osmoticPa(state, 1, tempC) - osmoticPa(state, 0, tempC);
  return LP_A * (dPi + airPressurePa(state) + headPa(state));
}

/** Whether the membrane blocks substance id (only with membrane inserted). */
export function blocked(state: State, id: SubId): boolean {
  const sub = SUBS[SUB_INDEX[id]];
  return state.membran && !sub.permeabel;
}

/** Initial state from parameters: set target concentrations as amounts, both sides V0. */
export function resetTo(params: Params, membran = true): State {
  const p = clampParams(params);
  const n: Record<SubId, [number, number]> = { gly: [0, 0], glu: [0, 0], na: [0, 0], cl: [0, 0] };
  const fill = (id: SubId, side: Side, cMm: number) => {
    n[id][side] = (cMm * V0) / 1000;
  };
  fill('gly', 0, p.gly[0]);
  fill('gly', 1, p.gly[1]);
  fill('glu', 0, p.glu[0]);
  fill('glu', 1, p.glu[1]);
  fill('na', 0, p.salt[0]);
  fill('cl', 0, p.salt[0]);
  fill('na', 1, p.salt[1]);
  fill('cl', 1, p.salt[1]);
  return { t: 0, V: [V0, V0], n, Jv: 0, membran };
}

/**
 * One fixed Euler step (≈). Glycerol crosses the membrane; without membrane all
 * substances mix freely. Water flows according to Δπ minus level difference.
 * Volumes are clamped to [VMIN, VMAX]; clamping stops the flow at the boundary.
 */
export function step(state: State, params: Params, dt: number): void {
  if (!(dt > 0)) return;
  const p = clampParams(params);
  const tempF = diffusionFactor(p.tempC);

  const cL: Record<SubId, number> = { gly: 0, glu: 0, na: 0, cl: 0 };
  const cR: Record<SubId, number> = { gly: 0, glu: 0, na: 0, cl: 0 };
  for (const s of SUBS) {
    cL[s.id] = conc(state.n[s.id][0], state.V[0]);
    cR[s.id] = conc(state.n[s.id][1], state.V[1]);
  }

  // Permeation/diffusion of dissolved substances
  const vBar = (state.V[0] + state.V[1]) / 2;
  for (const s of SUBS) {
    const dc = cL[s.id] - cR[s.id];
    if (dc === 0) continue;
    let dn = 0; // mmol transferred L→R
    if (s.permeabel) dn = G_GLY * tempF * dc * dt; // crosses the membrane as well
    if (!state.membran) dn = EQ_PER_S * tempF * dc * vBar * dt; // free mixing space
    const nL = state.n[s.id][0];
    const nR = state.n[s.id][1];
    dn = Math.min(Math.max(dn, -nR), nL); // no side may become negative
    // Overshoot protection: at most half of the total amount per step (otherwise Euler oscillates at fast rates)
    const cap = 0.5 * (nL + nR);
    dn = Math.min(Math.max(dn, -cap), cap);
    state.n[s.id][0] -= dn;
    state.n[s.id][1] += dn;
  }

  // Osmotic water flow (toward the side with higher π; air pocket + level difference oppose)
  const dPi = osmoticPa(state, 1, p.tempC) - osmoticPa(state, 0, p.tempC);
  let dV = LP_A * (dPi + airPressurePa(state) + headPa(state)) * dt;
  if (state.V[0] - dV < VMIN) dV = state.V[0] - VMIN;
  if (state.V[1] - dV < VMIN) dV = state.V[1] - VMIN;
  if (state.V[0] - dV > VMAX) dV = state.V[0] - VMAX;
  if (state.V[1] + dV > VMAX) dV = VMAX - state.V[1];
  state.V[0] -= dV;
  state.V[1] += dV;
  state.Jv = dV / dt;
  state.t += dt;
}

/** Equilibrium: no concentration gradient remains for substances that can still move, no water flow. */
export function atEquilibrium(state: State): boolean {
  const eps = 1e-6;
  for (const s of SUBS) {
    if (blocked(state, s.id)) continue; // impermeable substances never equilibrate across the membrane
    const cL = conc(state.n[s.id][0], state.V[0]);
    const cR = conc(state.n[s.id][1], state.V[1]);
    if (Math.abs(cL - cR) > eps) return false;
  }
  return Math.abs(state.Jv) < 1e-9;
}

/** Largest remaining gradient of mobile substances (mM) – used for the "equalization" indicator. */
export function maxGradient(state: State): number {
  let m = 0;
  for (const s of SUBS) {
    if (blocked(state, s.id)) continue;
    const cL = conc(state.n[s.id][0], state.V[0]);
    const cR = conc(state.n[s.id][1], state.V[1]);
    m = Math.max(m, Math.abs(cL - cR));
  }
  return m;
}