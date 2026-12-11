import {
  SIM_DT,
  SUBS,
  VMAX,
  clampParams,
  conc,
  defaultParams,
  diffusionFactor,
  resetTo,
  step as modelStep,
  type Params,
  type State,
  type SubId,
} from './model';
import {
  PARTICLE_SPECIES,
  ParticleSystem,
  SOL_POINTS_CAP_PER_SIDE,
  SOL_POINTS_PER_MMOL,
  WATER_POINTS_CAP_PER_SIDE,
  WATER_POINTS_PER_ML,
} from './particles';

/** Geometry of the particle box (abstract units; the stage maps it to the canvas). */
export const BOX_W = 1000;
export const BOX_H = 620;
export const MEMBRANE_X = BOX_W / 2;
const FLOOR_Y = 600;
const MAX_SURFACE_Y = 90;

/** Water surface in box units for a volume in mL. */
export function surfaceY(volumeML: number): number {
  const v = Math.min(Math.max(volumeML, 0), VMAX);
  return FLOOR_Y - (v / VMAX) * (FLOOR_Y - MAX_SURFACE_Y);
}

/** One history sample: time, concentration per substance/side (mM), volume per side (mL). */
export interface Sample {
  t: number;
  c: [number, number, number, number, number, number, number, number];
  v: [number, number];
}

const HISTORY_CAPACITY = 900;
const SAMPLE_EVERY_STEPS = 6; // 10 Hz → 90 s window

const SUB_PARTICLE_INDEX: Record<SubId, number> = { gly: 1, glu: 2, na: 3, cl: 4 };

/**
 * Simulation engine without React: holds model state, particle system and measurement
 * history (ring buffer). The UI only reads; it never computes.
 * Concentration and temperature changes take effect immediately (live); Reset rebuilds the initial state.
 */
export class MembranEngine {
  /** Incremented on every change – allows unchanged frames not to be redrawn. */
  revision = 0;

  params: Params;
  state: State;
  readonly particles: ParticleSystem;

  private head = 0;
  private count = 0;
  private readonly history: Sample[] = [];
  private stepCounter = 0;
  private readonly waterCarry: [number, number] = [0, 0];

  constructor(params: Params, seed = 20260611) {
    this.params = clampParams(params);
    this.state = resetTo(this.params);
    this.particles = new ParticleSystem({
      capacity: 2400,
      seed,
      thermalSpeed: 60,
      box: {
        width: BOX_W,
        height: BOX_H,
        membraneX: MEMBRANE_X,
        region: (x: number) => {
          const side = x < MEMBRANE_X ? 0 : 1;
          const surf = surfaceY(this.state.V[side]);
          return { yMin: surf + 4, yMax: FLOOR_Y - 2 };
        },
      },
    });
    for (let i = 0; i < HISTORY_CAPACITY; i++) this.history.push({ t: 0, c: [0, 0, 0, 0, 0, 0, 0, 0], v: [0, 0] });
    this.syncParticles(true);
    this.recordSample();
  }

  get windowSeconds(): number {
    return HISTORY_CAPACITY * SAMPLE_EVERY_STEPS * SIM_DT;
  }

  forEachSample(callback: (s: Sample) => void): void {
    for (let i = 0; i < this.count; i++) callback(this.history[(this.head + i) % HISTORY_CAPACITY]);
  }

  /* ------------------------------------------------------------------ input (live) */

  setTemp(tempC: number): void {
    this.params = clampParams({ ...this.params, tempC });
    this.revision++;
  }

  /** Sets the target concentration of a substance on one side; the amount in the state follows immediately. */
  setConc(sub: 'gly' | 'glu' | 'salt', side: 0 | 1, cMm: number): void {
    this.params = clampParams({ ...this.params, [sub]: this.withSide(sub, side, cMm) } as Params);
    const c = this.params[sub][side];
    if (sub === 'salt') {
      this.state.n.na[side] = (c * this.state.V[side]) / 1000;
      this.state.n.cl[side] = (c * this.state.V[side]) / 1000;
    } else {
      this.state.n[sub][side] = (c * this.state.V[side]) / 1000;
    }
    this.revision++;
  }

  private withSide(sub: 'gly' | 'glu' | 'salt', side: 0 | 1, value: number): [number, number] {
    const pair: [number, number] = [...this.params[sub]] as [number, number];
    pair[side] = value;
    return pair;
  }

  /** Inserts or removes the membrane; impermeable particles return to the compartment where their substance is. */
  setMembran(on: boolean): void {
    if (this.state.membran === on) return;
    this.state.membran = on;
    this.particles.box.membraneX = on ? MEMBRANE_X : null;
    if (on) {
      for (let i = 0; i < this.particles.count; i++) {
        const sp = this.particles.species[i];
        if (PARTICLE_SPECIES[sp].passes) continue;
        const sub: SubId = sp === 2 ? 'glu' : sp === 3 ? 'na' : 'cl';
        const want: 0 | 1 = this.state.n[sub][0] >= this.state.n[sub][1] ? 0 : 1;
        if (this.particles.sideOf(i) !== want) this.particles.placeAt(i, want);
      }
    }
    this.revision++;
  }

  /** Rebuilds the initial state from the current parameters (or new ones); pauses are decided by the UI. */
  reset(params?: Params): void {
    if (params) this.params = clampParams(params);
    this.state = resetTo(this.params, this.state.membran);
    this.head = 0;
    this.count = 0;
    this.stepCounter = 0;
    this.waterCarry[0] = 0;
    this.waterCarry[1] = 0;
    this.particles.n = 0;
    this.syncParticles(true);
    this.recordSample();
    this.revision++;
  }

  /** Parameter defaults (UI calls reset with them). */
  static defaultParams(): Params {
    return defaultParams();
  }

  /* ------------------------------------------------------------------ time */

  step(steps: number): void {
    if (steps <= 0) return;
    const tempF = diffusionFactor(this.params.tempC);
    for (let i = 0; i < steps; i++) {
      modelStep(this.state, this.params, SIM_DT);
      this.particles.step(SIM_DT, tempF);
      this.moveWaterVisual();
      this.stepCounter++;
      if (this.stepCounter % SAMPLE_EVERY_STEPS === 0) {
        this.syncParticles(false);
        this.recordSample();
      }
    }
    this.revision++;
  }

  /** Moves water points from the losing to the winning compartment according to Jv (visual flow). */
  private moveWaterVisual(): void {
    const jv = this.state.Jv;
    if (Math.abs(jv) < 1e-9) return;
    const from: 0 | 1 = jv > 0 ? 0 : 1;
    const to: 0 | 1 = from === 0 ? 1 : 0;
    this.waterCarry[from] += Math.abs(jv) * SIM_DT * WATER_POINTS_PER_ML;
    const budget = Math.min(6, Math.floor(this.waterCarry[from]));
    if (budget <= 0) return;
    this.waterCarry[from] -= budget;
    this.particles.migrateWater(from, to, budget);
  }

  /** Brings particle counts in line with concentrations/volumes (gradually, to avoid popping). */
  private syncParticles(immediate: boolean): void {
    const budget = immediate ? 400 : 6;
    for (const side of [0, 1] as const) {
      const water = Math.min(WATER_POINTS_CAP_PER_SIDE, Math.round(this.state.V[side] * WATER_POINTS_PER_ML));
      if (immediate) this.adjust(0, side, water, budget);
      else this.adjustWater(side, water, budget);
      for (const sub of SUBS) {
        const want = Math.min(SOL_POINTS_CAP_PER_SIDE, Math.round(this.state.n[sub.id][side] * SOL_POINTS_PER_MMOL));
        this.adjust(SUB_PARTICLE_INDEX[sub.id], side, want, budget);
      }
    }
  }

  /**
   * Water points: surplus is first MOVED from the other compartment (points travel across the
   * membrane instead of appearing/disappearing); only a genuine deficit/surplus is added/removed.
   */
  private adjustWater(side: 0 | 1, want: number, budget: number): void {
    let have = this.particles.countOf(0, side);
    if (have < want) {
      const other: 0 | 1 = side === 0 ? 1 : 0;
      const wantOther = Math.min(WATER_POINTS_CAP_PER_SIDE, Math.round(this.state.V[other] * WATER_POINTS_PER_ML));
      const surplus = this.particles.countOf(0, other) - wantOther;
      if (surplus > 0) this.particles.migrateWater(other, side, Math.min(surplus, want - have, budget));
      have = this.particles.countOf(0, side);
    }
    let guard = 0;
    let delta = budget;
    while (guard++ < 8 && delta > 0) {
      if (have < want) {
        if (!this.particles.add(0, side)) return;
        have++;
        delta--;
      } else if (have > want) {
        if (!this.particles.remove(0, side)) return;
        have--;
        delta--;
      } else return;
    }
  }

  private adjust(speciesId: number, side: 0 | 1, want: number, budget: number): void {
    let delta = budget;
    let guard = 0;
    while (guard++ < 8 && delta > 0) {
      const have = this.particles.countOf(speciesId, side);
      if (have < want) {
        if (!this.particles.add(speciesId, side)) return;
        delta--;
      } else if (have > want) {
        if (!this.particles.remove(speciesId, side)) return;
        delta--;
      } else return;
    }
  }

  private recordSample(): void {
    const slot = this.history[(this.head + this.count) % HISTORY_CAPACITY];
    const c = slot.c;
    let k = 0;
    for (const side of [0, 1] as const) {
      for (const sub of SUBS) {
        c[k++] = conc(this.state.n[sub.id][side], this.state.V[side]);
      }
    }
    slot.t = this.state.t;
    slot.v[0] = this.state.V[0];
    slot.v[1] = this.state.V[1];
    if (this.count < HISTORY_CAPACITY) this.count++;
    else this.head = (this.head + 1) % HISTORY_CAPACITY;
    this.revision++;
  }
}