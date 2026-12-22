export type SfxId =
  | 'ui_tap'
  | 'ui_open'
  | 'ui_close'
  | 'ui_select'
  | 'ui_error'
  | 'place_building'
  | 'move_building'
  | 'place_dirt'
  | 'place_cobble'
  | 'place_wood'
  | 'build_complete'
  | 'collect'
  | 'collect_big'
  | 'demolish'
  | 'bakery_queue'
  | 'workshop_start'
  | 'worker_assign'
  | 'worker_unassign'
  | 'exchange_trade'
  | 'tree_fall'
  | 'boulder_crumble'
  | 'work_wood'
  | 'work_stone'
  | 'work_wheat'
  | 'work_wool'
  | 'work_water'
  | 'plant_seed'
  | 'livestock_buy'
  | 'livestock_feed'
  | 'livestock_breed'
  | 'pantry_stock'
  | 'fishing_splash'
  | 'mayor_level_up'
  | 'villager_greet'
  | 'wagon_arrive'
  | 'wagon_depart'
  | 'wagon_page_skip'
  | 'animal_chicken'
  | 'animal_sheep'
  | 'animal_cow'
  | 'animal_pig';

export const ALL_SFX_IDS: readonly SfxId[] = [
  'ui_tap',
  'ui_open',
  'ui_close',
  'ui_select',
  'ui_error',
  'place_building',
  'move_building',
  'place_dirt',
  'place_cobble',
  'place_wood',
  'build_complete',
  'collect',
  'collect_big',
  'demolish',
  'bakery_queue',
  'workshop_start',
  'worker_assign',
  'worker_unassign',
  'exchange_trade',
  'tree_fall',
  'boulder_crumble',
  'work_wood',
  'work_stone',
  'work_wheat',
  'work_wool',
  'work_water',
  'plant_seed',
  'livestock_buy',
  'livestock_feed',
  'livestock_breed',
  'pantry_stock',
  'fishing_splash',
  'mayor_level_up',
  'villager_greet',
  'wagon_arrive',
  'wagon_depart',
  'wagon_page_skip',
  'animal_chicken',
  'animal_sheep',
  'animal_cow',
  'animal_pig',
] as const;

export const MIN_COOLDOWN_MS: Readonly<Record<SfxId, number>> = {
  ui_tap: 35,
  ui_open: 75,
  ui_close: 75,
  ui_select: 45,
  ui_error: 110,
  place_building: 90,
  move_building: 80,
  place_dirt: 45,
  place_cobble: 45,
  place_wood: 50,
  build_complete: 180,
  collect: 60,
  collect_big: 110,
  demolish: 130,
  bakery_queue: 70,
  workshop_start: 85,
  worker_assign: 60,
  worker_unassign: 60,
  exchange_trade: 180,
  tree_fall: 140,
  boulder_crumble: 140,
  work_wood: 220,
  work_stone: 240,
  work_wheat: 280,
  work_wool: 280,
  work_water: 260,
  plant_seed: 55,
  livestock_buy: 110,
  livestock_feed: 85,
  livestock_breed: 140,
  pantry_stock: 70,
  fishing_splash: 95,
  mayor_level_up: 260,
  villager_greet: 320,
  wagon_arrive: 450,
  wagon_depart: 450,
  wagon_page_skip: 85,
  animal_chicken: 220,
  animal_sheep: 280,
  animal_cow: 340,
  animal_pig: 240,
};

/** Maximum concurrent world-work foley hits allowed per rolling 1-second window. */
export const MAX_WORLD_FOLEY_PER_SEC = 3;

const WORK_FOLEY_SET: ReadonlySet<SfxId> = new Set<SfxId>([
  'work_wood',
  'work_stone',
  'work_wheat',
  'work_wool',
  'work_water',
]);

export function isWorkFoleySfx(id: SfxId): boolean {
  return WORK_FOLEY_SET.has(id);
}

/** Shared pre-generated noise buffers allocated once per AudioContext. */
export interface SharedNoiseBuffers {
  readonly whiteNoise: AudioBuffer;
  readonly pinkNoise: AudioBuffer;
}

const EPSILON_GAIN = 0.0001;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Deterministic Mulberry32 PRNG for reproducible noise synthesis & organic humanization. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates reusable `whiteNoise` (1.5s) and seamlessly loopable `pinkNoise` (2.0s)
 * buffers once on AudioContext initialization so runtime playback has zero buffer allocations.
 */
export function createSharedNoiseBuffers(ctx: AudioContext): SharedNoiseBuffers {
  const sampleRate = Math.max(8000, Math.round(ctx.sampleRate || 44100));
  const rand = createSeededRandom(0x5446_4e4f); // "TFNO"

  // 1. White noise (1.5s)
  const whiteLength = Math.max(1, Math.round(sampleRate * 1.5));
  const whiteNoise = ctx.createBuffer(1, whiteLength, sampleRate);
  const whiteData = whiteNoise.getChannelData(0);
  for (let i = 0; i < whiteLength; i += 1) {
    whiteData[i] = (rand() * 2 - 1) * 0.85;
  }

  // 2. Pink noise (2.0s) via Paul Kellet 7-pole approximation with seamless loop wrap crossfade
  const pinkLength = Math.max(1, Math.round(sampleRate * 2.0));
  const pinkNoise = ctx.createBuffer(1, pinkLength, sampleRate);
  const pinkData = pinkNoise.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  // Warm up filter state so sample 0 starts in steady-state pink spectrum
  for (let i = 0; i < 64; i += 1) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    b6 = w * 0.115926;
  }

  let peak = 0.001;
  for (let i = 0; i < pinkLength; i += 1) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    const sample = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    pinkData[i] = sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }

  const norm = 0.82 / peak;
  for (let i = 0; i < pinkLength; i += 1) {
    pinkData[i] = (pinkData[i] ?? 0) * norm;
  }

  // Seamless ~40ms end-to-start loop crossfade so continuous meadow breeze never clicks
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.04), Math.floor(pinkLength / 8));
  for (let i = 0; i < fadeSamples; i += 1) {
    const alpha = i / fadeSamples;
    const tailIdx = pinkLength - fadeSamples + i;
    const tailSample = pinkData[tailIdx] ?? 0;
    const headSample = pinkData[i] ?? 0;
    pinkData[tailIdx] = tailSample * (1 - alpha) + headSample * alpha;
  }

  return { whiteNoise, pinkNoise };
}

/**
 * Safely wraps a destination with optional stereo panning when `StereoPannerNode` is available.
 * Returns the input node to connect into and a cleanup callback invoked when the voice finishes.
 */
export function attachOptionalPanner(
  ctx: AudioContext,
  destination: AudioNode,
  pan: number,
  startTime: number,
): { readonly input: AudioNode; readonly disconnect: () => void } {
  const clampedPan = clamp(pan, -1, 1);
  if (Math.abs(clampedPan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clampedPan, startTime);
    panner.connect(destination);
    return {
      input: panner,
      disconnect: () => {
        try {
          panner.disconnect();
        } catch {
          // Ignore already-disconnected nodes
        }
      },
    };
  }
  return {
    input: destination,
    disconnect: () => {},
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

interface ToneOptions {
  readonly type: OscillatorType;
  readonly startFreq: number;
  readonly endFreq?: number;
  readonly startTime: number;
  readonly attack: number;
  readonly duration: number;
  readonly gain: number;
  readonly filterType?: BiquadFilterType;
  readonly filterStartHz?: number;
  readonly filterEndHz?: number;
  readonly filterQ?: number;
}

interface NoiseOptions {
  readonly buffer: AudioBuffer;
  readonly startTime: number;
  readonly attack: number;
  readonly duration: number;
  readonly gain: number;
  readonly filterType: BiquadFilterType;
  readonly filterStartHz: number;
  readonly filterEndHz?: number;
  readonly filterQ?: number;
  readonly offsetSeconds?: number;
}

/**
 * Handcrafted Web Audio tactile SFX synthesizer for Trade Frontier.
 * Warm wooden, ceramic, earthen, and pastoral acoustic sounds with per-SFX cooldowns,
 * global world-foley rate limiting (<= 3/sec), subtle pitch/filter humanization,
 * and click-free envelopes.
 */
export class SfxSynth {
  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;
  private readonly buffers: SharedNoiseBuffers;
  private readonly rand: () => number;
  private readonly lastPlayedMs = new Map<SfxId, number>();
  private readonly workFoleyTimestampsMs: number[] = [];

  constructor(
    ctx: AudioContext,
    destination: AudioNode,
    sharedBuffers?: SharedNoiseBuffers,
  ) {
    this.ctx = ctx;
    this.destination = destination;
    this.buffers = sharedBuffers ?? createSharedNoiseBuffers(ctx);
    this.rand = createSeededRandom(0x5446_5346); // "TFSF"
  }

  public get noiseBuffers(): SharedNoiseBuffers {
    return this.buffers;
  }

  /**
   * Triggers a handcrafted SFX if cooldown and global world-foley caps permit.
   * Returns `true` when audio nodes were scheduled, `false` when suppressed or muted.
   */
  public play(id: SfxId, volumeScale = 1, pan = 0, pitchMultiplier = 1): boolean {
    const vol = clamp(volumeScale, 0, 1);
    if (vol <= 0.001) return false;

    const nowSec = Math.max(0, Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0);
    const nowMs = nowSec * 1000;

    // 1. Per-SFX cooldown guard
    const minCooldown = MIN_COOLDOWN_MS[id];
    const lastMs = this.lastPlayedMs.get(id);
    if (lastMs !== undefined && nowMs - lastMs < minCooldown) {
      return false;
    }

    // 2. Global rolling 1-second cap on ambient villager work foley (<= 3/sec)
    if (isWorkFoleySfx(id)) {
      while (
        this.workFoleyTimestampsMs.length > 0 &&
        nowMs - (this.workFoleyTimestampsMs[0] ?? 0) >= 1000
      ) {
        this.workFoleyTimestampsMs.shift();
      }
      if (this.workFoleyTimestampsMs.length >= MAX_WORLD_FOLEY_PER_SEC) {
        return false;
      }
      this.workFoleyTimestampsMs.push(nowMs);
    }

    this.lastPlayedMs.set(id, nowMs);

    const t0 = nowSec + 0.002;
    const p = clamp(pan, -1, 1);

    switch (id) {
      case 'ui_tap':
        this.playUiTap(t0, vol, p);
        break;
      case 'ui_open':
        this.playUiChime(t0, 587.33, 880.0, 0.058, 2800, vol, p);
        break;
      case 'ui_close':
        this.playUiChime(t0, 880.0, 587.33, 0.054, 2200, vol * 0.9, p);
        break;
      case 'ui_select':
        this.playUiSelect(t0, vol, p);
        break;
      case 'ui_error':
        this.playUiError(t0, vol, p);
        break;
      case 'place_building':
        this.playPlaceBuilding(t0, vol, p, false);
        break;
      case 'move_building':
        this.playPlaceBuilding(t0, vol * 0.88, p, true);
        break;
      case 'place_dirt':
        this.playPlaceDirt(t0, vol, p);
        break;
      case 'place_cobble':
        this.playPlaceCobble(t0, vol, p);
        break;
      case 'place_wood':
        this.playPlaceWood(t0, vol, p);
        break;
      case 'build_complete':
        this.playBuildComplete(t0, vol, p);
        break;
      case 'collect':
        this.playCollect(t0, vol, p, false);
        break;
      case 'collect_big':
        this.playCollect(t0, vol, p, true);
        break;
      case 'demolish':
        this.playDemolish(t0, vol, p);
        break;
      case 'bakery_queue':
        this.playBakeryQueue(t0, vol, p);
        break;
      case 'workshop_start':
        this.playWorkshopStart(t0, vol, p);
        break;
      case 'worker_assign':
        this.playWorkerFlute(t0, 659.25, 880.0, vol, p);
        break;
      case 'worker_unassign':
        this.playWorkerFlute(t0, 880.0, 659.25, vol * 0.9, p);
        break;
      case 'exchange_trade':
        this.playExchangeTrade(t0, vol, p);
        break;
      case 'tree_fall':
        this.playTreeFall(t0, vol, p);
        break;
      case 'boulder_crumble':
        this.playBoulderCrumble(t0, vol, p);
        break;
      case 'work_wood':
        this.playWorkWood(t0, vol, p);
        break;
      case 'work_stone':
        this.playWorkStone(t0, vol, p);
        break;
      case 'work_wheat':
        this.playWorkWheat(t0, vol, p);
        break;
      case 'work_wool':
        this.playWorkWool(t0, vol, p);
        break;
      case 'work_water':
        this.playWorkWater(t0, vol, p);
        break;
      case 'plant_seed':
        this.playPlantSeed(t0, vol, p);
        break;
      case 'livestock_buy':
        this.playLivestockBuy(t0, vol, p);
        break;
      case 'livestock_feed':
        this.playLivestockFeed(t0, vol, p);
        break;
      case 'livestock_breed':
        this.playLivestockBreed(t0, vol, p);
        break;
      case 'pantry_stock':
        this.playPantryStock(t0, vol, p);
        break;
      case 'fishing_splash':
        this.playFishingSplash(t0, vol, p);
        break;
      case 'mayor_level_up':
        this.playMayorLevelUp(t0, vol, p);
        break;
      case 'villager_greet':
        this.playVillagerGreet(t0, vol, p, clamp(pitchMultiplier, 0.84, 1.2));
        break;
      case 'wagon_arrive':
        this.playWagonArrive(t0, vol, p);
        break;
      case 'wagon_depart':
        this.playWagonDepart(t0, vol, p);
        break;
      case 'wagon_page_skip':
        this.playWagonPageSkip(t0, vol, p, clamp(pitchMultiplier, 0.78, 1.35));
        break;
      case 'animal_chicken':
        this.playAnimalChicken(t0, vol, p, clamp(pitchMultiplier, 0.72, 1.65));
        break;
      case 'animal_sheep':
        this.playAnimalSheep(t0, vol, p, clamp(pitchMultiplier, 0.72, 1.6));
        break;
      case 'animal_cow':
        this.playAnimalCow(t0, vol, p, clamp(pitchMultiplier, 0.72, 1.55));
        break;
      case 'animal_pig':
        this.playAnimalPig(t0, vol, p, clamp(pitchMultiplier, 0.72, 1.65));
        break;
    }

    return true;
  }

  /** Resets cooldown tracking (useful on visibility resume or testing). */
  public resetCooldowns(): void {
    this.lastPlayedMs.clear();
    this.workFoleyTimestampsMs.length = 0;
  }

  private humanize(base: number, amount = 0.05): number {
    return base * (1 + (this.rand() * 2 - 1) * amount);
  }

  private randomNoiseOffset(buffer: AudioBuffer, spanSeconds: number): number {
    const maxOffset = Math.max(0, buffer.duration - spanSeconds - 0.05);
    return maxOffset > 0 ? this.rand() * maxOffset : 0;
  }

  private spawnTone(target: AudioNode, opts: ToneOptions, onDone?: () => void): void {
    const osc = this.ctx.createOscillator();
    const gainNode = this.ctx.createGain();
    let filter: BiquadFilterNode | null = null;

    const t0 = opts.startTime;
    const attack = Math.max(0.004, opts.attack);
    const dur = Math.max(attack + 0.012, opts.duration);
    const tEnd = t0 + dur;
    const peakGain = Math.max(EPSILON_GAIN * 2, opts.gain);

    osc.type = opts.type;
    osc.frequency.setValueAtTime(Math.max(20, opts.startFreq), t0);
    if (opts.endFreq !== undefined && Math.abs(opts.endFreq - opts.startFreq) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), tEnd);
    }

    gainNode.gain.setValueAtTime(EPSILON_GAIN, t0);
    gainNode.gain.linearRampToValueAtTime(peakGain, t0 + attack);
    gainNode.gain.exponentialRampToValueAtTime(EPSILON_GAIN, tEnd);
    gainNode.gain.linearRampToValueAtTime(0, tEnd + 0.005);

    if (opts.filterType && opts.filterStartHz !== undefined) {
      filter = this.ctx.createBiquadFilter();
      filter.type = opts.filterType;
      filter.Q.setValueAtTime(opts.filterQ ?? 0.9, t0);
      filter.frequency.setValueAtTime(Math.max(40, opts.filterStartHz), t0);
      if (opts.filterEndHz !== undefined && Math.abs(opts.filterEndHz - opts.filterStartHz) > 1) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.filterEndHz), tEnd);
      }
      osc.connect(filter);
      filter.connect(gainNode);
    } else {
      osc.connect(gainNode);
    }

    gainNode.connect(target);
    osc.onended = () => {
      safeDisconnect(osc);
      safeDisconnect(filter);
      safeDisconnect(gainNode);
      onDone?.();
    };

    osc.start(t0);
    osc.stop(tEnd + 0.015);
  }

  private spawnNoise(target: AudioNode, opts: NoiseOptions, onDone?: () => void): void {
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gainNode = this.ctx.createGain();

    const t0 = opts.startTime;
    const attack = Math.max(0.004, opts.attack);
    const dur = Math.max(attack + 0.01, opts.duration);
    const tEnd = t0 + dur;
    const peakGain = Math.max(EPSILON_GAIN * 2, opts.gain);

    src.buffer = opts.buffer;
    filter.type = opts.filterType;
    filter.Q.setValueAtTime(opts.filterQ ?? 1.0, t0);
    filter.frequency.setValueAtTime(Math.max(50, opts.filterStartHz), t0);
    if (opts.filterEndHz !== undefined && Math.abs(opts.filterEndHz - opts.filterStartHz) > 1) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(50, opts.filterEndHz), tEnd);
    }

    gainNode.gain.setValueAtTime(EPSILON_GAIN, t0);
    gainNode.gain.linearRampToValueAtTime(peakGain, t0 + attack);
    gainNode.gain.exponentialRampToValueAtTime(EPSILON_GAIN, tEnd);
    gainNode.gain.linearRampToValueAtTime(0, tEnd + 0.005);

    src.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(target);

    src.onended = () => {
      safeDisconnect(src);
      safeDisconnect(filter);
      safeDisconnect(gainNode);
      onDone?.();
    };

    const offset = opts.offsetSeconds ?? this.randomNoiseOffset(opts.buffer, dur + 0.03);
    src.start(t0, offset, dur + 0.02);
  }

  private withPan(
    t0: number,
    pan: number,
    build: (dest: AudioNode, release: () => void) => void,
  ): void {
    const { input, disconnect } = attachOptionalPanner(this.ctx, this.destination, pan, t0);
    build(input, disconnect);
  }

  private playUiTap(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      const f0 = this.humanize(760, 0.045);
      this.spawnTone(
        dest,
        {
          type: 'sine',
          startFreq: f0,
          endFreq: f0 * 0.51,
          startTime: t0,
          attack: 0.004,
          duration: 0.044,
          gain: 0.11 * vol,
        },
        release,
      );
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.004,
        duration: 0.022,
        gain: 0.06 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(1620, 0.05),
        filterQ: 2.2,
      });
    });
  }

  private playUiChime(
    t0: number,
    freqA: number,
    freqB: number,
    stagger: number,
    cutoffHz: number,
    vol: number,
    pan: number,
  ): void {
    this.withPan(t0, pan, (dest, release) => {
      const fA = this.humanize(freqA, 0.025);
      const fB = this.humanize(freqB, 0.025);
      this.spawnMarimbaNote(dest, t0, fA, 0.105, 0.11 * vol, cutoffHz);
      this.spawnMarimbaNote(dest, t0 + stagger, fB, 0.125, 0.125 * vol, cutoffHz, release);
    });
  }

  private spawnMarimbaNote(
    dest: AudioNode,
    t0: number,
    freq: number,
    duration: number,
    gain: number,
    cutoffHz: number,
    onDone?: () => void,
  ): void {
    this.spawnTone(
      dest,
      {
        type: 'sine',
        startFreq: freq,
        startTime: t0,
        attack: 0.006,
        duration,
        gain,
        filterType: 'lowpass',
        filterStartHz: cutoffHz,
        filterEndHz: Math.max(450, cutoffHz * 0.45),
      },
      onDone,
    );
    // Warm woody overtone (4th bar harmonic, fast decay)
    this.spawnTone(dest, {
      type: 'sine',
      startFreq: freq * 3.98,
      startTime: t0,
      attack: 0.004,
      duration: Math.min(0.036, duration * 0.35),
      gain: gain * 0.14,
      filterType: 'lowpass',
      filterStartHz: Math.min(4400, cutoffHz * 1.4),
    });
  }

  private playUiSelect(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      const f = this.humanize(739.99, 0.035); // F#5 ceramic/kalimba
      this.spawnTone(
        dest,
        {
          type: 'sine',
          startFreq: f,
          startTime: t0,
          attack: 0.005,
          duration: 0.11,
          gain: 0.115 * vol,
          filterType: 'lowpass',
          filterStartHz: 2600,
          filterEndHz: 1100,
        },
        release,
      );
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: f * 2.0,
        startTime: t0,
        attack: 0.004,
        duration: 0.048,
        gain: 0.025 * vol,
      });
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.004,
        duration: 0.018,
        gain: 0.045 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(2350, 0.05),
        filterQ: 2.5,
      });
    });
  }

  private playUiError(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      const f = this.humanize(215, 0.04);
      this.spawnTone(
        dest,
        {
          type: 'triangle',
          startFreq: f,
          endFreq: f * 0.72,
          startTime: t0,
          attack: 0.006,
          duration: 0.115,
          gain: 0.14 * vol,
          filterType: 'lowpass',
          filterStartHz: 680,
          filterEndHz: 340,
        },
        release,
      );
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.005,
        duration: 0.055,
        gain: 0.065 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(480, 0.05),
        filterQ: 1.8,
      });
    });
  }

  private playPlaceBuilding(t0: number, vol: number, pan: number, lighter: boolean): void {
    this.withPan(t0, pan, (dest, release) => {
      const pitchShift = lighter ? 1.12 : 1.0;
      // Low warm earthy settle
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(135 * pitchShift, 0.045),
        endFreq: this.humanize(55 * pitchShift, 0.045),
        startTime: t0,
        attack: 0.006,
        duration: lighter ? 0.105 : 0.125,
        gain: 0.25 * vol,
      });
      // Oak mallet timber knock
      this.spawnTone(dest, {
        type: 'triangle',
        startFreq: this.humanize(415 * pitchShift, 0.05),
        endFreq: this.humanize(240 * pitchShift, 0.05),
        startTime: t0 + 0.006,
        attack: 0.005,
        duration: 0.058,
        gain: 0.15 * vol,
        filterType: 'lowpass',
        filterStartHz: 1500,
        filterEndHz: 620,
      });
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0 + 0.004,
        attack: 0.004,
        duration: 0.045,
        gain: 0.12 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(920 * pitchShift, 0.05),
        filterQ: 1.6,
      });
      // Soft meadow grass rustle
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.014,
          attack: 0.015,
          duration: 0.14,
          gain: 0.075 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(1420, 0.05),
          filterEndHz: 860,
          filterQ: 0.9,
        },
        release,
      );
    });
  }

  private playPlaceDirt(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(170, 0.05),
        endFreq: this.humanize(82, 0.05),
        startTime: t0,
        attack: 0.006,
        duration: 0.085,
        gain: 0.15 * vol,
      });
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0,
          attack: 0.01,
          duration: 0.11,
          gain: 0.18 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(430, 0.05),
          filterEndHz: 260,
          filterQ: 1.0,
        },
        release,
      );
    });
  }

  private playPlaceCobble(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      const f1 = this.humanize(1150, 0.05);
      const f2 = this.humanize(1680, 0.05);
      // Stone clack 1
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: f1,
        endFreq: f1 * 0.9,
        startTime: t0,
        attack: 0.004,
        duration: 0.042,
        gain: 0.11 * vol,
      });
      this.spawnNoise(dest, {
        buffer: this.buffers.whiteNoise,
        startTime: t0,
        attack: 0.004,
        duration: 0.028,
        gain: 0.085 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(1950, 0.05),
        filterQ: 2.2,
      });
      // Stone clack 2
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: f2,
        endFreq: f2 * 0.92,
        startTime: t0 + 0.036,
        attack: 0.004,
        duration: 0.038,
        gain: 0.095 * vol,
      });
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.032,
          attack: 0.005,
          duration: 0.056,
          gain: 0.08 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(2350, 0.05),
          filterEndHz: 1200,
          filterQ: 1.8,
        },
        release,
      );
    });
  }

  private playPlaceWood(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      this.spawnTone(
        dest,
        {
          type: 'triangle',
          startFreq: this.humanize(340, 0.05),
          endFreq: this.humanize(220, 0.05),
          startTime: t0,
          attack: 0.005,
          duration: 0.082,
          gain: 0.19 * vol,
          filterType: 'lowpass',
          filterStartHz: 1400,
          filterEndHz: 620,
        },
        release,
      );
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.004,
        duration: 0.028,
        gain: 0.115 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(1450, 0.05),
        filterQ: 2.4,
      });
    });
  }

  private playBuildComplete(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Warm D4 harp foundation
      this.spawnHarpPluck(dest, t0, this.humanize(293.66, 0.015), 0.56, 0.095 * vol);
      // Sunlit Dmaj9 arpeggio: D5 -> F#5 -> A5 -> E6
      const notes = [587.33, 739.99, 880.0, 1318.51] as const;
      notes.forEach((hz, idx) => {
        const isLast = idx === notes.length - 1;
        this.spawnHarpPluck(
          dest,
          t0 + idx * 0.072,
          this.humanize(hz, 0.015),
          isLast ? 0.64 : 0.44,
          (isLast ? 0.13 : 0.115) * vol,
          isLast ? release : undefined,
        );
      });
    });
  }

  private spawnHarpPluck(
    dest: AudioNode,
    t0: number,
    freq: number,
    duration: number,
    gain: number,
    onDone?: () => void,
  ): void {
    this.spawnTone(
      dest,
      {
        type: 'sine',
        startFreq: freq,
        startTime: t0,
        attack: 0.008,
        duration,
        gain,
        filterType: 'lowpass',
        filterStartHz: 3200,
        filterEndHz: 950,
      },
      onDone,
    );
    this.spawnTone(dest, {
      type: 'sine',
      startFreq: freq * 2.0,
      startTime: t0,
      attack: 0.006,
      duration: duration * 0.52,
      gain: gain * 0.24,
      filterType: 'lowpass',
      filterStartHz: 3600,
      filterEndHz: 1100,
    });
  }

  private playCollect(t0: number, vol: number, pan: number, big: boolean): void {
    this.withPan(t0, pan, (dest, release) => {
      const notes = big ? ([880.0, 1174.66, 1479.98] as const) : ([880.0, 1174.66] as const);
      if (big) {
        this.spawnTone(dest, {
          type: 'sine',
          startFreq: this.humanize(587.33, 0.02),
          startTime: t0,
          attack: 0.008,
          duration: 0.34,
          gain: 0.075 * vol,
        });
      }
      notes.forEach((hz, idx) => {
        const isLast = idx === notes.length - 1;
        const f = this.humanize(hz, 0.02);
        const start = t0 + idx * 0.055;
        this.spawnTone(
          dest,
          {
            type: 'sine',
            startFreq: f,
            startTime: start,
            attack: 0.006,
            duration: isLast ? (big ? 0.38 : 0.24) : 0.19,
            gain: (big ? 0.13 : 0.115) * vol,
            filterType: 'lowpass',
            filterStartHz: 3600,
            filterEndHz: 1600,
          },
          isLast ? release : undefined,
        );
        // Gentle wooden-bell shimmer overtone
        this.spawnTone(dest, {
          type: 'sine',
          startFreq: f * 2.76,
          startTime: start,
          attack: 0.004,
          duration: 0.085,
          gain: 0.018 * vol,
          filterType: 'lowpass',
          filterStartHz: 4600,
        });
      });
    });
  }

  private playDemolish(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Brief wooden creak
      this.spawnTone(dest, {
        type: 'triangle',
        startFreq: this.humanize(290, 0.05),
        endFreq: this.humanize(165, 0.05),
        startTime: t0,
        attack: 0.01,
        duration: 0.12,
        gain: 0.12 * vol,
        filterType: 'lowpass',
        filterStartHz: 780,
        filterEndHz: 360,
      });
      // Soft low thud
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(112, 0.05),
        endFreq: 48,
        startTime: t0 + 0.04,
        attack: 0.008,
        duration: 0.14,
        gain: 0.18 * vol,
      });
      // Tumbling rubble primary + secondary bursts
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0 + 0.03,
        attack: 0.012,
        duration: 0.24,
        gain: 0.16 * vol,
        filterType: 'lowpass',
        filterStartHz: this.humanize(680, 0.05),
        filterEndHz: 240,
        filterQ: 0.85,
      });
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.11,
          attack: 0.012,
          duration: 0.22,
          gain: 0.1 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(540, 0.05),
          filterEndHz: 280,
          filterQ: 1.1,
        },
        release,
      );
    });
  }

  private playBakeryQueue(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Warm oven hearth pop + cozy air puff
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(185, 0.05),
        endFreq: 118,
        startTime: t0,
        attack: 0.008,
        duration: 0.075,
        gain: 0.11 * vol,
      });
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.014,
        duration: 0.095,
        gain: 0.08 * vol,
        filterType: 'lowpass',
        filterStartHz: this.humanize(540, 0.05),
        filterEndHz: 280,
      });
      // Cozy hearth chime A4 -> E5
      this.spawnHarpPluck(dest, t0 + 0.02, this.humanize(440.0, 0.025), 0.2, 0.1 * vol);
      this.spawnHarpPluck(dest, t0 + 0.085, this.humanize(659.25, 0.025), 0.26, 0.11 * vol, release);
    });
  }

  private playWorkshopStart(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Mallet double-tap D5 -> A5
      this.spawnMarimbaNote(dest, t0, this.humanize(587.33, 0.03), 0.11, 0.115 * vol, 2400);
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.004,
        duration: 0.026,
        gain: 0.075 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(1320, 0.05),
        filterQ: 2.2,
      });
      this.spawnMarimbaNote(
        dest,
        t0 + 0.07,
        this.humanize(880.0, 0.03),
        0.15,
        0.12 * vol,
        2800,
        release,
      );
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0 + 0.068,
        attack: 0.008,
        duration: 0.055,
        gain: 0.05 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(2100, 0.05),
        filterQ: 1.8,
      });
    });
  }

  private playWorkerFlute(t0: number, freqA: number, freqB: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      this.spawnFluteNote(dest, t0, this.humanize(freqA, 0.025), 0.145, 0.105 * vol);
      this.spawnFluteNote(dest, t0 + 0.072, this.humanize(freqB, 0.025), 0.175, 0.115 * vol, release);
    });
  }

  private spawnFluteNote(
    dest: AudioNode,
    t0: number,
    freq: number,
    duration: number,
    gain: number,
    onDone?: () => void,
  ): void {
    this.spawnTone(
      dest,
      {
        type: 'sine',
        startFreq: freq,
        startTime: t0,
        attack: 0.015,
        duration,
        gain,
        filterType: 'lowpass',
        filterStartHz: 2400,
      },
      onDone,
    );
    this.spawnNoise(dest, {
      buffer: this.buffers.pinkNoise,
      startTime: t0,
      attack: 0.015,
      duration: duration * 0.78,
      gain: gain * 0.22,
      filterType: 'bandpass',
      filterStartHz: Math.min(3400, freq * 2.1),
      filterQ: 3.0,
    });
  }

  private playExchangeTrade(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Marketplace warm merchant bell triad: G5 -> B5 -> D6
      const notes = [783.99, 987.77, 1174.66] as const;
      notes.forEach((hz, idx) => {
        const isLast = idx === notes.length - 1;
        const f = this.humanize(hz, 0.015);
        const start = t0 + idx * 0.068;
        this.spawnTone(
          dest,
          {
            type: 'sine',
            startFreq: f,
            startTime: start,
            attack: 0.006,
            duration: isLast ? 0.5 : 0.36,
            gain: 0.115 * vol,
            filterType: 'lowpass',
            filterStartHz: 3600,
            filterEndHz: 1500,
          },
          isLast ? release : undefined,
        );
        this.spawnTone(dest, {
          type: 'sine',
          startFreq: f * 2.0,
          startTime: start,
          attack: 0.005,
          duration: 0.18,
          gain: 0.03 * vol,
        });
        this.spawnTone(dest, {
          type: 'sine',
          startFreq: f * 3.01,
          startTime: start,
          attack: 0.004,
          duration: 0.095,
          gain: 0.016 * vol,
          filterType: 'lowpass',
          filterStartHz: 4500,
        });
      });
    });
  }

  private playTreeFall(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // 1. Timber creak
      this.spawnTone(dest, {
        type: 'triangle',
        startFreq: this.humanize(250, 0.05),
        endFreq: this.humanize(145, 0.05),
        startTime: t0,
        attack: 0.014,
        duration: 0.19,
        gain: 0.11 * vol,
        filterType: 'lowpass',
        filterStartHz: 720,
        filterEndHz: 340,
      });
      // 2. Leafy canopy whoosh
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0 + 0.13,
        attack: 0.055,
        duration: 0.36,
        gain: 0.145 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(1450, 0.05),
        filterEndHz: 520,
        filterQ: 0.85,
      });
      // 3. Soft earthy landing thud + final leaf settle
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(115, 0.05),
        endFreq: 42,
        startTime: t0 + 0.39,
        attack: 0.008,
        duration: 0.175,
        gain: 0.23 * vol,
      });
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.39,
          attack: 0.01,
          duration: 0.19,
          gain: 0.13 * vol,
          filterType: 'lowpass',
          filterStartHz: 360,
          filterEndHz: 180,
        },
        release,
      );
    });
  }

  private playBoulderCrumble(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // 1. Resonant rock crack
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(1850, 0.05),
        endFreq: 1120,
        startTime: t0,
        attack: 0.004,
        duration: 0.048,
        gain: 0.095 * vol,
      });
      this.spawnNoise(dest, {
        buffer: this.buffers.whiteNoise,
        startTime: t0,
        attack: 0.004,
        duration: 0.038,
        gain: 0.11 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(2200, 0.05),
        filterQ: 1.9,
      });
      // 2. Deep stone split thump
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(155, 0.05),
        endFreq: 62,
        startTime: t0 + 0.035,
        attack: 0.006,
        duration: 0.125,
        gain: 0.18 * vol,
      });
      // 3. Tumbling gravel decay
      const gravelBursts = [
        { delay: 0.075, hz: 1480, dur: 0.11, gain: 0.11 },
        { delay: 0.16, hz: 820, dur: 0.13, gain: 0.085 },
        { delay: 0.26, hz: 490, dur: 0.14, gain: 0.06 },
      ] as const;
      gravelBursts.forEach((b, idx) => {
        const isLast = idx === gravelBursts.length - 1;
        this.spawnNoise(
          dest,
          {
            buffer: idx === 0 ? this.buffers.whiteNoise : this.buffers.pinkNoise,
            startTime: t0 + b.delay,
            attack: 0.008,
            duration: b.dur,
            gain: b.gain * vol,
            filterType: 'bandpass',
            filterStartHz: this.humanize(b.hz, 0.05),
            filterEndHz: b.hz * 0.65,
            filterQ: 1.3,
          },
          isLast ? release : undefined,
        );
      });
    });
  }

  private playWorkWood(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Hollow axe/saw wood-chop thunk
      this.spawnTone(
        dest,
        {
          type: 'sine',
          startFreq: this.humanize(195, 0.05),
          endFreq: this.humanize(108, 0.05),
          startTime: t0,
          attack: 0.005,
          duration: 0.072,
          gain: 0.165 * vol,
        },
        release,
      );
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.004,
        duration: 0.03,
        gain: 0.105 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(1500, 0.05),
        filterQ: 2.5,
      });
    });
  }

  private playWorkStone(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Crisp pale mineral pick/chisel tink
      this.spawnTone(
        dest,
        {
          type: 'sine',
          startFreq: this.humanize(2300, 0.05),
          startTime: t0,
          attack: 0.004,
          duration: 0.055,
          gain: 0.068 * vol,
          filterType: 'lowpass',
          filterStartHz: 4200,
        },
        release,
      );
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(3600, 0.05),
        startTime: t0,
        attack: 0.004,
        duration: 0.038,
        gain: 0.042 * vol,
        filterType: 'lowpass',
        filterStartHz: 4600,
      });
      this.spawnNoise(dest, {
        buffer: this.buffers.whiteNoise,
        startTime: t0,
        attack: 0.004,
        duration: 0.034,
        gain: 0.038 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(2800, 0.05),
        filterQ: 1.8,
      });
    });
  }

  private playWorkWheat(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0,
          attack: 0.015,
          duration: 0.125,
          gain: 0.075 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(2100, 0.05),
          filterEndHz: 1580,
          filterQ: 1.2,
        },
        release,
      );
    });
  }

  private playWorkWool(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Tiny fleece snip
      this.spawnNoise(dest, {
        buffer: this.buffers.whiteNoise,
        startTime: t0,
        attack: 0.004,
        duration: 0.022,
        gain: 0.042 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(3100, 0.05),
        filterQ: 3.1,
      });
      // Soft warm brush
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.016,
          attack: 0.014,
          duration: 0.095,
          gain: 0.06 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(960, 0.05),
          filterEndHz: 680,
          filterQ: 1.0,
        },
        release,
      );
    });
  }

  private playWorkWater(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Soft band-passed pink-noise water lap (350-900 Hz)
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.012,
        duration: 0.115,
        gain: 0.11 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(740, 0.06),
        filterEndHz: 390,
        filterQ: 1.9,
      });
      // Gentle trailing pond ripple
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.038,
          attack: 0.014,
          duration: 0.125,
          gain: 0.075 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(860, 0.06),
          filterEndHz: 480,
          filterQ: 2.2,
        },
        release,
      );
    });
  }

  private playPlantSeed(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Soft earthy pat into tilled garden soil
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(155, 0.05),
        endFreq: this.humanize(76, 0.05),
        startTime: t0,
        attack: 0.006,
        duration: 0.076,
        gain: 0.14 * vol,
      });
      // Tiny wooden dibber / seed-packet tap
      this.spawnTone(dest, {
        type: 'triangle',
        startFreq: this.humanize(520, 0.045),
        endFreq: this.humanize(340, 0.045),
        startTime: t0 + 0.018,
        attack: 0.004,
        duration: 0.044,
        gain: 0.095 * vol,
        filterType: 'lowpass',
        filterStartHz: 1650,
        filterEndHz: 720,
      });
      // Warm loamy soil rustle
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.004,
          attack: 0.01,
          duration: 0.105,
          gain: 0.15 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(540, 0.06),
          filterEndHz: 310,
          filterQ: 1.15,
        },
        release,
      );
    });
  }

  private playLivestockBuy(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Cheerful warm marimba double-note: F#5 -> A5
      this.spawnMarimbaNote(dest, t0, this.humanize(739.99, 0.02), 0.12, 0.115 * vol, 2600);
      this.spawnMarimbaNote(dest, t0 + 0.068, this.humanize(880.0, 0.02), 0.15, 0.12 * vol, 2800);
      // Gentle pasture bell crown: D6 + soft woody shimmer
      const bellHz = this.humanize(1174.66, 0.015);
      this.spawnTone(
        dest,
        {
          type: 'sine',
          startFreq: bellHz,
          startTime: t0 + 0.125,
          attack: 0.006,
          duration: 0.34,
          gain: 0.11 * vol,
          filterType: 'lowpass',
          filterStartHz: 3400,
          filterEndHz: 1450,
        },
        release,
      );
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: bellHz * 2.76,
        startTime: t0 + 0.125,
        attack: 0.004,
        duration: 0.08,
        gain: 0.018 * vol,
        filterType: 'lowpass',
        filterStartHz: 4400,
      });
    });
  }

  private playLivestockFeed(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Soft wooden trough tap
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(235, 0.05),
        endFreq: this.humanize(148, 0.05),
        startTime: t0,
        attack: 0.005,
        duration: 0.056,
        gain: 0.085 * vol,
      });
      // Warm grain pour body
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0 + 0.006,
        attack: 0.014,
        duration: 0.15,
        gain: 0.125 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(1480, 0.06),
        filterEndHz: 920,
        filterQ: 1.1,
      });
      // Crisp dry straw rustle sweep
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.whiteNoise,
          startTime: t0 + 0.04,
          attack: 0.018,
          duration: 0.17,
          gain: 0.058 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(2950, 0.06),
          filterEndHz: 1850,
          filterQ: 1.5,
        },
        release,
      );
    });
  }

  private playLivestockBreed(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Warm D5 fifth foundation under a sweet A5 -> D6 two-note harmonic chime
      this.spawnHarpPluck(dest, t0, this.humanize(587.33, 0.015), 0.36, 0.072 * vol);
      this.spawnHarpPluck(dest, t0 + 0.012, this.humanize(880.0, 0.015), 0.34, 0.115 * vol);
      this.spawnHarpPluck(
        dest,
        t0 + 0.105,
        this.humanize(1174.66, 0.015),
        0.44,
        0.125 * vol,
        release,
      );
    });
  }

  private playPantryStock(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Cozy wooden cupboard / pantry shelf thump
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(148, 0.05),
        endFreq: this.humanize(72, 0.05),
        startTime: t0,
        attack: 0.006,
        duration: 0.095,
        gain: 0.18 * vol,
      });
      this.spawnTone(dest, {
        type: 'triangle',
        startFreq: this.humanize(330, 0.045),
        endFreq: this.humanize(210, 0.045),
        startTime: t0 + 0.006,
        attack: 0.005,
        duration: 0.055,
        gain: 0.11 * vol,
        filterType: 'lowpass',
        filterStartHz: 1180,
        filterEndHz: 520,
      });
      // Soft ceramic crock / jar clink
      const clinkHz = this.humanize(1480, 0.03);
      this.spawnTone(
        dest,
        {
          type: 'sine',
          startFreq: clinkHz,
          startTime: t0 + 0.046,
          attack: 0.004,
          duration: 0.125,
          gain: 0.088 * vol,
          filterType: 'lowpass',
          filterStartHz: 3200,
          filterEndHz: 1450,
        },
        release,
      );
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: clinkHz * 2.14,
        startTime: t0 + 0.046,
        attack: 0.004,
        duration: 0.045,
        gain: 0.022 * vol,
        filterType: 'lowpass',
        filterStartHz: 4200,
      });
    });
  }

  private playFishingSplash(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Crisp filtered water droplet upward bubble plop
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: this.humanize(390, 0.05),
        endFreq: this.humanize(830, 0.05),
        startTime: t0,
        attack: 0.005,
        duration: 0.068,
        gain: 0.12 * vol,
        filterType: 'lowpass',
        filterStartHz: 2200,
      });
      // Crisp water splash spray
      this.spawnNoise(dest, {
        buffer: this.buffers.whiteNoise,
        startTime: t0 + 0.008,
        attack: 0.006,
        duration: 0.085,
        gain: 0.068 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(2350, 0.06),
        filterEndHz: 1120,
        filterQ: 1.4,
      });
      // Soft pond ripple wash
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.036,
          attack: 0.014,
          duration: 0.165,
          gain: 0.115 * vol,
          filterType: 'bandpass',
          filterStartHz: this.humanize(780, 0.06),
          filterEndHz: 410,
          filterQ: 2.0,
        },
        release,
      );
    });
  }

  private playMayorLevelUp(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Warm acoustic D-major foundation chord (D4 + A4)
      this.spawnHarpPluck(dest, t0, this.humanize(293.66, 0.01), 0.82, 0.105 * vol);
      this.spawnHarpPluck(dest, t0 + 0.02, this.humanize(440.0, 0.01), 0.72, 0.082 * vol);
      // Uplifting pastoral D-major arpeggio fanfare: D5 -> F#5 -> A5 -> D6 -> F#6
      const notes = [587.33, 739.99, 880.0, 1174.66, 1479.98] as const;
      notes.forEach((hz, idx) => {
        const isLast = idx === notes.length - 1;
        this.spawnHarpPluck(
          dest,
          t0 + idx * 0.074,
          this.humanize(hz, 0.012),
          isLast ? 0.78 : 0.48,
          (isLast ? 0.135 : 0.115) * vol,
          isLast ? release : undefined,
        );
      });
      // Gentle pastoral flute crown on D6
      this.spawnFluteNote(dest, t0 + 0.22, this.humanize(1174.66, 0.012), 0.36, 0.075 * vol);
    });
  }

  private playVillagerGreet(t0: number, vol: number, pan: number, pitchMult = 1): void {
    this.withPan(t0, pan, (dest, release) => {
      // Warm cozy two-syllable storybook woodwind/marimba greeting ("hm-hm!") in D-major pentatonic,
      // subtly shifted by each villager's individual vocal pitch signature (`pitchMult`).
      const baseChoices = [440.0, 493.88, 587.33] as const; // A4, B4, D5
      const f1 =
        this.humanize(
          baseChoices[Math.floor(this.rand() * baseChoices.length)] ?? 493.88,
          0.03,
        ) * pitchMult;
      const f2 = f1 * this.humanize(1.25, 0.025); // warm major-third / fourth lift
      this.spawnTone(dest, {
        type: 'triangle',
        startFreq: f1 * 0.96,
        endFreq: f1 * 1.03,
        startTime: t0,
        attack: 0.012,
        duration: 0.075,
        gain: 0.095 * vol,
        filterType: 'lowpass',
        filterStartHz: 1450 * pitchMult,
      });
      this.spawnFluteNote(dest, t0 + 0.068, f2, 0.135, 0.088 * vol, release);
    });
  }

  private spawnWoodKnock(dest: AudioNode, t0: number, freq: number, gain: number): void {
    this.spawnTone(dest, {
      type: 'triangle',
      startFreq: freq * 1.45,
      endFreq: freq * 0.78,
      startTime: t0,
      attack: 0.005,
      duration: 0.062,
      gain,
      filterType: 'lowpass',
      filterStartHz: 1450,
      filterEndHz: 580,
    });
  }

  private playWagonArrive(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Rolling oak wheel & gravel wash easing smoothly to a halt
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.065,
        duration: 0.44,
        gain: 0.082 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(340, 0.05),
        filterEndHz: 180,
        filterQ: 1.5,
      });
      // Two warm wooden axle/crate settle knocks
      this.spawnWoodKnock(dest, t0 + 0.16, this.humanize(235, 0.04), 0.075 * vol);
      this.spawnWoodKnock(dest, t0 + 0.34, this.humanize(195, 0.04), 0.088 * vol);
      // Friendly brass shopkeeper double-bell chime in D-major (A5 -> D6) as stall opens
      this.spawnHarpPluck(dest, t0 + 0.39, this.humanize(880.0, 0.012), 0.34, 0.095 * vol);
      this.spawnHarpPluck(
        dest,
        t0 + 0.48,
        this.humanize(1174.66, 0.012),
        0.52,
        0.115 * vol,
        release,
      );
    });
  }

  private playWagonDepart(t0: number, vol: number, pan: number): void {
    this.withPan(t0, pan, (dest, release) => {
      // Crisp wooden barrel/crate pack-up thunk & parting harness bell (D6 -> A5)
      this.spawnWoodKnock(dest, t0, this.humanize(215, 0.04), 0.092 * vol);
      this.spawnHarpPluck(dest, t0 + 0.05, this.humanize(1174.66, 0.012), 0.28, 0.082 * vol);
      this.spawnHarpPluck(dest, t0 + 0.14, this.humanize(880.0, 0.012), 0.36, 0.076 * vol);
      // Accelerating wooden wheel & dirt-road roll fading into the horizon
      this.spawnWoodKnock(dest, t0 + 0.22, this.humanize(250, 0.05), 0.065 * vol);
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.18,
          attack: 0.075,
          duration: 0.46,
          gain: 0.078 * vol,
          filterType: 'bandpass',
          filterStartHz: 195,
          filterEndHz: this.humanize(360, 0.05),
          filterQ: 1.4,
        },
        release,
      );
    });
  }

  private playWagonPageSkip(t0: number, vol: number, pan: number, pitchMult = 1): void {
    this.withPan(t0, pan, (dest, release) => {
      // Crisp tactile parchment ledger page-flip rustle (distinct from purchase fanfare — zero harp/chime)
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0,
        attack: 0.008,
        duration: 0.095,
        gain: 0.105 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(2180 * pitchMult, 0.05),
        filterEndHz: this.humanize(1280 * pitchMult, 0.05),
        filterQ: 1.45,
      });
      this.spawnNoise(dest, {
        buffer: this.buffers.whiteNoise,
        startTime: t0 + 0.012,
        attack: 0.006,
        duration: 0.058,
        gain: 0.044 * vol,
        filterType: 'bandpass',
        filterStartHz: this.humanize(3150 * pitchMult, 0.05),
        filterEndHz: 1950 * pitchMult,
        filterQ: 1.8,
      });
      // Warm wooden crate/ledger latch click
      this.spawnWoodKnock(dest, t0 + 0.032, this.humanize(370 * pitchMult, 0.04), 0.088 * vol);
      this.spawnTone(
        dest,
        {
          type: 'sine',
          startFreq: this.humanize(640 * pitchMult, 0.04),
          endFreq: this.humanize(395 * pitchMult, 0.04),
          startTime: t0 + 0.058,
          attack: 0.004,
          duration: 0.046,
          gain: 0.078 * vol,
          filterType: 'lowpass',
          filterStartHz: 1750 * pitchMult,
          filterEndHz: 820 * pitchMult,
        },
        release,
      );
    });
  }

  private playAnimalChicken(t0: number, vol: number, pan: number, pitchMult = 1): void {
    this.withPan(t0, pan, (dest, release) => {
      // Soft warm pastoral double-cluck ("buk-bawk~")
      const f1 = this.humanize(355 * pitchMult, 0.045);
      const f2 = this.humanize(435 * pitchMult, 0.045);
      this.spawnTone(dest, {
        type: 'triangle',
        startFreq: f1 * 0.88,
        endFreq: f1 * 1.12,
        startTime: t0,
        attack: 0.007,
        duration: 0.058,
        gain: 0.095 * vol,
        filterType: 'bandpass',
        filterStartHz: 980 * pitchMult,
        filterEndHz: 760 * pitchMult,
        filterQ: 1.9,
      });
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0 + 0.004,
        attack: 0.005,
        duration: 0.036,
        gain: 0.028 * vol,
        filterType: 'bandpass',
        filterStartHz: 1650 * pitchMult,
        filterQ: 2.1,
      });
      this.spawnTone(
        dest,
        {
          type: 'triangle',
          startFreq: f2,
          endFreq: f2 * 0.76,
          startTime: t0 + 0.086,
          attack: 0.008,
          duration: 0.074,
          gain: 0.105 * vol,
          filterType: 'bandpass',
          filterStartHz: 1180 * pitchMult,
          filterEndHz: 840 * pitchMult,
          filterQ: 1.8,
        },
        release,
      );
    });
  }

  private playAnimalSheep(t0: number, vol: number, pan: number, pitchMult = 1): void {
    this.withPan(t0, pan, (dest, release) => {
      // Gentle cozy woolly bleat ("mää~") with subtle 3-pulse pastoral vibrato & warm vocal formant
      const baseHz = this.humanize(252 * pitchMult, 0.035);
      const pulses = [
        { offset: 0.0, startMul: 0.96, endMul: 1.05, dur: 0.092, gainMul: 0.078 },
        { offset: 0.068, startMul: 1.04, endMul: 0.99, dur: 0.096, gainMul: 0.086 },
        { offset: 0.136, startMul: 1.01, endMul: 0.90, dur: 0.125, gainMul: 0.072 },
      ] as const;

      pulses.forEach((pSpec, idx) => {
        const isLast = idx === pulses.length - 1;
        this.spawnTone(
          dest,
          {
            type: 'sawtooth',
            startFreq: baseHz * pSpec.startMul,
            endFreq: baseHz * pSpec.endMul,
            startTime: t0 + pSpec.offset,
            attack: 0.016,
            duration: pSpec.dur,
            gain: pSpec.gainMul * vol,
            filterType: 'bandpass',
            filterStartHz: 740 * pitchMult,
            filterEndHz: 610 * pitchMult,
            filterQ: 2.2,
          },
          isLast ? release : undefined,
        );
      });

      this.spawnTone(dest, {
        type: 'triangle',
        startFreq: baseHz * 0.98,
        endFreq: baseHz * 0.91,
        startTime: t0 + 0.008,
        attack: 0.024,
        duration: 0.235,
        gain: 0.064 * vol,
        filterType: 'lowpass',
        filterStartHz: 960 * pitchMult,
        filterEndHz: 620 * pitchMult,
      });
    });
  }

  private playAnimalCow(t0: number, vol: number, pan: number, pitchMult = 1): void {
    this.withPan(t0, pan, (dest, release) => {
      // Warm low muted barnyard moo ("mm-mooo~")
      const baseHz = this.humanize(132 * pitchMult, 0.035);
      this.spawnTone(dest, {
        type: 'sine',
        startFreq: baseHz * 0.94,
        endFreq: baseHz * 1.04,
        startTime: t0,
        attack: 0.055,
        duration: 0.21,
        gain: 0.115 * vol,
        filterType: 'lowpass',
        filterStartHz: 420 * pitchMult,
      });
      this.spawnTone(
        dest,
        {
          type: 'sawtooth',
          startFreq: baseHz * 1.05,
          endFreq: baseHz * 0.86,
          startTime: t0 + 0.035,
          attack: 0.065,
          duration: 0.31,
          gain: 0.088 * vol,
          filterType: 'lowpass',
          filterStartHz: 540 * pitchMult,
          filterEndHz: 320 * pitchMult,
          filterQ: 1.35,
        },
        release,
      );
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0 + 0.025,
        attack: 0.045,
        duration: 0.24,
        gain: 0.032 * vol,
        filterType: 'bandpass',
        filterStartHz: 290 * pitchMult,
        filterEndHz: 220 * pitchMult,
        filterQ: 1.8,
      });
    });
  }

  private playAnimalPig(t0: number, vol: number, pan: number, pitchMult = 1): void {
    this.withPan(t0, pan, (dest, release) => {
      // Playful soft double-grunt / oink ("hmpf-oink~")
      const f1 = this.humanize(158 * pitchMult, 0.045);
      const f2 = this.humanize(194 * pitchMult, 0.045);
      this.spawnTone(dest, {
        type: 'triangle',
        startFreq: f1,
        endFreq: f1 * 0.82,
        startTime: t0,
        attack: 0.010,
        duration: 0.074,
        gain: 0.105 * vol,
        filterType: 'lowpass',
        filterStartHz: 580 * pitchMult,
        filterEndHz: 390 * pitchMult,
      });
      this.spawnNoise(dest, {
        buffer: this.buffers.pinkNoise,
        startTime: t0 + 0.004,
        attack: 0.008,
        duration: 0.058,
        gain: 0.052 * vol,
        filterType: 'bandpass',
        filterStartHz: 440 * pitchMult,
        filterQ: 2.0,
      });
      this.spawnTone(dest, {
        type: 'sawtooth',
        startFreq: f2 * 0.94,
        endFreq: f2 * 1.28,
        startTime: t0 + 0.102,
        attack: 0.012,
        duration: 0.086,
        gain: 0.082 * vol,
        filterType: 'lowpass',
        filterStartHz: 790 * pitchMult,
        filterEndHz: 560 * pitchMult,
        filterQ: 1.4,
      });
      this.spawnNoise(
        dest,
        {
          buffer: this.buffers.pinkNoise,
          startTime: t0 + 0.105,
          attack: 0.008,
          duration: 0.072,
          gain: 0.048 * vol,
          filterType: 'bandpass',
          filterStartHz: 540 * pitchMult,
          filterEndHz: 420 * pitchMult,
          filterQ: 1.9,
        },
        release,
      );
    });
  }
}
