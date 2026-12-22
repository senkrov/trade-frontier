import {
  CELL_WORLD_SIZE,
  type MicroBounds,
  type NaturalPond,
} from '../core';
import {
  attachOptionalPanner,
  createSeededRandom,
  createSharedNoiseBuffers,
  type SharedNoiseBuffers,
} from './sfxSynth';
import type { WorldAtmospherePhase } from './pastoralMusicEngine';

const EPSILON_GAIN = 0.0001;

export interface AmbientSpatialContext {
  /** SE coastal shoreline (+X / +Z) wave surf wash `[0..1]`. */
  readonly seaSurf: number;
  /** SW terracotta canyon (-X / +Z) warm airy breeze `[0..1]`. */
  readonly canyonBreeze: number;
  /** NW/NE mountain forest & granite cliff rustle/bird density `[0..1]`. */
  readonly forestDepth: number;
  /** Proximity & zoom near inland natural ponds `[0..1]`. */
  readonly pondProximity: number;
}

export const NEUTRAL_AMBIENT_SPATIAL_CONTEXT: AmbientSpatialContext = {
  seaSurf: 0,
  canyonBreeze: 0,
  forestDepth: 0,
  pondProximity: 0,
};

type GrassMicroBounds = Pick<
  MicroBounds,
  'grassMinMicroCol' | 'grassMinMicroRow' | 'grassMaxMicroCol' | 'grassMaxMicroRow'
>;

const DEFAULT_GRASS_BOUNDS: GrassMicroBounds = {
  grassMinMicroCol: 20,
  grassMinMicroRow: 20,
  grassMaxMicroCol: 79,
  grassMaxMicroRow: 79,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Pure deterministic 4-biome spatial ambience weights computed from camera focus `(focusX, focusZ)`,
 * camera zoom, inland ponds, and active clearing micro bounds (zero Three.js or DOM imports).
 */
export function computeAmbientSpatialContext(
  focusX: number,
  focusZ: number,
  zoom: number,
  ponds: readonly NaturalPond[] = [],
  bounds?: Partial<GrassMicroBounds>,
): AmbientSpatialContext {
  const fx = Number.isFinite(focusX) ? focusX : 25;
  const fz = Number.isFinite(focusZ) ? focusZ : 25;
  const safeZoom = Number.isFinite(zoom) ? zoom : 10.6;

  const effBounds: GrassMicroBounds = {
    grassMinMicroCol: bounds?.grassMinMicroCol ?? DEFAULT_GRASS_BOUNDS.grassMinMicroCol,
    grassMinMicroRow: bounds?.grassMinMicroRow ?? DEFAULT_GRASS_BOUNDS.grassMinMicroRow,
    grassMaxMicroCol: bounds?.grassMaxMicroCol ?? DEFAULT_GRASS_BOUNDS.grassMaxMicroCol,
    grassMaxMicroRow: bounds?.grassMaxMicroRow ?? DEFAULT_GRASS_BOUNDS.grassMaxMicroRow,
  };

  const grassMinX = effBounds.grassMinMicroCol * CELL_WORLD_SIZE;
  const grassMinZ = effBounds.grassMinMicroRow * CELL_WORLD_SIZE;

  // 1. SE coastal shoreline (+X/+Z) wave surf wash
  const rawCoast = smoothstep(48.0, 69.5, fx);
  const northCoastTaper = 1 - (1 - smoothstep(-14.0, 2.0, fz)) * 0.45;
  const seaSurf = clamp01(rawCoast * northCoastTaper);

  // 2. SW terracotta canyon (-X/+Z) warm airy breeze
  const rawCanyon = smoothstep(48.0, 69.5, fz);
  const seaOverride = smoothstep(69.0, 76.5, fx) * 0.7;
  const canyonBreeze = clamp01(rawCanyon * (1 - seaOverride));

  // 3. NW/NE mountain forest & granite cliff rustle + woodland birds
  const rimInto = Math.max(grassMinX - fx, grassMinZ - fz);
  const rawForest = smoothstep(-5.0, 5.5, rimInto);
  const forestSeaFade = 1 - smoothstep(68.0, 76.0, fx) * 0.9;
  const forestCanyonFade = 1 - smoothstep(69.5, 84.0, fz) * 0.85;
  const forestDepth = clamp01(rawForest * forestSeaFade * forestCanyonFade);

  // 4. Inland pond proximity (strongest when zoomed close over a pond)
  let pondProximity = 0;
  if (ponds.length > 0) {
    let minDist = Number.POSITIVE_INFINITY;
    for (const pond of ponds) {
      for (const cell of pond.cells) {
        const cx = (cell.col + 0.5) * CELL_WORLD_SIZE;
        const cz = (cell.row + 0.5) * CELL_WORLD_SIZE;
        const d = Math.hypot(fx - cx, fz - cz);
        if (d < minDist) minDist = d;
      }
    }
    if (Number.isFinite(minDist)) {
      const distFactor = 1 - smoothstep(1.5, 9.5, minDist);
      const zoomFactor = 0.42 + 0.58 * clamp01((safeZoom - 5.0) / (16.0 - 5.0));
      pondProximity = clamp01(distFactor * zoomFactor);
    }
  }

  return {
    seaSurf,
    canyonBreeze,
    forestDepth,
    pondProximity,
  };
}

function safeDisconnect(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore already-disconnected nodes
  }
}

function safeStop(node: AudioScheduledSourceNode | null | undefined): void {
  if (!node) return;
  try {
    node.stop();
  } catch {
    // Ignore already-stopped nodes
  }
}

function smoothParam(param: AudioParam, value: number, now: number, timeConstant: number): void {
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(value, now, timeConstant);
  } else {
    param.setValueAtTime(value, now);
  }
}

function birdActivityForPhase(phase: WorldAtmospherePhase): number {
  switch (phase) {
    case 'DAWN':
      return 1.0;
    case 'DAY':
      return 0.72;
    case 'DUSK':
      return 0.16;
    case 'NIGHT':
      return 0.0;
  }
}

function cricketActivityForPhase(phase: WorldAtmospherePhase): number {
  switch (phase) {
    case 'DAWN':
      return 0.08;
    case 'DAY':
      return 0.0;
    case 'DUSK':
      return 0.56;
    case 'NIGHT':
      return 1.0;
  }
}

function hearthActivityForPhase(phase: WorldAtmospherePhase): number {
  switch (phase) {
    case 'DAWN':
      return 0.12;
    case 'DAY':
      return 0.0;
    case 'DUSK':
      return 0.48;
    case 'NIGHT':
      return 0.85;
  }
}

interface BirdSyllable {
  readonly offsetSec: number;
  readonly startHz: number;
  readonly endHz: number;
  readonly durSec: number;
  readonly fmRateHz: number;
  readonly fmDepthHz: number;
}

const BIRD_MOTIFS: readonly (readonly BirdSyllable[])[] = [
  // Robin sweet ascending pair + gentle drop
  [
    { offsetSec: 0.0, startHz: 2350, endHz: 2950, durSec: 0.11, fmRateHz: 24, fmDepthHz: 45 },
    { offsetSec: 0.14, startHz: 3150, endHz: 2620, durSec: 0.13, fmRateHz: 18, fmDepthHz: 35 },
    { offsetSec: 0.31, startHz: 2800, endHz: 3420, durSec: 0.12, fmRateHz: 28, fmDepthHz: 50 },
  ],
  // Woodland wren playful 4-note triplet flutter
  [
    { offsetSec: 0.0, startHz: 2680, endHz: 3250, durSec: 0.075, fmRateHz: 36, fmDepthHz: 60 },
    { offsetSec: 0.09, startHz: 2920, endHz: 3520, durSec: 0.075, fmRateHz: 36, fmDepthHz: 65 },
    { offsetSec: 0.18, startHz: 3450, endHz: 2780, durSec: 0.105, fmRateHz: 26, fmDepthHz: 45 },
    { offsetSec: 0.31, startHz: 2900, endHz: 3120, durSec: 0.09, fmRateHz: 20, fmDepthHz: 30 },
  ],
  // Cozy thrush calm two-syllable call
  [
    { offsetSec: 0.0, startHz: 2180, endHz: 2560, durSec: 0.15, fmRateHz: 16, fmDepthHz: 28 },
    { offsetSec: 0.21, startHz: 2760, endHz: 2340, durSec: 0.17, fmRateHz: 14, fmDepthHz: 24 },
  ],
  // Meadow lark rising dawn trill
  [
    { offsetSec: 0.0, startHz: 2480, endHz: 3080, durSec: 0.095, fmRateHz: 32, fmDepthHz: 55 },
    { offsetSec: 0.115, startHz: 3160, endHz: 3660, durSec: 0.105, fmRateHz: 38, fmDepthHz: 65 },
    { offsetSec: 0.25, startHz: 3320, endHz: 2840, durSec: 0.14, fmRateHz: 22, fmDepthHz: 36 },
  ],
];

/**
 * Procedural living nature bed routed into `ambienceBus`:
 * - Continuous gentle meadow breeze (pink noise through slow LFO-modulated warm lowpass)
 * - 4-Biome spatial layers (`seaSurf`, `canyonBreeze`, `forestDepth`, `pondProximity`)
 * - Daytime woodland songbirds (boosted near NW/NE forests, brightest at DAWN)
 * - Soft band-passed pink-noise pond water laps & ripples (`350-900 Hz`, zero sine blips)
 * - Evening/night pastoral crickets + distant hearth ember warmth
 */
export class AmbientNatureEngine {
  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;
  private readonly buffers: SharedNoiseBuffers;
  private readonly rand: () => number;

  private breezeSource: AudioBufferSourceNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private breezeGain: GainNode | null = null;
  private breezeLfo: OscillatorNode | null = null;
  private breezeLfoGain: GainNode | null = null;

  private hearthSource: AudioBufferSourceNode | null = null;
  private hearthFilter: BiquadFilterNode | null = null;
  private hearthGain: GainNode | null = null;

  private surfSource: AudioBufferSourceNode | null = null;
  private surfFilter: BiquadFilterNode | null = null;
  private surfGain: GainNode | null = null;
  private surfLfo: OscillatorNode | null = null;
  private surfLfoGain: GainNode | null = null;

  private canyonSource: AudioBufferSourceNode | null = null;
  private canyonFilter: BiquadFilterNode | null = null;
  private canyonGain: GainNode | null = null;

  private forestSource: AudioBufferSourceNode | null = null;
  private forestFilter: BiquadFilterNode | null = null;
  private forestGain: GainNode | null = null;

  private readonly activeOneShots = new Set<AudioScheduledSourceNode>();

  private _spatialContext: AmbientSpatialContext = NEUTRAL_AMBIENT_SPATIAL_CONTEXT;
  private birdTimerSec: number;
  private pondTimerSec: number;
  private cricketTimerSec: number;
  private emberTimerSec: number;
  private bedStarted = false;
  private disposed = false;

  constructor(
    ctx: AudioContext,
    destination: AudioNode,
    sharedBuffers?: SharedNoiseBuffers,
  ) {
    this.ctx = ctx;
    this.destination = destination;
    this.buffers = sharedBuffers ?? createSharedNoiseBuffers(ctx);
    this.rand = createSeededRandom(0x5446_414d); // "TFAM"

    this.birdTimerSec = this.range(2.2, 4.6);
    this.pondTimerSec = this.range(3.5, 7.0);
    this.cricketTimerSec = this.range(2.6, 5.2);
    this.emberTimerSec = this.range(4.5, 9.0);
  }

  public get spatialContext(): AmbientSpatialContext {
    return this._spatialContext;
  }

  /** Updates the 4-biome spatial ambience weights smoothly (`[0..1]` per channel). */
  public setSpatialContext(ctx: AmbientSpatialContext): void {
    this._spatialContext = {
      seaSurf: clamp01(ctx.seaSurf),
      canyonBreeze: clamp01(ctx.canyonBreeze),
      forestDepth: clamp01(ctx.forestDepth),
      pondProximity: clamp01(ctx.pondProximity),
    };
  }

  /** Starts the continuous meadow breeze, hearth warmth, and spatial biome beds lazily. */
  public start(): void {
    if (this.disposed || this.bedStarted) return;
    this.bedStarted = true;

    const now = Math.max(0, Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0);

    // 1. Meadow breeze: looped pink noise -> lowpass (250..520Hz via 0.07Hz LFO) -> whisper gain
    const breezeSrc = this.ctx.createBufferSource();
    breezeSrc.buffer = this.buffers.pinkNoise;
    breezeSrc.loop = true;

    const breezeFilter = this.ctx.createBiquadFilter();
    breezeFilter.type = 'lowpass';
    breezeFilter.frequency.setValueAtTime(385, now);
    breezeFilter.Q.setValueAtTime(0.7, now);

    const breezeLfo = this.ctx.createOscillator();
    breezeLfo.type = 'sine';
    breezeLfo.frequency.setValueAtTime(0.07, now);

    const breezeLfoGain = this.ctx.createGain();
    breezeLfoGain.gain.setValueAtTime(135, now);
    breezeLfo.connect(breezeLfoGain);
    breezeLfoGain.connect(breezeFilter.frequency);

    const breezeGain = this.ctx.createGain();
    breezeGain.gain.setValueAtTime(EPSILON_GAIN, now);

    breezeSrc.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(this.destination);

    breezeSrc.start(now);
    breezeLfo.start(now);

    this.breezeSource = breezeSrc;
    this.breezeFilter = breezeFilter;
    this.breezeGain = breezeGain;
    this.breezeLfo = breezeLfo;
    this.breezeLfoGain = breezeLfoGain;

    // 2. Distant cozy hearth ember bed (silent in day, ultra-warm low glow at dusk/night)
    const hearthSrc = this.ctx.createBufferSource();
    hearthSrc.buffer = this.buffers.pinkNoise;
    hearthSrc.loop = true;

    const hearthFilter = this.ctx.createBiquadFilter();
    hearthFilter.type = 'lowpass';
    hearthFilter.frequency.setValueAtTime(240, now);
    hearthFilter.Q.setValueAtTime(0.9, now);

    const hearthGain = this.ctx.createGain();
    hearthGain.gain.setValueAtTime(EPSILON_GAIN, now);

    hearthSrc.connect(hearthFilter);
    hearthFilter.connect(hearthGain);
    hearthGain.connect(this.destination);

    hearthSrc.start(now, 0.73);

    this.hearthSource = hearthSrc;
    this.hearthFilter = hearthFilter;
    this.hearthGain = hearthGain;

    // 3. SE Coastal shoreline surf wash (pink noise -> wave-LFO lowpass 200..620Hz)
    const surfSrc = this.ctx.createBufferSource();
    surfSrc.buffer = this.buffers.pinkNoise;
    surfSrc.loop = true;

    const surfFilter = this.ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.setValueAtTime(410, now);
    surfFilter.Q.setValueAtTime(0.75, now);

    const surfLfo = this.ctx.createOscillator();
    surfLfo.type = 'sine';
    surfLfo.frequency.setValueAtTime(0.11, now);

    const surfLfoGain = this.ctx.createGain();
    surfLfoGain.gain.setValueAtTime(210, now);
    surfLfo.connect(surfLfoGain);
    surfLfoGain.connect(surfFilter.frequency);

    const surfGain = this.ctx.createGain();
    surfGain.gain.setValueAtTime(EPSILON_GAIN, now);

    surfSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(this.destination);

    surfSrc.start(now, 0.35);
    surfLfo.start(now);

    this.surfSource = surfSrc;
    this.surfFilter = surfFilter;
    this.surfGain = surfGain;
    this.surfLfo = surfLfo;
    this.surfLfoGain = surfLfoGain;

    // 4. SW Terracotta Canyon warm airy wind (pink noise -> warm 520Hz bandpass)
    const canyonSrc = this.ctx.createBufferSource();
    canyonSrc.buffer = this.buffers.pinkNoise;
    canyonSrc.loop = true;

    const canyonFilter = this.ctx.createBiquadFilter();
    canyonFilter.type = 'bandpass';
    canyonFilter.frequency.setValueAtTime(520, now);
    canyonFilter.Q.setValueAtTime(1.35, now);

    const canyonGain = this.ctx.createGain();
    canyonGain.gain.setValueAtTime(EPSILON_GAIN, now);

    canyonSrc.connect(canyonFilter);
    canyonFilter.connect(canyonGain);
    canyonGain.connect(this.destination);

    canyonSrc.start(now, 1.12);

    this.canyonSource = canyonSrc;
    this.canyonFilter = canyonFilter;
    this.canyonGain = canyonGain;

    // 5. NW/NE Mountain forest canopy leaf rustle (pink noise -> 940Hz soft bandpass)
    const forestSrc = this.ctx.createBufferSource();
    forestSrc.buffer = this.buffers.pinkNoise;
    forestSrc.loop = true;

    const forestFilter = this.ctx.createBiquadFilter();
    forestFilter.type = 'bandpass';
    forestFilter.frequency.setValueAtTime(940, now);
    forestFilter.Q.setValueAtTime(0.85, now);

    const forestGain = this.ctx.createGain();
    forestGain.gain.setValueAtTime(EPSILON_GAIN, now);

    forestSrc.connect(forestFilter);
    forestFilter.connect(forestGain);
    forestGain.connect(this.destination);

    forestSrc.start(now, 0.48);

    this.forestSource = forestSrc;
    this.forestFilter = forestFilter;
    this.forestGain = forestGain;
  }

  /**
   * Advances ambient wildlife, 4-biome beds, and pond ripple timers cleanly with zero leaks.
   * `zoomFactor` is expected in `[0.35, 1.0]`.
   */
  public update(
    dt: number,
    phase: WorldAtmospherePhase,
    zoomFactor: number,
    hasPonds: boolean,
    enabled = true,
  ): void {
    if (this.disposed) return;
    const safeDt = Number.isFinite(dt) ? clamp(dt, 0, 0.25) : 0;
    const zoom = clamp(zoomFactor, 0.35, 1.0);
    const now = Math.max(0, Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0);

    if (!enabled) {
      if (this.breezeGain) smoothParam(this.breezeGain.gain, EPSILON_GAIN, now, 0.15);
      if (this.hearthGain) smoothParam(this.hearthGain.gain, EPSILON_GAIN, now, 0.15);
      if (this.surfGain) smoothParam(this.surfGain.gain, EPSILON_GAIN, now, 0.15);
      if (this.canyonGain) smoothParam(this.canyonGain.gain, EPSILON_GAIN, now, 0.15);
      if (this.forestGain) smoothParam(this.forestGain.gain, EPSILON_GAIN, now, 0.15);
      return;
    }

    if (!this.bedStarted) {
      this.start();
    }

    const sp = this._spatialContext;
    const zoomScale = 0.65 + 0.35 * zoom;

    const breezeBase = phase === 'NIGHT' ? 0.03 : phase === 'DUSK' ? 0.036 : 0.042;
    const targetBreeze = breezeBase * (0.72 + 0.28 * zoom);
    if (this.breezeGain) {
      smoothParam(this.breezeGain.gain, targetBreeze, now, 0.35);
    }

    const hearthWeight = hearthActivityForPhase(phase);
    const targetHearth = hearthWeight > 0 ? 0.015 * hearthWeight * zoomScale : EPSILON_GAIN;
    if (this.hearthGain) {
      smoothParam(this.hearthGain.gain, targetHearth, now, 0.5);
    }

    const targetSurf = sp.seaSurf > 0.01 ? 0.048 * sp.seaSurf * zoomScale : EPSILON_GAIN;
    if (this.surfGain) {
      smoothParam(this.surfGain.gain, targetSurf, now, 0.45);
    }

    const targetCanyon = sp.canyonBreeze > 0.01 ? 0.038 * sp.canyonBreeze * zoomScale : EPSILON_GAIN;
    if (this.canyonGain) {
      smoothParam(this.canyonGain.gain, targetCanyon, now, 0.45);
    }

    const targetForest = sp.forestDepth > 0.01 ? 0.028 * sp.forestDepth * zoomScale : EPSILON_GAIN;
    if (this.forestGain) {
      smoothParam(this.forestGain.gain, targetForest, now, 0.45);
    }

    // 1. Woodland songbirds (DAWN / DAY, tapering at DUSK, boosted near NW/NE forest ridges)
    const baseBirdWeight = birdActivityForPhase(phase);
    if (baseBirdWeight > 0.01) {
      const forestBoost = 1 + 0.42 * sp.forestDepth;
      const effectiveWeight = clamp(baseBirdWeight * forestBoost, 0, 1.3);
      this.birdTimerSec -= safeDt * (1 + 0.35 * sp.forestDepth);
      if (this.birdTimerSec <= 0) {
        this.spawnSongbirdChirp(now + 0.02, effectiveWeight, zoom);
        this.birdTimerSec =
          phase === 'DAWN'
            ? this.range(4.2, 7.8)
            : phase === 'DAY'
              ? this.range(5.2, 10.8)
              : this.range(10.0, 16.5);
      }
    } else if (this.birdTimerSec < 2.0) {
      this.birdTimerSec = this.range(3.0, 6.0);
    }

    // 2. Soft band-passed pink-noise pond water laps & ripples (350-900 Hz)
    const pondWeight =
      sp.pondProximity > 0.02 ? sp.pondProximity : hasPonds ? 0.42 : 0;
    if (pondWeight > 0.01) {
      this.pondTimerSec -= safeDt * (0.85 + 0.65 * pondWeight);
      if (this.pondTimerSec <= 0) {
        this.spawnPondRipple(now + 0.02, zoom, pondWeight);
        this.pondTimerSec =
          sp.pondProximity > 0.45 ? this.range(3.2, 6.8) : this.range(5.8, 12.0);
      }
    }

    // 3. Evening & night pastoral crickets
    const cricketWeight = cricketActivityForPhase(phase);
    if (cricketWeight > 0.01) {
      this.cricketTimerSec -= safeDt;
      if (this.cricketTimerSec <= 0) {
        this.spawnCricketTrill(now + 0.02, cricketWeight, zoom);
        this.cricketTimerSec =
          phase === 'NIGHT'
            ? this.range(3.0, 6.8)
            : phase === 'DUSK'
              ? this.range(4.5, 9.0)
              : this.range(8.0, 13.0);
      }
    }

    // 4. Subtle distant hearth ember pop during dusk/night
    if (hearthWeight > 0.25) {
      this.emberTimerSec -= safeDt;
      if (this.emberTimerSec <= 0) {
        this.spawnHearthEmberPop(now + 0.02, hearthWeight, zoom);
        this.emberTimerSec = this.range(5.2, 11.5);
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    safeStop(this.breezeSource);
    safeStop(this.breezeLfo);
    safeStop(this.hearthSource);
    safeStop(this.surfSource);
    safeStop(this.surfLfo);
    safeStop(this.canyonSource);
    safeStop(this.forestSource);

    safeDisconnect(this.breezeSource);
    safeDisconnect(this.breezeFilter);
    safeDisconnect(this.breezeGain);
    safeDisconnect(this.breezeLfo);
    safeDisconnect(this.breezeLfoGain);
    safeDisconnect(this.hearthSource);
    safeDisconnect(this.hearthFilter);
    safeDisconnect(this.hearthGain);
    safeDisconnect(this.surfSource);
    safeDisconnect(this.surfFilter);
    safeDisconnect(this.surfGain);
    safeDisconnect(this.surfLfo);
    safeDisconnect(this.surfLfoGain);
    safeDisconnect(this.canyonSource);
    safeDisconnect(this.canyonFilter);
    safeDisconnect(this.canyonGain);
    safeDisconnect(this.forestSource);
    safeDisconnect(this.forestFilter);
    safeDisconnect(this.forestGain);

    for (const src of this.activeOneShots) {
      safeStop(src);
      safeDisconnect(src);
    }
    this.activeOneShots.clear();

    this.breezeSource = null;
    this.breezeFilter = null;
    this.breezeGain = null;
    this.breezeLfo = null;
    this.breezeLfoGain = null;
    this.hearthSource = null;
    this.hearthFilter = null;
    this.hearthGain = null;
    this.surfSource = null;
    this.surfFilter = null;
    this.surfGain = null;
    this.surfLfo = null;
    this.surfLfoGain = null;
    this.canyonSource = null;
    this.canyonFilter = null;
    this.canyonGain = null;
    this.forestSource = null;
    this.forestFilter = null;
    this.forestGain = null;
  }

  private range(min: number, max: number): number {
    return min + this.rand() * (max - min);
  }

  private trackSource(src: AudioScheduledSourceNode, onFinish?: () => void): void {
    this.activeOneShots.add(src);
    src.onended = () => {
      this.activeOneShots.delete(src);
      safeDisconnect(src);
      onFinish?.();
    };
  }

  private spawnSongbirdChirp(t0: number, weight: number, zoom: number): void {
    const motifIndex = Math.floor(this.rand() * BIRD_MOTIFS.length);
    const motif = BIRD_MOTIFS[motifIndex] ?? BIRD_MOTIFS[0];
    if (!motif) return;

    const pitchScale = this.range(0.92, 1.09);
    const pan = this.range(-0.6, 0.6);
    const baseGain = this.range(0.018, 0.03) * weight * (0.62 + 0.38 * zoom);

    const { input: panDest, disconnect: releasePan } = attachOptionalPanner(
      this.ctx,
      this.destination,
      pan,
      t0,
    );

    const softener = this.ctx.createBiquadFilter();
    softener.type = 'lowpass';
    softener.frequency.setValueAtTime(4100, t0);
    softener.Q.setValueAtTime(0.7, t0);
    softener.connect(panDest);

    motif.forEach((syl, idx) => {
      const isLast = idx === motif.length - 1;
      const start = t0 + syl.offsetSec;
      const end = start + syl.durSec;
      const startHz = clamp(syl.startHz * pitchScale, 2100, 3650);
      const endHz = clamp(syl.endHz * pitchScale, 2100, 3650);

      const carrier = this.ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(startHz, start);
      carrier.frequency.exponentialRampToValueAtTime(endHz, end);

      const mod = this.ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(syl.fmRateHz, start);

      const modGain = this.ctx.createGain();
      modGain.gain.setValueAtTime(syl.fmDepthHz, start);
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      const env = this.ctx.createGain();
      const attack = Math.min(0.015, syl.durSec * 0.22);
      env.gain.setValueAtTime(EPSILON_GAIN, start);
      env.gain.linearRampToValueAtTime(baseGain, start + attack);
      env.gain.exponentialRampToValueAtTime(EPSILON_GAIN, end);
      env.gain.linearRampToValueAtTime(0, end + 0.005);

      carrier.connect(env);
      env.connect(softener);

      this.trackSource(mod, () => {
        safeDisconnect(modGain);
      });
      this.trackSource(carrier, () => {
        safeDisconnect(env);
        if (isLast) {
          safeDisconnect(softener);
          releasePan();
        }
      });

      mod.start(start);
      carrier.start(start);
      mod.stop(end + 0.015);
      carrier.stop(end + 0.015);
    });
  }

  /**
   * Soft band-passed pink-noise pond water laps & ripples (`350-900 Hz`, zero sine/metallic blips).
   */
  private spawnPondRipple(t0: number, zoom: number, pondWeight: number): void {
    const pan = this.range(-0.4, 0.4);
    const scale = (0.45 + 0.55 * zoom) * (0.4 + 0.6 * pondWeight);
    const { input: panDest, disconnect: releasePan } = attachOptionalPanner(
      this.ctx,
      this.destination,
      pan,
      t0,
    );

    const rippleCount = this.rand() < 0.5 ? 2 : 3;
    for (let i = 0; i < rippleCount; i += 1) {
      const isLast = i === rippleCount - 1;
      const start = t0 + i * this.range(0.11, 0.17);
      const dur = this.range(0.2, 0.3);
      const startHz = this.range(640, 880);
      const endHz = this.range(360, 520);

      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.pinkNoise;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(startHz, start);
      bp.frequency.exponentialRampToValueAtTime(endHz, start + dur);
      bp.Q.setValueAtTime(this.range(1.7, 2.5), start);

      const gain = this.ctx.createGain();
      const peak = this.range(0.012, 0.02) * scale;
      gain.gain.setValueAtTime(EPSILON_GAIN, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.035);
      gain.gain.exponentialRampToValueAtTime(EPSILON_GAIN, start + dur);
      gain.gain.linearRampToValueAtTime(0, start + dur + 0.006);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(panDest);

      this.trackSource(src, () => {
        safeDisconnect(bp);
        safeDisconnect(gain);
        if (isLast) releasePan();
      });

      const offset = this.range(0, Math.max(0.01, this.buffers.pinkNoise.duration - dur - 0.05));
      src.start(start, offset, dur + 0.02);
    }
  }

  private spawnCricketTrill(t0: number, weight: number, zoom: number): void {
    const pan = this.range(-0.65, 0.65);
    const freq = this.range(3920, 4280);
    const pulses = Math.floor(this.range(3, 6));
    const pulseSpacing = this.range(0.048, 0.058);
    const totalDur = pulses * pulseSpacing + 0.05;
    const peakGain = this.range(0.011, 0.018) * weight * (0.65 + 0.35 * zoom);

    const { input: panDest, disconnect: releasePan } = attachOptionalPanner(
      this.ctx,
      this.destination,
      pan,
      t0,
    );

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, t0);
    bp.Q.setValueAtTime(3.8, t0);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(EPSILON_GAIN, t0);

    for (let i = 0; i < pulses; i += 1) {
      const pStart = t0 + i * pulseSpacing;
      const pPeak = pStart + 0.01;
      const pEnd = pStart + 0.038;
      env.gain.setValueAtTime(EPSILON_GAIN, pStart);
      env.gain.linearRampToValueAtTime(peakGain, pPeak);
      env.gain.exponentialRampToValueAtTime(EPSILON_GAIN, pEnd);
    }
    env.gain.linearRampToValueAtTime(0, t0 + totalDur + 0.005);

    osc.connect(bp);
    bp.connect(env);
    env.connect(panDest);

    this.trackSource(osc, () => {
      safeDisconnect(bp);
      safeDisconnect(env);
      releasePan();
    });

    osc.start(t0);
    osc.stop(t0 + totalDur + 0.015);
  }

  private spawnHearthEmberPop(t0: number, weight: number, zoom: number): void {
    const pan = this.range(-0.35, 0.35);
    const { input: panDest, disconnect: releasePan } = attachOptionalPanner(
      this.ctx,
      this.destination,
      pan,
      t0,
    );

    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers.pinkNoise;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(this.range(850, 1450), t0);
    filter.Q.setValueAtTime(2.6, t0);

    const gain = this.ctx.createGain();
    const peak = 0.014 * weight * (0.65 + 0.35 * zoom);
    gain.gain.setValueAtTime(EPSILON_GAIN, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + 0.005);
    gain.gain.exponentialRampToValueAtTime(EPSILON_GAIN, t0 + 0.032);
    gain.gain.linearRampToValueAtTime(0, t0 + 0.036);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panDest);

    this.trackSource(src, () => {
      safeDisconnect(filter);
      safeDisconnect(gain);
      releasePan();
    });

    const offset = this.range(0, Math.max(0.01, this.buffers.pinkNoise.duration - 0.1));
    src.start(t0, offset, 0.045);
  }
}
