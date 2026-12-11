import { describe, expect, it } from 'vitest';
import {
  HEAD_PA_PER_ML,
  P_ATM_KPA,
  R_GAS,
  SIM_DT,
  V0,
  VMAX,
  VMIN,
  airPressureKPa,
  airPressurePa,
  atEquilibrium,
  clampParams,
  conc,
  defaultParams,
  diffusionFactor,
  effOsm,
  etaWater,
  headPa,
  osmoticPa,
  resetTo,
  step,
  type Params,
  type State,
} from './model';

function run(state: State, params: Params, seconds: number, dt = SIM_DT): void {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) step(state, params, dt);
}

function withParams(patch: Partial<Params>): Params {
  const p = defaultParams();
  return { ...p, ...patch };
}

describe('Modell: Ruhezustand und Begrenzung', () => {
  it('startet mit null System im Gleichgewicht', () => {
    const s = resetTo(defaultParams());
    expect(effOsm(s, 0)).toBe(0);
    expect(osmoticPa(s, 0, 22)).toBe(0);
    expect(atEquilibrium(s)).toBe(true);
    expect(s.V[0]).toBe(V0);
    expect(s.V[1]).toBe(V0);
  });

  it('begrenzt Parameter und ersetzt NaN durch Standardwerte', () => {
    const p = clampParams({ ...defaultParams(), gly: [NaN, 9999], glu: [-5, 10], salt: [300, -1], tempC: 1e9 });
    expect(p.gly[0]).toBe(0);
    expect(p.gly[1]).toBe(300);
    expect(p.glu[0]).toBe(0);
    expect(p.salt[0]).toBe(300);
    expect(p.salt[1]).toBe(0);
    expect(p.tempC).toBe(40);
  });

  it('rechnet Konzentration aus Menge und Volumen (mM)', () => {
    expect(conc(13.5, 90)).toBe(150);
    expect(conc(0, 90)).toBe(0);
  });
});

describe('Modell: Diffusion permeabler Stoffe', () => {
  it('verteilt Glycerin gleichmäßig und erhält die Gesamtmenge', () => {
    const s = resetTo(withParams({ gly: [150, 0] }));
    const total = s.n.gly[0] + s.n.gly[1];
    run(s, withParams({ gly: [150, 0] }), 240);
    const cL = conc(s.n.gly[0], s.V[0]);
    const cR = conc(s.n.gly[1], s.V[1]);
    expect(Math.abs(cL - cR)).toBeLessThan(2);
    expect(Math.abs(cL - 75)).toBeLessThan(5);
    expect(s.n.gly[0] + s.n.gly[1]).toBeCloseTo(total, 6);
  });

  it('lässt Glucose und Salz die Membran nicht passieren', () => {
    const params = withParams({ glu: [200, 0] });
    const s = resetTo(params);
    run(s, params, 60);
    expect(s.n.glu[1]).toBe(0);
    expect(conc(s.n.glu[0], s.V[0])).toBeGreaterThan(0);
  });

  it('mischt ohne Membran alle Stoffe frei', () => {
    const params = withParams({ gly: [150, 0], glu: [0, 100] });
    const s = resetTo(params, false);
    run(s, params, 60);
    expect(Math.abs(conc(s.n.gly[0], s.V[0]) - conc(s.n.gly[1], s.V[1]))).toBeLessThan(1);
    expect(Math.abs(conc(s.n.glu[0], s.V[0]) - conc(s.n.glu[1], s.V[1]))).toBeLessThan(1);
  });
});

describe('Modell: Osmose', () => {
  it('lässt Wasser zur osmotisch wirksameren Seite fließen und erhält das Gesamtvolumen', () => {
    const params = withParams({ glu: [200, 0] });
    const s = resetTo(params);
    run(s, params, 120);
    expect(s.V[0]).toBeGreaterThan(V0); // Glucose links → Wasser_links
    expect(s.V[1]).toBeLessThan(V0);
    expect(s.V[0] + s.V[1]).toBeCloseTo(2 * V0, 6);
  });

  it('stoppt den Wasserfluss, wenn Gegendruck Δπ ausgleicht (Luftpolster + Spiegeldifferenz)', () => {
    const params = withParams({ glu: [50, 0] });
    const s = resetTo(params);
    run(s, params, 1200);
    expect(Math.abs(osmoticPa(s, 1, params.tempC) - osmoticPa(s, 0, params.tempC) + airPressurePa(s) + headPa(s))).toBeLessThan(1);
    expect(Math.abs(s.Jv)).toBeLessThan(1e-6);
  });

  it('Luftpolster startet bei Atmosphärendruck und komprimiert beim Säulenanstieg', () => {
    const s = resetTo(defaultParams());
    expect(airPressureKPa(s, 0)).toBeCloseTo(P_ATM_KPA, 6);
    s.V[0] = 120;
    s.V[1] = 60;
    expect(airPressureKPa(s, 0)).toBeGreaterThan(P_ATM_KPA); // V[0] wächst → Polster schrumpft
    expect(airPressureKPa(s, 1)).toBeLessThan(P_ATM_KPA);
  });

  it('bei 300 mM reaches die Wassersäule ein endliches Gleichgewicht (läuft nicht bis zum Anschlag)', () => {
    const params = withParams({ salt: [300, 0] });
    const s = resetTo(params);
    run(s, params, 6000);
    expect(Math.abs(s.Jv)).toBeLessThan(1e-6);
    expect(s.V[0]).toBeGreaterThan(VMIN);
    expect(s.V[1]).toBeLessThan(VMAX);
    expect(airPressureKPa(s, 0)).toBeGreaterThan(P_ATM_KPA); // Zugewinn-Seite ist komprimiert
  });

  it('ist isotonic ohne Nettofluss', () => {
    const params = withParams({ glu: [100, 100], salt: [50, 50] });
    const s = resetTo(params);
    run(s, params, 120);
    expect(s.V[0]).toBeCloseTo(V0, 6);
    expect(s.V[1]).toBeCloseTo(V0, 6);
    expect(Math.abs(s.Jv)).toBeLessThan(1e-9);
  });

  it('van \"t Hoff: π = Σσ·c·R·T, Salz zählt doppelt (i = 2)', () => {
    const s = resetTo(withParams({ glu: [100, 0] }));
    expect(effOsm(s, 0)).toBeCloseTo(100, 9);
    expect(osmoticPa(s, 0, 22)).toBeCloseTo(R_GAS * 295.15 * 100, 6);
    const salt = resetTo(withParams({ salt: [50, 0] }));
    expect(effOsm(salt, 0)).toBeCloseTo(100, 9);
  });

  it('skaliert π linear mit der Temperatur (T in Kelvin)', () => {
    const s = resetTo(withParams({ glu: [100, 0] }));
    const ratio = osmoticPa(s, 0, 40) / osmoticPa(s, 0, 4);
    expect(ratio).toBeCloseTo(313.15 / 277.15, 9);
  });

  it('hydrostatischer Druck folgt der Spiegel-Differenz', () => {
    const s = resetTo(defaultParams());
    s.V[0] = V0 + 10;
    s.V[1] = V0 - 10;
    expect(headPa(s)).toBeCloseTo(HEAD_PA_PER_ML * 20, 9);
  });

  it('begrenzt Volumina auf [VMIN, VMAX]', () => {
    const params = withParams({ salt: [300, 0] });
    const s = resetTo(params);
    run(s, params, 6000);
    expect(s.V[1]).toBeLessThanOrEqual(VMAX + 1e-9);
    expect(s.V[0]).toBeGreaterThanOrEqual(VMIN - 1e-9);
    expect(Number.isFinite(s.V[0])).toBe(true);
  });
});

describe('Modell: Temperatur und Numerik', () => {
  it('η(Wasser) fällt mit der Temperatur und liegt in plausiblen Bereichen', () => {
    expect(etaWater(4)).toBeGreaterThan(etaWater(25));
    expect(etaWater(25)).toBeGreaterThan(etaWater(40));
    expect(etaWater(-50)).toBe(etaWater(4));
    expect(etaWater(90)).toBe(etaWater(40));
  });

  it('Diffusionsfaktor nach Stokes-Einstein: bei 25 °C ≈ 1, wärmer schneller, kälter langsamer', () => {
    expect(diffusionFactor(25)).toBeCloseTo(1, 6);
    expect(diffusionFactor(40)).toBeGreaterThan(1);
    expect(diffusionFactor(4)).toBeLessThan(1);
  });

  it('Ergebnis ist unabhängig von der Schrittweite (Skalierung des Takts)', () => {
    const params = withParams({ gly: [150, 0], glu: [100, 50] });
    const a = resetTo(params);
    const b = resetTo(params);
    run(a, params, 60, SIM_DT);
    run(b, params, 60, SIM_DT / 4);
    expect(Math.abs(conc(a.n.gly[0], a.V[0]) - conc(b.n.gly[0], b.V[0]))).toBeLessThan(0.5);
    expect(Math.abs(a.V[1] - b.V[1])).toBeLessThan(0.5);
  });

  it('bleibt bei Extremen endlich und nicht-negativ', () => {
    const params = withParams({ gly: [300, 300], glu: [300, 300], salt: [300, 300], tempC: 40 });
    const s = resetTo(params);
    run(s, params, 300);
    for (const side of [0, 1] as const) {
      expect(Number.isFinite(s.V[side])).toBe(true);
      for (const id of ['gly', 'glu', 'na', 'cl'] as const) {
        expect(s.n[id][side]).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(s.n[id][side])).toBe(true);
      }
    }
  });

  it('resetTo ist deterministisch', () => {
    const params = withParams({ gly: [120, 30], glu: [0, 90] });
    const a = resetTo(params);
    const b = resetTo(params);
    run(a, params, 30);
    run(b, params, 30);
    expect(a.n.gly[0]).toBe(b.n.gly[0]);
    expect(a.V[1]).toBe(b.V[1]);
  });
});