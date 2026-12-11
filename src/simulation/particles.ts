import { gaussian, mulberry32 } from './random';

/**
 * Zweidimensionales Teilchensystem für die Bühne: hard-sphere-like disks with
 *  - Brownian forcing in velocity space (Ornstein-Uhlenbeck, seeded RNG),
 *  - elastic collisions between particles (impulse exchange, mass ∝ r²),
 *  - reflecting walls and liquid surface,
 *  - a vertical membrane that only lets some species through.
 *
 * Pure computation core (no DOM/React). The stage only draws; it never computes.
 * Correspondence to the macro model is stated in the UI: each point stands for a
 * fixed amount of substance (SOL_POINTS_PER_MMOL) or volume (WATER_POINTS_PER_ML).
 */

export interface SpeciesVisual {
  /** May the particle cross the membrane? */
  passes: boolean;
  radius: number;
  mass: number;
}

/** Species order matches SUBS plus water at index 0: water, glycerol, glucose, Na⁺, Cl. */
export const PARTICLE_SPECIES: readonly SpeciesVisual[] = [
  { passes: true, radius: 6.5, mass: 42 }, // water
  { passes: true, radius: 8.0, mass: 64 }, // glycerol
  { passes: false, radius: 9.0, mass: 81 }, // glucose
  { passes: false, radius: 6.5, mass: 42 }, // Na⁺
  { passes: false, radius: 7.5, mass: 56 }, // Cl⁻
];

export const MAX_RADIUS = 9;

/** Point correspondence (stated in the UI): solute points per mmol, water points per mL. */
export const SOL_POINTS_PER_MMOL = 4;
export const WATER_POINTS_PER_ML = 5;
export const SOL_POINTS_CAP_PER_SIDE = 90;
export const WATER_POINTS_CAP_PER_SIDE = 450;

export interface ParticleBox {
  width: number;
  height: number;
  /** x-position of the membrane, or null when it is removed. */
  membraneX: number | null;
  /** Liquid region for a given x (surface depends on the compartment volume). */
  region: (x: number) => { yMin: number; yMax: number };
}

export interface ParticleSystemOptions {
  capacity: number;
  seed: number;
  box: ParticleBox;
  /** Thermal speed scale in units/s at 25 °C (scaled by √(T/T₀) via tempFactor). */
  thermalSpeed: number;
}

const TAU = 0.08; // velocity relaxation time in s (Ornstein-Uhlenbeck)
const RESTITUTION = 1; // elastic collisions
/** Acceleration (units/s²) that permeable particles receive near the membrane (✎ didactic permeation rate, makes crossing visible). */
export const PERMEATION_BOOST = 120;
const PERMEATION_BAND = 16;

export class ParticleSystem {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  readonly species: Uint8Array;
  /** Number of active particles (prefix of the arrays). */
  n = 0;
  readonly box: ParticleBox;
  thermalSpeed: number;
  private readonly capacity: number;
  private readonly rng: () => number;
  private readonly head: Int32Array;
  private readonly next: Int32Array;
  private readonly cellW: number;
  private readonly cellH: number;
  private readonly cols: number;
  private readonly rows: number;

  constructor(options: ParticleSystemOptions) {
    this.capacity = Math.max(1, options.capacity);
    this.x = new Float64Array(this.capacity);
    this.y = new Float64Array(this.capacity);
    this.vx = new Float64Array(this.capacity);
    this.vy = new Float64Array(this.capacity);
    this.species = new Uint8Array(this.capacity);
    this.box = options.box;
    this.thermalSpeed = options.thermalSpeed;
    this.rng = mulberry32(options.seed);
    this.cellW = MAX_RADIUS * 2;
    this.cellH = MAX_RADIUS * 2;
    this.cols = Math.max(1, Math.ceil(options.box.width / this.cellW));
    this.rows = Math.max(1, Math.ceil(options.box.height / this.cellH));
    this.head = new Int32Array(this.cols * this.rows);
    this.next = new Int32Array(this.capacity);
  }

  get count(): number {
    return this.n;
  }

  /** Adds one particle of the given species at a random position inside the region of side. */
  add(speciesId: number, side: 0 | 1): boolean {
    if (this.n >= this.capacity) return false;
    const i = this.n++;
    const { yMin, yMax } = this.regionOfSide(side);
    const r = PARTICLE_SPECIES[speciesId].radius;
    const mx = this.box.membraneX ?? this.box.width / 2;
    const x0 = side === 0 ? r + 2 : mx + r + 2;
    const x1 = side === 0 ? mx - r - 2 : this.box.width - r - 2;
    this.x[i] = x0 + this.rng() * Math.max(1, x1 - x0);
    this.y[i] = yMin + r + this.rng() * Math.max(1, yMax - yMin - 2 * r);
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.species[i] = speciesId;
    return true;
  }

  /** Removes the first particle of the species on the side (swap-with-last keeps the prefix packed). */
  remove(speciesId: number, side: 0 | 1): boolean {
    for (let i = this.n - 1; i >= 0; i--) {
      if (this.species[i] !== speciesId) continue;
      if (this.sideOf(i) !== side) continue;
      this.n--;
      this.x[i] = this.x[this.n];
      this.y[i] = this.y[this.n];
      this.vx[i] = this.vx[this.n];
      this.vy[i] = this.vy[this.n];
      this.species[i] = this.species[this.n];
      return true;
    }
    return false;
  }

  sideOf(i: number): 0 | 1 {
    const mx = this.box.membraneX;
    if (mx === null) return this.x[i] < this.box.width / 2 ? 0 : 1;
    return this.x[i] < mx ? 0 : 1;
  }

  private regionOfSide(side: 0 | 1): { yMin: number; yMax: number } {
    const probe = side === 0 ? this.box.width * 0.25 : this.box.width * 0.75;
    return this.box.region(probe);
  }

  /** Places particle i deterministically inside the region of the side (used e.g. when the membrane is inserted). */
  placeAt(i: number, side: 0 | 1): void {
    const r = PARTICLE_SPECIES[this.species[i]].radius;
    const reg = this.regionOfSide(side);
    const mx = this.box.membraneX ?? this.box.width / 2;
    const lo = side === 0 ? r + 2 : mx + r + 2;
    const hi = side === 0 ? mx - r - 2 : this.box.width - r - 2;
    const u = ((i * 97) % 101) / 100;
    const v = ((i * 61) % 103) / 102;
    this.x[i] = lo + u * Math.max(1, hi - lo);
    this.y[i] = reg.yMin + r + v * Math.max(1, reg.yMax - reg.yMin - 2 * r);
    this.vx[i] = 0;
    this.vy[i] = 0;
  }

  /** Counts active particles of a species on a side. */
  countOf(speciesId: number, side: 0 | 1): number {
    let c = 0;
    for (let i = 0; i < this.n; i++) if (this.species[i] === speciesId && this.sideOf(i) === side) c++;
    return c;
  }

  /** Moves up to `budget` water points from one side to the other (visualizes water flow).
   * On the gaining side they enter near the membrane at the liquid surface (the column grows there);
   * on the losing side points near the surface are taken first (the column shrinks from above). */
  migrateWater(from: 0 | 1, to: 0 | 1, budget: number): number {
    const b = this.box;
    const r = PARTICLE_SPECIES[0].radius;
    const regFrom = this.regionOfSide(from);
    const regTo = this.regionOfSide(to);
    const mx = b.membraneX ?? b.width / 2;
    const tops: number[] = [];
    const rest: number[] = [];
    for (let i = 0; i < this.n; i++) {
      if (this.species[i] !== 0 || this.sideOf(i) !== from) continue;
      if (this.y[i] < regFrom.yMin + 30) tops.push(i);
      else rest.push(i);
    }
    let moved = 0;
    const lo = to === 0 ? r + 2 : mx + r + 2;
    const hi = to === 0 ? mx - r - 2 : b.width - r - 2;
    const bandY = Math.min(40, Math.max(1, regTo.yMax - regTo.yMin - 2 * r));
    for (let k = 0; k < tops.length + rest.length && moved < budget; k++) {
      const i = k < tops.length ? tops[k] : rest[k - tops.length];
      this.x[i] = lo + this.rng() * Math.max(1, hi - lo);
      this.y[i] = regTo.yMin + r + this.rng() * bandY;
      this.vx[i] = 0;
      this.vy[i] = 0;
      moved++;
    }
    return moved;
  }

  /** One fixed step: Brownian forcing, integration, walls/membrane, collisions. */
  step(dt: number, tempFactor: number): void {
    if (!(dt > 0)) return;
    const vTh = this.thermalSpeed * Math.sqrt(Math.max(0.05, tempFactor));
    const decay = Math.exp(-dt / TAU);
    const noise = vTh * Math.SQRT1_2 * Math.sqrt(Math.max(0, 1 - decay * decay));
    const { x, y, vx, vy } = this;
    const mx = this.box.membraneX;
    for (let i = 0; i < this.n; i++) {
      vx[i] = vx[i] * decay + noise * gaussian(this.rng);
      vy[i] = vy[i] * decay + noise * gaussian(this.rng);
      if (mx !== null && PARTICLE_SPECIES[this.species[i]].passes) {
        const dx = x[i] - mx;
        if (dx > -PERMEATION_BAND && dx < PERMEATION_BAND) {
          // Push from both sides toward the membrane → net flow according to density difference
          vx[i] -= Math.sign(dx === 0 ? 1 : dx) * PERMEATION_BOOST * dt;
        }
      }
      x[i] += vx[i] * dt;
      y[i] += vy[i] * dt;
      this.confine(i);
    }
    this.resolveCollisions();
    // Kollisionen können Teilchen über die Membran/gem Wall drücken – erneut einengen
    for (let i = 0; i < this.n; i++) this.confine(i);
  }

  /** Keeps a particle inside walls, liquid surface and (if impermeable) behind the membrane. */
  confine(i: number): void {
    const r = PARTICLE_SPECIES[this.species[i]].radius;
    const b = this.box;
    // side walls
    if (this.x[i] < r) {
      this.x[i] = r;
      this.vx[i] = Math.abs(this.vx[i]);
    } else if (this.x[i] > b.width - r) {
      this.x[i] = b.width - r;
      this.vx[i] = -Math.abs(this.vx[i]);
    }
    // liquid surface and floor
    const reg = b.region(this.x[i]);
    if (this.y[i] < reg.yMin + r) {
      this.y[i] = reg.yMin + r;
      this.vy[i] = Math.abs(this.vy[i]);
    } else if (this.y[i] > reg.yMax - r) {
      this.y[i] = reg.yMax - r;
      this.vy[i] = -Math.abs(this.vy[i]);
    }
    // membrane
    const mx = b.membraneX;
    if (mx !== null && !PARTICLE_SPECIES[this.species[i]].passes) {
      const d = this.x[i] - mx;
      if (Math.abs(d) <= r + 2) {
        const s = d >= 0 ? 1 : -1;
        this.x[i] = mx + s * (r + 2);
        this.vx[i] = s * Math.abs(this.vx[i]);
      }
    }
  }

  /**
   * Elastic collisions between overlapping disks (uniform grid for neighbor search).
   * Impulse exchange conserves momentum and kinetic energy (tested).
   */
  resolveCollisions(): void {
    const { x, y, head, next, cols, rows, cellW, cellH } = this;
    head.fill(-1);
    for (let i = 0; i < this.n; i++) {
      const cx = Math.min(cols - 1, Math.max(0, Math.floor(x[i] / cellW)));
      const cy = Math.min(rows - 1, Math.max(0, Math.floor(y[i] / cellH)));
      const cell = cy * cols + cx;
      next[i] = head[cell];
      head[cell] = i;
    }
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        for (let i = head[cy * cols + cx]; i !== -1; i = next[i]) {
          // own cell (only later entries) + right/lower neighbors → each pair once
          for (let j = next[i]; j !== -1; j = next[j]) collidePair(this, i, j);
          if (cx + 1 < cols) for (let j = head[cy * cols + cx + 1]; j !== -1; j = next[j]) collidePair(this, i, j);
          if (cy + 1 < rows) {
            const below = (cy + 1) * cols;
            for (let j = head[below + cx]; j !== -1; j = next[j]) collidePair(this, i, j);
            if (cx + 1 < cols) for (let j = head[below + cx + 1]; j !== -1; j = next[j]) collidePair(this, i, j);
            if (cx > 0) for (let j = head[below + cx - 1]; j !== -1; j = next[j]) collidePair(this, i, j);
          }
        }
      }
    }
  }
}

function collidePair(sys: ParticleSystem, i: number, j: number): void {
  const ri = PARTICLE_SPECIES[sys.species[i]].radius;
  const rj = PARTICLE_SPECIES[sys.species[j]].radius;
  let dx = sys.x[j] - sys.x[i];
  let dy = sys.y[j] - sys.y[i];
  const minDist = ri + rj;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minDist * minDist || d2 === 0) return;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  const mi = PARTICLE_SPECIES[sys.species[i]].mass;
  const mj = PARTICLE_SPECIES[sys.species[j]].mass;
  const invI = 1 / mi;
  const invJ = 1 / mj;
  // positional correction (separate overlapping disks)
  const overlap = minDist - d;
  const corr = overlap / (invI + invJ);
  sys.x[i] -= nx * corr * invI;
  sys.y[i] -= ny * corr * invI;
  sys.x[j] += nx * corr * invJ;
  sys.y[j] += ny * corr * invJ;
  // A push may carry an impermeable particle across the membrane or out of the liquid: confine immediately
  sys.confine(i);
  sys.confine(j);
  // impulse: only if approaching
  const rvx = sys.vx[j] - sys.vx[i];
  const rvy = sys.vy[j] - sys.vy[i];
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return;
  const jImp = (-(1 + RESTITUTION) * vn) / (invI + invJ);
  sys.vx[i] -= jImp * nx * invI;
  sys.vy[i] -= jImp * ny * invI;
  sys.vx[j] += jImp * nx * invJ;
  sys.vy[j] += jImp * ny * invJ;
}

