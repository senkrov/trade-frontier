import {
  AmbientNatureEngine,
  NEUTRAL_AMBIENT_SPATIAL_CONTEXT,
  type AmbientSpatialContext,
} from './ambientNatureEngine';
import {
  PastoralMusicEngine,
  type WorldAtmospherePhase,
} from './pastoralMusicEngine';
import {
  SfxSynth,
  createSharedNoiseBuffers,
  type SfxId,
} from './sfxSynth';

export type WorldFoleyKind =
  | 'wood_chips'
  | 'stone_sparks'
  | 'wheat_chaff'
  | 'wool_tufts'
  | 'water_splash';

export interface SpatialAttenuationResult {
  readonly volume: number;
  readonly pan: number;
  readonly culled: boolean;
  readonly distance: number;
}

export interface SoundscapeOptions {
  /** Optional factory override for unit testing or custom AudioContext provisioning. */
  readonly audioContextFactory?: () => AudioContext | null;
}

export const AUDIO_MIN_ZOOM = 5.0;
export const AUDIO_MAX_ZOOM = 18.0;
export const AUDIO_DEFAULT_ZOOM = 10.6;
export const AUDIO_MIN_ZOOM_SCALE = 0.35;
export const AUDIO_MAX_ZOOM_SCALE = 1.0;
export const WORLD_FOLEY_CULL_RADIUS = 14.0;

const SFX_RAMP_SECONDS = 0.12;
const MUSIC_RAMP_SECONDS = 0.6;
const MASTER_BUS_GAIN = 0.92;

const FOLEY_TO_SFX: Readonly<Record<WorldFoleyKind, SfxId>> = {
  wood_chips: 'work_wood',
  stone_sparks: 'work_stone',
  wheat_chaff: 'work_wheat',
  wool_tufts: 'work_wool',
  water_splash: 'work_water',
};

type AudioContextCtor = new () => AudioContext;

interface AudioGlobalScope {
  readonly AudioContext?: AudioContextCtor;
  readonly webkitAudioContext?: AudioContextCtor;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/**
 * Computes a smooth, monotonically increasing loudness scale bounded in `[0.35, 1.0]`
 * as the camera zooms closer (`MIN_CAMERA_ZOOM = 5.0` -> `MAX_CAMERA_ZOOM = 18.0`).
 */
export function computeZoomAudioScale(cameraZoom: number): number {
  const safeZoom = Number.isFinite(cameraZoom) ? cameraZoom : AUDIO_DEFAULT_ZOOM;
  const t = clamp01((safeZoom - AUDIO_MIN_ZOOM) / (AUDIO_MAX_ZOOM - AUDIO_MIN_ZOOM));
  return AUDIO_MIN_ZOOM_SCALE + (AUDIO_MAX_ZOOM_SCALE - AUDIO_MIN_ZOOM_SCALE) * t;
}

/**
 * Computes isometric distance attenuation, culling (`dist > 14u`), and True Isometric
 * screen-right stereo panning (`clamp((dx - dz) * 0.08, -0.65, 0.65)`) for world foley.
 */
export function computeSpatialAttenuation(
  worldX: number,
  worldZ: number,
  cameraTargetX: number,
  cameraTargetZ: number,
  cameraZoom: number,
): SpatialAttenuationResult {
  const dx = worldX - cameraTargetX;
  const dz = worldZ - cameraTargetZ;
  const distance = Math.hypot(dx, dz);

  if (!Number.isFinite(distance) || distance > WORLD_FOLEY_CULL_RADIUS) {
    return {
      volume: 0,
      pan: 0,
      culled: true,
      distance: Number.isFinite(distance) ? distance : Number.POSITIVE_INFINITY,
    };
  }

  const pan = clamp((dx - dz) * 0.08, -0.65, 0.65);
  const distFactor = Math.pow(clamp01(1 - distance / WORLD_FOLEY_CULL_RADIUS), 1.35);
  const volume = clamp01(distFactor * computeZoomAudioScale(cameraZoom));

  return {
    volume,
    pan,
    culled: volume <= 0.001,
    distance,
  };
}

function resolveDefaultAudioContext(): AudioContext | null {
  const scope = globalThis as unknown as AudioGlobalScope;
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function rampAudioParam(
  param: AudioParam,
  targetValue: number,
  nowSec: number,
  rampSeconds: number,
): void {
  const current = Number.isFinite(param.value) ? param.value : targetValue;
  if (typeof param.cancelScheduledValues === 'function') {
    param.cancelScheduledValues(nowSec);
  }
  param.setValueAtTime(current, nowSec);
  param.linearRampToValueAtTime(targetValue, nowSec + Math.max(0.01, rampSeconds));
}

function safeDisconnect(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore already-disconnected nodes
  }
}

export interface AudioToggleSettings {
  readonly soundEnabled: boolean;
  readonly musicEnabled: boolean;
  readonly soundVolume?: number;
  readonly musicVolume?: number;
}

export interface NormalizedAudioSettings {
  readonly soundEnabled: boolean;
  readonly musicEnabled: boolean;
  readonly soundVolume: number;
  readonly musicVolume: number;
}

function normalizeAudioSettings(input: AudioToggleSettings): NormalizedAudioSettings {
  const soundVolume =
    typeof input.soundVolume === 'number' && Number.isFinite(input.soundVolume)
      ? clamp(Math.round(input.soundVolume), 0, 100)
      : input.soundEnabled
        ? 100
        : 0;
  const musicVolume =
    typeof input.musicVolume === 'number' && Number.isFinite(input.musicVolume)
      ? clamp(Math.round(input.musicVolume), 0, 100)
      : input.musicEnabled
        ? 100
        : 0;

  return {
    soundVolume,
    musicVolume,
    soundEnabled: soundVolume > 0,
    musicEnabled: musicVolume > 0,
  };
}

/**
 * Unified procedural Web Audio soundscape manager for Trade Frontier.
 * Coordinates tactile SFX, 4-biome living day/night woodland ambience, and generative acoustic music
 * behind a soft mastering compressor, with 0..100% stepped bus scaling, gesture unlock,
 * background visibility suspend/resume, and zero-crash headless safety.
 */
export class SoundscapeManager {
  private readonly audioContextFactory: () => AudioContext | null;
  private _settings: NormalizedAudioSettings;
  private _spatialContext: AmbientSpatialContext = NEUTRAL_AMBIENT_SPATIAL_CONTEXT;
  private _unlocked = false;
  private isHidden = false;
  private disposed = false;

  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private masterBus: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private sfxSynth: SfxSynth | null = null;
  private ambientEngine: AmbientNatureEngine | null = null;
  private musicEngine: PastoralMusicEngine | null = null;

  private gestureTarget: EventTarget | null = null;
  private visibilityAttached = false;

  private readonly onUserGesture = (): void => {
    this.unlock();
  };

  private readonly onVisibilityChange = (): void => {
    const doc = globalThis.document;
    if (!doc) return;
    if (doc.visibilityState === 'hidden') {
      this.handleHidden();
    } else if (doc.visibilityState === 'visible') {
      this.handleVisible();
    }
  };

  constructor(initialSettings: AudioToggleSettings, options?: SoundscapeOptions) {
    this._settings = normalizeAudioSettings(initialSettings);
    this.audioContextFactory = options?.audioContextFactory ?? resolveDefaultAudioContext;
  }

  public get isUnlocked(): boolean {
    return this._unlocked;
  }

  public get settings(): NormalizedAudioSettings {
    return this._settings;
  }

  public get spatialContext(): AmbientSpatialContext {
    return this._spatialContext;
  }

  /**
   * Binds passive capture-phase first-gesture unlock listeners (`pointerdown`, `touchstart`, `keydown`)
   * plus `visibilitychange` background suspend/resume handling. Safe to call in headless/Node environments.
   */
  public attachGestureUnlock(target?: EventTarget): void {
    if (this.disposed) return;

    const resolvedTarget: EventTarget | undefined =
      target ?? (typeof globalThis.window !== 'undefined' ? globalThis.window : undefined);

    if (
      resolvedTarget &&
      !this.gestureTarget &&
      !this._unlocked &&
      typeof resolvedTarget.addEventListener === 'function'
    ) {
      this.gestureTarget = resolvedTarget;
      const opts: AddEventListenerOptions = { passive: true, capture: true };
      resolvedTarget.addEventListener('pointerdown', this.onUserGesture, opts);
      resolvedTarget.addEventListener('touchstart', this.onUserGesture, opts);
      resolvedTarget.addEventListener('keydown', this.onUserGesture, opts);
    }

    const doc = globalThis.document;
    if (
      doc &&
      !this.visibilityAttached &&
      typeof doc.addEventListener === 'function'
    ) {
      this.visibilityAttached = true;
      doc.addEventListener('visibilitychange', this.onVisibilityChange);
      if (doc.visibilityState === 'hidden') {
        this.isHidden = true;
      }
    }
  }

  /**
   * Unlocks/resumes Web Audio and lazily constructs the shared noise buffers, buses,
   * safety compressor, SFX synth, ambient nature bed, and pastoral music scheduler.
   * Returns `true` when an AudioContext is ready, `false` in headless/unavailable environments.
   */
  public unlock(): boolean {
    if (this.disposed) return false;

    if (!this.ctx) {
      const ctx = this.audioContextFactory();
      if (!ctx) {
        return false;
      }
      this.initializeAudioGraph(ctx);
    }

    if (!this.ctx) return false;

    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      try {
        const result = this.ctx.resume();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
      } catch {
        // Ignore browser autoplay policy errors until next user gesture
      }
    }

    this._unlocked = this.ctx.state !== 'closed';
    if (this._unlocked) {
      this.detachGestureListeners();
      if (this._settings.soundEnabled && !this.isHidden) {
        this.ambientEngine?.start();
      }
    }
    return this._unlocked;
  }

  /** Sets sound effects + nature ambience volume (`0..100%`) cleanly. */
  public setSoundVolume(pct: number): void {
    const soundVolume = clamp(Math.round(pct), 0, 100);
    this.applySettings({
      ...this._settings,
      soundVolume,
      soundEnabled: soundVolume > 0,
    });
  }

  /** Sets pastoral music volume (`0..100%`) cleanly. */
  public setMusicVolume(pct: number): void {
    const musicVolume = clamp(Math.round(pct), 0, 100);
    this.applySettings({
      ...this._settings,
      musicVolume,
      musicEnabled: musicVolume > 0,
    });
  }

  /** Updates the 4-biome spatial ambience context (`seaSurf`, `canyonBreeze`, `forestDepth`, `pondProximity`). */
  public setSpatialContext(ctx: AmbientSpatialContext): void {
    this._spatialContext = ctx;
    this.ambientEngine?.setSpatialContext(ctx);
  }

  /**
   * Smoothly applies sound/music volumes (`0..100%`) or boolean toggles:
   * - `sfxBus` + `ambienceBus` ramp over `120ms` to `soundVolume / 100`
   * - `musicBus` ramps over `600ms` to `musicVolume / 100`
   * - `0%` mutes cleanly and halts music/nature scheduling.
   */
  public applySettings(next: AudioToggleSettings): void {
    this._settings = normalizeAudioSettings(next);

    if (!this.ctx || this.disposed) return;

    const now = Math.max(0, Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0);
    const soundTarget = clamp01(this._settings.soundVolume / 100);
    const musicTarget = clamp01(this._settings.musicVolume / 100);

    if (this.sfxBus) {
      rampAudioParam(this.sfxBus.gain, soundTarget, now, SFX_RAMP_SECONDS);
    }
    if (this.ambienceBus) {
      rampAudioParam(this.ambienceBus.gain, soundTarget, now, SFX_RAMP_SECONDS);
    }
    if (this.musicBus) {
      rampAudioParam(this.musicBus.gain, musicTarget, now, MUSIC_RAMP_SECONDS);
    }

    if (this._settings.soundEnabled && this._unlocked && !this.isHidden) {
      this.ambientEngine?.start();
    } else if (!this._settings.soundEnabled) {
      this.ambientEngine?.update(0, 'DAY', 0.6, false, false);
    }

    if (!this._settings.musicEnabled) {
      this.musicEngine?.update(0, 'DAY', false);
    }
  }

  /** Plays a handcrafted UI, construction, or world SFX if unlocked and sound volume > 0. */
  public playSfx(
    id: SfxId,
    opts?: { readonly volume?: number; readonly pan?: number; readonly pitchMultiplier?: number },
  ): void {
    if (this.disposed || this.isHidden || !this._unlocked || !this._settings.soundEnabled) {
      return;
    }
    this.sfxSynth?.play(id, opts?.volume ?? 1, opts?.pan ?? 0, opts?.pitchMultiplier ?? 1);
  }

  /**
   * Plays spatially attenuated, stereo-panned villager work foley, cleanly culling
   * off-screen sources beyond `14u` from camera focus and respecting global foley caps.
   */
  public playWorldFoley(
    kind: WorldFoleyKind,
    worldX: number,
    worldZ: number,
    cameraTargetX: number,
    cameraTargetZ: number,
    cameraZoom: number,
  ): void {
    if (this.disposed || this.isHidden || !this._unlocked || !this._settings.soundEnabled) {
      return;
    }

    const spatial = computeSpatialAttenuation(
      worldX,
      worldZ,
      cameraTargetX,
      cameraTargetZ,
      cameraZoom,
    );
    if (spatial.culled) return;

    const sfxId = FOLEY_TO_SFX[kind];
    this.sfxSynth?.play(sfxId, spatial.volume, spatial.pan);
  }

  /** Advances the ambient nature bed and lookahead generative acoustic music scheduler. */
  public update(
    dtSeconds: number,
    phase: WorldAtmospherePhase,
    cameraZoom: number,
    hasPonds: boolean,
  ): void {
    if (this.disposed || this.isHidden || !this._unlocked) return;

    const zoomScale = computeZoomAudioScale(cameraZoom);
    this.ambientEngine?.update(
      dtSeconds,
      phase,
      zoomScale,
      hasPonds,
      this._settings.soundEnabled,
    );
    this.musicEngine?.update(dtSeconds, phase, this._settings.musicEnabled);
  }

  /** Cleanly removes all DOM listeners, disposes active synth voices, and closes Web Audio. */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this._unlocked = false;

    this.detachGestureListeners();
    if (this.visibilityAttached && globalThis.document) {
      globalThis.document.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.visibilityAttached = false;
    }

    this.ambientEngine?.dispose();
    this.musicEngine?.dispose();
    this.ambientEngine = null;
    this.musicEngine = null;
    this.sfxSynth = null;

    safeDisconnect(this.sfxBus);
    safeDisconnect(this.ambienceBus);
    safeDisconnect(this.musicBus);
    safeDisconnect(this.masterBus);
    safeDisconnect(this.compressor);

    this.sfxBus = null;
    this.ambienceBus = null;
    this.musicBus = null;
    this.masterBus = null;
    this.compressor = null;

    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && typeof ctx.close === 'function' && ctx.state !== 'closed') {
      try {
        const res = ctx.close();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore close errors in restricted environments
      }
    }
  }

  private initializeAudioGraph(ctx: AudioContext): void {
    const now = Math.max(0, Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0);

    const sfxBus = ctx.createGain();
    const ambienceBus = ctx.createGain();
    const musicBus = ctx.createGain();
    const masterBus = ctx.createGain();

    sfxBus.gain.setValueAtTime(clamp01(this._settings.soundVolume / 100), now);
    ambienceBus.gain.setValueAtTime(clamp01(this._settings.soundVolume / 100), now);
    musicBus.gain.setValueAtTime(clamp01(this._settings.musicVolume / 100), now);
    masterBus.gain.setValueAtTime(MASTER_BUS_GAIN, now);

    sfxBus.connect(masterBus);
    ambienceBus.connect(masterBus);
    musicBus.connect(masterBus);

    let compressor: DynamicsCompressorNode | null = null;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-12, now);
      compressor.knee.setValueAtTime(18, now);
      compressor.ratio.setValueAtTime(4, now);
      compressor.attack.setValueAtTime(0.006, now);
      compressor.release.setValueAtTime(0.18, now);
      masterBus.connect(compressor);
      compressor.connect(ctx.destination);
    } else {
      masterBus.connect(ctx.destination);
    }

    const noiseBuffers = createSharedNoiseBuffers(ctx);

    this.ctx = ctx;
    this.sfxBus = sfxBus;
    this.ambienceBus = ambienceBus;
    this.musicBus = musicBus;
    this.masterBus = masterBus;
    this.compressor = compressor;

    this.sfxSynth = new SfxSynth(ctx, sfxBus, noiseBuffers);
    this.ambientEngine = new AmbientNatureEngine(ctx, ambienceBus, noiseBuffers);
    this.ambientEngine.setSpatialContext(this._spatialContext);
    this.musicEngine = new PastoralMusicEngine(ctx, musicBus, noiseBuffers);
  }

  private detachGestureListeners(): void {
    if (!this.gestureTarget) return;
    const target = this.gestureTarget;
    this.gestureTarget = null;
    const opts: EventListenerOptions = { capture: true };
    target.removeEventListener('pointerdown', this.onUserGesture, opts);
    target.removeEventListener('touchstart', this.onUserGesture, opts);
    target.removeEventListener('keydown', this.onUserGesture, opts);
  }

  private handleHidden(): void {
    this.isHidden = true;
    if (this.ctx && this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
      try {
        const res = this.ctx.suspend();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore suspend errors
      }
    }
  }

  private handleVisible(): void {
    this.isHidden = false;
    this.sfxSynth?.resetCooldowns();
    if (
      this._unlocked &&
      this.ctx &&
      this.ctx.state === 'suspended' &&
      typeof this.ctx.resume === 'function'
    ) {
      try {
        const res = this.ctx.resume();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore resume errors
      }
    }
  }
}
