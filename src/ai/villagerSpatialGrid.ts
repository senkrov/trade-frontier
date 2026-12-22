/**
 * Zero-GC 2D spatial perception grid, live wildlife sample pool, and world-event
 * pulse bus for `LiveVillagerSystem`.
 *
 * Uses flat preallocated typed arrays (`Int32Array` linked-list buckets + `Float32Array`
 * coordinates) and fixed object pools so steady-state frames perform zero heap allocations.
 */

export type WildlifeSampleKind = 'duck' | 'deer' | 'rabbit' | 'bird';

export interface WildlifeSample {
  x: number;
  y: number;
  z: number;
  kind: WildlifeSampleKind;
  calm: boolean;
}

export type WorldEventKind =
  | 'CONSTRUCTION_COMPLETE'
  | 'PANTRY_RESTOCKED'
  | 'FISH_CAUGHT'
  | 'CART_ARRIVED'
  | 'CART_DEPARTING';

export interface WorldEventPulse {
  kind: WorldEventKind;
  x: number;
  z: number;
  buildingId: string | null;
  remainingSec: number;
  initialTtlSec: number;
  id: number;
}

export interface NearbyWildlifeHit {
  found: boolean;
  x: number;
  y: number;
  z: number;
  dist: number;
  kind: WildlifeSampleKind;
  calm: boolean;
}

export interface NearbyEventHit {
  found: boolean;
  kind: WorldEventKind;
  x: number;
  z: number;
  dist: number;
  buildingId: string | null;
  id: number;
}

const DEFAULT_CELL_SIZE = 2.5;
const INITIAL_AGENT_CAPACITY = 128;
const INITIAL_CELL_CAPACITY = 1024; // 32x32 cells = 80x80u at 2.5u/cell
const MAX_WILDLIFE_SAMPLES = 96;
const MAX_WORLD_EVENTS = 16;
const EVENT_DEDUPE_RADIUS_SQ = 1.5 * 1.5;
const DIST_TIE_EPSILON_SQ = 1e-4;

export class VillagerSpatialGrid {
  public readonly cellSize: number;
  private readonly invCellSize: number;

  private minX = -32;
  private minZ = -32;
  private cols = 32;
  private rows = 32;
  private activeCells = 32 * 32;

  private cellHeads: Int32Array;
  private nextAgent: Int32Array;
  private agentX: Float32Array;
  private agentZ: Float32Array;
  private agentFrameStamp: Uint32Array;
  private agentCapacity: number;
  private frameStamp = 1;

  private readonly wildlifePool: WildlifeSample[];
  private wildlifeCount = 0;

  private readonly eventPool: WorldEventPulse[];
  private eventWriteCursor = 0;
  private nextEventId = 1;

  public constructor(cellSize = DEFAULT_CELL_SIZE, initialAgentCapacity = INITIAL_AGENT_CAPACITY) {
    this.cellSize = Number.isFinite(cellSize) && cellSize > 0.01 ? cellSize : DEFAULT_CELL_SIZE;
    this.invCellSize = 1 / this.cellSize;

    const cap = Math.max(16, Math.floor(initialAgentCapacity));
    this.agentCapacity = cap;

    this.cellHeads = new Int32Array(INITIAL_CELL_CAPACITY);
    this.cellHeads.fill(-1);

    this.nextAgent = new Int32Array(cap);
    this.nextAgent.fill(-1);

    this.agentX = new Float32Array(cap);
    this.agentZ = new Float32Array(cap);
    this.agentFrameStamp = new Uint32Array(cap);

    this.wildlifePool = new Array<WildlifeSample>(MAX_WILDLIFE_SAMPLES);
    for (let i = 0; i < MAX_WILDLIFE_SAMPLES; i++) {
      this.wildlifePool[i] = { x: 0, y: 0, z: 0, kind: 'duck', calm: true };
    }

    this.eventPool = new Array<WorldEventPulse>(MAX_WORLD_EVENTS);
    for (let i = 0; i < MAX_WORLD_EVENTS; i++) {
      this.eventPool[i] = {
        kind: 'CONSTRUCTION_COMPLETE',
        x: 0,
        z: 0,
        buildingId: null,
        remainingSec: 0,
        initialTtlSec: 0,
        id: 0,
      };
    }
  }

  /**
   * Ticks down active `WorldEventPulse` TTLs, updates spatial bounds, clears cell heads,
   * and ensures capacity for `agentCount` villagers without per-frame heap allocations.
   */
  public beginFrame(
    dtSeconds: number,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    agentCount: number,
  ): void {
    const dt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? dtSeconds : 0;
    if (dt > 0) {
      for (let i = 0; i < MAX_WORLD_EVENTS; i++) {
        const pulse = this.eventPool[i];
        if (pulse && pulse.remainingSec > 0) {
          pulse.remainingSec -= dt;
          if (pulse.remainingSec <= 0) {
            pulse.remainingSec = 0;
            pulse.buildingId = null;
          }
        }
      }
    }

    const loX = Number.isFinite(minX) ? minX : -32;
    const hiX = Number.isFinite(maxX) ? Math.max(loX, maxX) : loX + 64;
    const loZ = Number.isFinite(minZ) ? minZ : -32;
    const hiZ = Number.isFinite(maxZ) ? Math.max(loZ, maxZ) : loZ + 64;

    this.minX = loX;
    this.minZ = loZ;
    this.cols = Math.max(1, Math.ceil((hiX - loX) * this.invCellSize) + 1);
    this.rows = Math.max(1, Math.ceil((hiZ - loZ) * this.invCellSize) + 1);

    const totalCells = this.cols * this.rows;
    if (totalCells > this.cellHeads.length) {
      let nextCellCap = this.cellHeads.length;
      while (nextCellCap < totalCells) {
        nextCellCap *= 2;
      }
      this.cellHeads = new Int32Array(nextCellCap);
    }
    this.activeCells = totalCells;
    this.cellHeads.fill(-1, 0, totalCells);

    if (agentCount > this.agentCapacity) {
      this.ensureAgentCapacity(agentCount);
    }

    this.frameStamp = (this.frameStamp + 1) >>> 0;
    if (this.frameStamp === 0) {
      this.agentFrameStamp.fill(0);
      this.frameStamp = 1;
    }
  }

  /**
   * Inserts an agent index at `(x, z)` into the current frame's spatial grid.
   * Ignores duplicate insertions of the same `agentIdx` within the same frame to prevent list cycles.
   */
  public insertAgent(agentIdx: number, x: number, z: number): void {
    if (agentIdx < 0 || !Number.isFinite(x) || !Number.isFinite(z)) return;
    if (agentIdx >= this.agentCapacity) {
      this.ensureAgentCapacity(agentIdx + 1);
    }
    if (this.agentFrameStamp[agentIdx] === this.frameStamp) return;

    const col = this.clampCol(Math.floor((x - this.minX) * this.invCellSize));
    const row = this.clampRow(Math.floor((z - this.minZ) * this.invCellSize));
    const cell = row * this.cols + col;

    this.agentX[agentIdx] = x;
    this.agentZ[agentIdx] = z;
    this.nextAgent[agentIdx] = this.cellHeads[cell] ?? -1;
    this.cellHeads[cell] = agentIdx;
    this.agentFrameStamp[agentIdx] = this.frameStamp;
  }

  /**
   * Writes all agent indices within Euclidean `radius` of `(x, z)` into `outIndices`
   * (clearing `outIndices.length = 0` first) and returns the match count.
   */
  public queryNearbyAgents(
    x: number,
    z: number,
    radius: number,
    outIndices: number[],
    excludeIdx = -1,
  ): number {
    outIndices.length = 0;
    if (
      this.activeCells <= 0 ||
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !Number.isFinite(radius) ||
      radius < 0
    ) {
      return 0;
    }

    const minCol = this.clampCol(Math.floor((x - radius - this.minX) * this.invCellSize));
    const maxCol = this.clampCol(Math.floor((x + radius - this.minX) * this.invCellSize));
    const minRow = this.clampRow(Math.floor((z - radius - this.minZ) * this.invCellSize));
    const maxRow = this.clampRow(Math.floor((z + radius - this.minZ) * this.invCellSize));

    const rSq = radius * radius;
    const heads = this.cellHeads;
    const nexts = this.nextAgent;
    const xs = this.agentX;
    const zs = this.agentZ;
    const cols = this.cols;
    let count = 0;

    for (let row = minRow; row <= maxRow; row++) {
      const rowOffset = row * cols;
      for (let col = minCol; col <= maxCol; col++) {
        let idx = heads[rowOffset + col] ?? -1;
        while (idx !== -1) {
          if (idx !== excludeIdx) {
            const dx = (xs[idx] ?? 0) - x;
            const dz = (zs[idx] ?? 0) - z;
            if (dx * dx + dz * dz <= rSq) {
              outIndices.push(idx);
              count++;
            }
          }
          idx = nexts[idx] ?? -1;
        }
      }
    }

    return count;
  }

  public clearWildlife(): void {
    this.wildlifeCount = 0;
  }

  /**
   * Records a live wildlife sample into the preallocated 96-slot pool (zero allocations).
   */
  public pushWildlife(
    kind: WildlifeSampleKind,
    x: number,
    y: number,
    z: number,
    calm: boolean,
  ): void {
    if (this.wildlifeCount >= MAX_WILDLIFE_SAMPLES) return;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;

    const slot = this.wildlifePool[this.wildlifeCount];
    if (!slot) return;
    slot.kind = kind;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.calm = calm;
    this.wildlifeCount++;
  }

  public getWildlifeCount(): number {
    return this.wildlifeCount;
  }

  public getWildlifeAt(idx: number): Readonly<WildlifeSample> | null {
    if (idx < 0 || idx >= this.wildlifeCount) return null;
    return this.wildlifePool[idx] ?? null;
  }

  /**
   * Finds the nearest live wildlife sample in `[minDist, maxDist]` (2D XZ distance)
   * matching `requireCalm`, writes into `outHit`, and returns `outHit.found`.
   */
  public findNearestWildlife(
    x: number,
    z: number,
    minDist: number,
    maxDist: number,
    requireCalm: boolean,
    outHit: NearbyWildlifeHit,
  ): boolean {
    outHit.found = false;
    outHit.dist = Number.POSITIVE_INFINITY;

    if (
      this.wildlifeCount <= 0 ||
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !Number.isFinite(minDist) ||
      !Number.isFinite(maxDist)
    ) {
      return false;
    }

    const loDist = minDist > 0 ? minDist : 0;
    if (maxDist < loDist) return false;

    const minSq = loDist * loDist;
    const maxSq = maxDist * maxDist;
    let bestDistSq = Number.POSITIVE_INFINITY;
    let bestSample: WildlifeSample | null = null;

    for (let i = 0; i < this.wildlifeCount; i++) {
      const sample = this.wildlifePool[i];
      if (!sample) continue;
      if (requireCalm && !sample.calm) continue;

      const dx = sample.x - x;
      const dz = sample.z - z;
      const distSq = dx * dx + dz * dz;
      if (distSq < minSq || distSq > maxSq) continue;

      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestSample = sample;
      }
    }

    if (!bestSample) return false;

    outHit.found = true;
    outHit.x = bestSample.x;
    outHit.y = bestSample.y;
    outHit.z = bestSample.z;
    outHit.dist = Math.sqrt(bestDistSq);
    outHit.kind = bestSample.kind;
    outHit.calm = bestSample.calm;
    return true;
  }

  /**
   * Emits a world-event pulse into the 16-slot ring buffer, refreshing an active
   * matching slot (`kind` & `buildingId` within 1.5u) to prevent duplicates, and
   * returns the monotonic pulse `id`.
   */
  public emitWorldEvent(
    kind: WorldEventKind,
    x: number,
    z: number,
    buildingId: string | null = null,
    ttlSec = 6.0,
  ): number {
    const safeX = Number.isFinite(x) ? x : 0;
    const safeZ = Number.isFinite(z) ? z : 0;
    const safeTtl = Number.isFinite(ttlSec) && ttlSec > 0 ? ttlSec : 0;

    // Deduplicate against an existing active pulse of the same kind & building within 1.5u.
    for (let i = 0; i < MAX_WORLD_EVENTS; i++) {
      const existing = this.eventPool[i];
      if (!existing || existing.remainingSec <= 0) continue;
      if (existing.kind !== kind || existing.buildingId !== buildingId) continue;

      const dx = existing.x - safeX;
      const dz = existing.z - safeZ;
      if (dx * dx + dz * dz <= EVENT_DEDUPE_RADIUS_SQ) {
        const id = this.nextEventId++;
        existing.x = safeX;
        existing.z = safeZ;
        existing.remainingSec = safeTtl;
        existing.initialTtlSec = safeTtl;
        existing.id = id;
        return id;
      }
    }

    // Prefer an expired slot starting from the ring cursor; otherwise evict the oldest active pulse.
    let targetIdx = -1;
    for (let offset = 0; offset < MAX_WORLD_EVENTS; offset++) {
      const idx = (this.eventWriteCursor + offset) % MAX_WORLD_EVENTS;
      const candidate = this.eventPool[idx];
      if (candidate && candidate.remainingSec <= 0) {
        targetIdx = idx;
        break;
      }
    }

    if (targetIdx === -1) {
      let oldestId = Number.POSITIVE_INFINITY;
      targetIdx = this.eventWriteCursor;
      for (let i = 0; i < MAX_WORLD_EVENTS; i++) {
        const candidate = this.eventPool[i];
        if (candidate && candidate.id < oldestId) {
          oldestId = candidate.id;
          targetIdx = i;
        }
      }
    }

    const id = this.nextEventId++;
    const slot = this.eventPool[targetIdx];
    if (slot) {
      slot.kind = kind;
      slot.x = safeX;
      slot.z = safeZ;
      slot.buildingId = buildingId;
      slot.remainingSec = safeTtl;
      slot.initialTtlSec = safeTtl;
      slot.id = id;
    }
    this.eventWriteCursor = (targetIdx + 1) % MAX_WORLD_EVENTS;
    return id;
  }

  /**
   * Finds the nearest active `WorldEventPulse` (breaking equal-distance ties in favor
   * of the newest pulse) with `pulse.id > minEventId` within `maxRadius`.
   */
  public findNearestWorldEvent(
    x: number,
    z: number,
    maxRadius: number,
    outHit: NearbyEventHit,
    minEventId = 0,
  ): boolean {
    outHit.found = false;
    outHit.dist = Number.POSITIVE_INFINITY;
    outHit.buildingId = null;
    outHit.id = 0;

    if (
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !Number.isFinite(maxRadius) ||
      maxRadius < 0
    ) {
      return false;
    }

    const maxSq = maxRadius * maxRadius;
    let bestDistSq = Number.POSITIVE_INFINITY;
    let bestPulse: WorldEventPulse | null = null;

    for (let i = 0; i < MAX_WORLD_EVENTS; i++) {
      const pulse = this.eventPool[i];
      if (!pulse || pulse.remainingSec <= 0 || pulse.id <= minEventId) continue;

      const dx = pulse.x - x;
      const dz = pulse.z - z;
      const distSq = dx * dx + dz * dz;
      if (distSq > maxSq) continue;

      if (
        !bestPulse ||
        distSq < bestDistSq - DIST_TIE_EPSILON_SQ ||
        (Math.abs(distSq - bestDistSq) <= DIST_TIE_EPSILON_SQ && pulse.id > bestPulse.id)
      ) {
        bestDistSq = distSq;
        bestPulse = pulse;
      }
    }

    if (!bestPulse) return false;

    outHit.found = true;
    outHit.kind = bestPulse.kind;
    outHit.x = bestPulse.x;
    outHit.z = bestPulse.z;
    outHit.dist = Math.sqrt(bestDistSq);
    outHit.buildingId = bestPulse.buildingId;
    outHit.id = bestPulse.id;
    return true;
  }

  /**
   * Clears all grid cells, live wildlife samples, and active world-event pulses.
   */
  public reset(): void {
    this.cellHeads.fill(-1);
    this.nextAgent.fill(-1);
    this.agentFrameStamp.fill(0);
    this.frameStamp = 1;
    this.wildlifeCount = 0;
    this.eventWriteCursor = 0;

    for (let i = 0; i < MAX_WORLD_EVENTS; i++) {
      const pulse = this.eventPool[i];
      if (pulse) {
        pulse.remainingSec = 0;
        pulse.initialTtlSec = 0;
        pulse.id = 0;
        pulse.buildingId = null;
        pulse.x = 0;
        pulse.z = 0;
      }
    }
  }

  private clampCol(col: number): number {
    if (col <= 0) return 0;
    const maxCol = this.cols - 1;
    return col >= maxCol ? maxCol : col;
  }

  private clampRow(row: number): number {
    if (row <= 0) return 0;
    const maxRow = this.rows - 1;
    return row >= maxRow ? maxRow : row;
  }

  private ensureAgentCapacity(requiredCount: number): void {
    if (requiredCount <= this.agentCapacity) return;

    let nextCap = Math.max(16, this.agentCapacity);
    while (nextCap < requiredCount) {
      nextCap *= 2;
    }

    const newNext = new Int32Array(nextCap);
    newNext.fill(-1);
    newNext.set(this.nextAgent);

    const newX = new Float32Array(nextCap);
    newX.set(this.agentX);

    const newZ = new Float32Array(nextCap);
    newZ.set(this.agentZ);

    const newStamp = new Uint32Array(nextCap);
    newStamp.set(this.agentFrameStamp);

    this.nextAgent = newNext;
    this.agentX = newX;
    this.agentZ = newZ;
    this.agentFrameStamp = newStamp;
    this.agentCapacity = nextCap;
  }
}
