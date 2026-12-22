import type * as THREE from 'three';

export type GraphicsQualitySetting = 'auto' | 'eco' | 'hd';
export type ResolvedGraphicsTier = 'eco' | 'hd';

export const HD_SHADOW_UPDATE_INTERVAL_SEC = 1 / 30;
export const ECO_SHADOW_UPDATE_INTERVAL_SEC = 1 / 24;

export interface HardwareCapabilitySnapshot {
  readonly maxTextureSize: number;
  readonly maxSamples: number;
  readonly supportsHalfFloatRenderTarget: boolean;
  readonly supportsGpuTimerQuery: boolean;
  readonly unmaskedRenderer: string;
  /** Optional mobile/touch override (`maxTouchPoints > 0` or narrow `< 1024px` landscape viewport). */
  readonly isMobileOrTouch?: boolean;
}

/**
 * Detects mobile/touch devices (`maxTouchPoints > 0` or narrow `< 1024` CSS px viewport)
 * safely across browser, Android WebView, and headless Vitest environments.
 */
export function detectMobileOrTouchEnvironment(
  hw?: Pick<HardwareCapabilitySnapshot, 'isMobileOrTouch'>,
): boolean {
  if (typeof hw?.isMobileOrTouch === 'boolean') {
    return hw.isMobileOrTouch;
  }
  const maxTouch =
    typeof navigator !== 'undefined' && typeof navigator.maxTouchPoints === 'number'
      ? navigator.maxTouchPoints
      : 0;
  if (maxTouch > 0) return true;
  const vpWidth =
    typeof window !== 'undefined' && typeof window.innerWidth === 'number' && window.innerWidth > 0
      ? window.innerWidth
      : Infinity;
  return vpWidth < 1024;
}

export interface GraphicsQualityProfile {
  readonly setting: GraphicsQualitySetting;
  readonly tier: ResolvedGraphicsTier;
  readonly maxDpr: number;
  /** Extra render-scale multiplier applied only when CSS DPR <= 1.15 (sharpens 1080p/1440p desktop monitors). */
  readonly desktopSsaaScale: number;
  readonly maxBufferHeight: number;
  readonly msaaSamples: number;
  readonly useHdrFloatBuffer: boolean;
  readonly shadowMapRes: 1024 | 2048 | 4096;
  /** True in both HD and Eco so swaying canopies match main-pass wind in shadow maps. */
  readonly shadowSplitFoliageWind: boolean;
  /** Minimum interval between shadow-map renders (0 = every frame with static-caster cache). */
  readonly shadowUpdateIntervalSec: number;
  /** True in HD for 9-tap Poisson/RGSS contact shadows; false in Eco for 1-tap bilinear PCF. */
  readonly shadowHighQualityPcf: boolean;
  readonly enableContactAo: boolean;
  readonly enableKawaseBloom: boolean;
  readonly maxActiveNightSockets: number;
  readonly coalescePlotSockets: boolean;
  readonly grassDensityScale: number;
  readonly vfxBudgetScale: number;
  /** Target frame-rate cap (0 = uncapped native display refresh in HD, 60 = paced ceiling in Eco). */
  readonly maxFps: number;
  readonly aggressiveOffscreenRigSleep: boolean;
}

const WEAK_OR_SOFTWARE_GPU_PATTERNS: readonly RegExp[] = [
  /swiftshader/i,
  /llvmpipe/i,
  /softpipe/i,
  /software rasterizer/i,
  /basic render driver/i,
  /mesa offscreen/i,
  /powervr/i,
  /xclipse\s*5\d\d/i,
  /intel\(r\)\s*(hd|iris\s*plus)\s*graphics/i,
  /uhd graphics\s*(6\d\d|7[0-3]\d)/i,
  /mali-(t\d+|g(31|51|52|57|68|71|72|76|610))\b/i,
  /adreno\s*\(?tm\)?\s*(3\d\d|4\d\d|5\d\d|61\d|620|630|640|642|650)\b/i,
  /apple\s*a(9|10|11|12)\b/i,
];

/**
 * Pure Frame-0 classifier deciding whether `Auto` should start in `HD` or fast-fail straight to `Eco`.
 */
export function classifyInitialAutoTier(hw: HardwareCapabilitySnapshot): ResolvedGraphicsTier {
  if (hw.maxTextureSize < 4096 || hw.maxSamples < 2) {
    return 'eco';
  }
  const rendererName = hw.unmaskedRenderer.trim();
  if (rendererName.length > 0) {
    for (const pattern of WEAK_OR_SOFTWARE_GPU_PATTERNS) {
      if (pattern.test(rendererName)) {
        return 'eco';
      }
    }
  }
  return 'hd';
}

/**
 * Builds the concrete pipeline/shader/scene profile for a setting + resolved tier + hardware capabilities.
 */
export function buildGraphicsQualityProfile(
  setting: GraphicsQualitySetting,
  resolvedTier: ResolvedGraphicsTier,
  hw: HardwareCapabilitySnapshot,
  _ssaaTrimmed = false,
): GraphicsQualityProfile {
  const safeMaxSamples = Math.max(0, hw.maxSamples || 0);
  const isMobile = detectMobileOrTouchEnvironment(hw);

  if (resolvedTier === 'eco') {
    return {
      setting,
      tier: 'eco',
      maxDpr: 1.75,
      desktopSsaaScale: 1.0,
      maxBufferHeight: 1440,
      msaaSamples: Math.min(2, safeMaxSamples),
      useHdrFloatBuffer: false,
      shadowMapRes: 2048,
      shadowSplitFoliageWind: true,
      shadowUpdateIntervalSec: ECO_SHADOW_UPDATE_INTERVAL_SEC,
      shadowHighQualityPcf: false,
      enableContactAo: false,
      enableKawaseBloom: false,
      maxActiveNightSockets: 48,
      coalescePlotSockets: true,
      grassDensityScale: 0.65,
      vfxBudgetScale: 0.5,
      maxFps: 60,
      aggressiveOffscreenRigSleep: true,
    };
  }

  const can4kShadow = hw.maxTextureSize >= 4096;
  return {
    setting,
    tier: 'hd',
    maxDpr: 2.25,
    desktopSsaaScale: 1.0,
    maxBufferHeight: 2160,
    msaaSamples: Math.min(4, safeMaxSamples),
    // QuackShader outputs strictly clamped SDR sRGB [0.07, 0.965]; RGBA8 halves MSAA tile-SRAM bandwidth!
    useHdrFloatBuffer: false,
    shadowMapRes: can4kShadow ? 4096 : 2048,
    shadowSplitFoliageWind: true,
    shadowUpdateIntervalSec: HD_SHADOW_UPDATE_INTERVAL_SEC,
    shadowHighQualityPcf: true,
    enableContactAo: false,
    enableKawaseBloom: true,
    maxActiveNightSockets: 64,
    coalescePlotSockets: false,
    grassDensityScale: 1.0,
    vfxBudgetScale: 1.0,
    // Cap mobile/touch devices to a steady 60 FPS in Auto & mobile HD to prevent 120Hz thermal throttling,
    // while keeping desktop HD uncapped (`0`) for native ProMotion / high-refresh desktop monitors.
    maxFps: isMobile ? 60 : 0,
    aggressiveOffscreenRigSleep: false,
  };
}

/**
 * Queries real WebGL2 context limits & extensions safely (never throws when extensions are masked).
 */
export function probeWebGLHardware(renderer: THREE.WebGLRenderer): HardwareCapabilitySnapshot {
  const gl = renderer.getContext() as WebGL2RenderingContext | null;
  const maxTextureSize = renderer.capabilities.maxTextureSize || 4096;
  const maxSamples = renderer.capabilities.maxSamples ?? 4;

  let supportsHalfFloatRenderTarget = false;
  let supportsGpuTimerQuery = false;
  let unmaskedRenderer = '';

  if (gl) {
    try {
      supportsHalfFloatRenderTarget = Boolean(gl.getExtension('EXT_color_buffer_float'));
      // WebGL2 EXT_color_buffer_float does NOT require multisampling support for RGBA16F on all
      // mobile Adreno/Mali or ANGLE drivers; verify actual RGBA16F MSAA sample support so HD mode
      // never hits GL_INVALID_OPERATION (falling back cleanly to crisp RGBA8 4x MSAA if unsupported).
      if (
        supportsHalfFloatRenderTarget &&
        maxSamples > 1 &&
        typeof gl.getInternalformatParameter === 'function'
      ) {
        const sampleList = gl.getInternalformatParameter(
          gl.RENDERBUFFER,
          gl.RGBA16F,
          gl.SAMPLES,
        ) as Int32Array | null;
        let maxHalfFloatSamples = 0;
        if (sampleList) {
          for (let i = 0; i < sampleList.length; i += 1) {
            if (sampleList[i]! > maxHalfFloatSamples) {
              maxHalfFloatSamples = sampleList[i]!;
            }
          }
        }
        if (maxHalfFloatSamples < Math.min(4, maxSamples)) {
          supportsHalfFloatRenderTarget = false;
        }
      }
    } catch {
      supportsHalfFloatRenderTarget = false;
    }
    try {
      supportsGpuTimerQuery = Boolean(gl.getExtension('EXT_disjoint_timer_query_webgl2'));
    } catch {
      supportsGpuTimerQuery = false;
    }
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const raw = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        if (typeof raw === 'string') unmaskedRenderer = raw;
      }
    } catch {
      unmaskedRenderer = '';
    }
  }

  const domClientWidth =
    (renderer as unknown as { domElement?: { clientWidth?: number } }).domElement?.clientWidth ?? 0;
  const isMobileOrTouch =
    detectMobileOrTouchEnvironment() || (domClientWidth > 0 && domClientWidth < 1024);

  return {
    maxTextureSize,
    maxSamples,
    supportsHalfFloatRenderTarget,
    supportsGpuTimerQuery,
    unmaskedRenderer,
    isMobileOrTouch,
  };
}

function computePercentile85(samples: readonly number[]): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.85));
  return sorted[idx]!;
}

const WARMUP_IGNORE_SEC = 1.8;
const WINDOW_SAMPLE_COUNT = 60;
const SPIKE_REJECT_MS = 125;
const ECO_FALLBACK_THRESHOLD_MS = 19.8;
const ECO_FALLBACK_STREAK_WINDOWS = 3;

export interface AutoQualityCallbacks {
  readonly onProfileChanged?: (profile: GraphicsQualityProfile) => void;
}

/**
 * Closed-loop hardware + frame-pacing quality controller for `Auto · Eco · HD`:
 * - `eco` / `hd` lock directly to that exact tier.
 * - `auto` uses Frame-0 capability classification + post-warmup rolling p85 frame/GPU telemetry
 *   stepping cleanly from `HD` to latched `Eco` only under sustained >19.8ms load.
 */
export class AutoQualityController {
  private readonly hw: HardwareCapabilitySnapshot;
  private readonly callbacks: AutoQualityCallbacks;
  private setting: GraphicsQualitySetting;
  private autoTier: ResolvedGraphicsTier;
  private profile: GraphicsQualityProfile;

  private warmupRemainingSec = WARMUP_IGNORE_SEC;
  private readonly frameSamplesMs: number[] = [];
  private ecoSlowStreak = 0;

  constructor(
    hw: HardwareCapabilitySnapshot,
    initialSetting: GraphicsQualitySetting = 'auto',
    callbacks: AutoQualityCallbacks = {},
  ) {
    this.hw = hw;
    this.callbacks = callbacks;
    this.setting = initialSetting;
    this.autoTier = classifyInitialAutoTier(hw);
    this.profile = this.computeCurrentProfile();
  }

  public get currentProfile(): GraphicsQualityProfile {
    return this.profile;
  }

  public get currentSetting(): GraphicsQualitySetting {
    return this.setting;
  }

  public get resolvedTier(): ResolvedGraphicsTier {
    return this.profile.tier;
  }

  private computeCurrentProfile(): GraphicsQualityProfile {
    const tier: ResolvedGraphicsTier =
      this.setting === 'auto' ? this.autoTier : this.setting;
    return buildGraphicsQualityProfile(this.setting, tier, this.hw, false);
  }

  public setSetting(next: GraphicsQualitySetting): GraphicsQualityProfile {
    if (next === this.setting) return this.profile;
    this.setting = next;
    if (next === 'auto') {
      // Fresh evaluation when user explicitly re-enables Auto
      this.autoTier = classifyInitialAutoTier(this.hw);
      this.resetTelemetry(WARMUP_IGNORE_SEC);
    } else {
      this.resetTelemetry(0);
    }
    const prev = this.profile;
    this.profile = this.computeCurrentProfile();
    if (prev.tier !== this.profile.tier || prev.setting !== this.profile.setting) {
      this.callbacks.onProfileChanged?.(this.profile);
    }
    return this.profile;
  }

  /** Call after tab visibility restore or large synchronous scene load to ignore transient spikes. */
  public notifyTransientLoad(graceSeconds = 1.2): void {
    this.warmupRemainingSec = Math.max(this.warmupRemainingSec, graceSeconds);
    this.frameSamplesMs.length = 0;
  }

  private resetTelemetry(warmupSec: number): void {
    this.warmupRemainingSec = warmupSec;
    this.frameSamplesMs.length = 0;
    this.ecoSlowStreak = 0;
  }

  /**
   * Feeds active visible frame duration (ms) and optional hardware GPU timer measurement (ms).
   */
  public recordFrameSample(frameDeltaMs: number, gpuElapsedMs?: number | null): void {
    if (this.setting !== 'auto' || this.autoTier === 'eco') return;
    if (!Number.isFinite(frameDeltaMs) || frameDeltaMs <= 0) return;

    // Ignore long background tab-switch / OS sleep spikes
    if (frameDeltaMs > SPIKE_REJECT_MS) {
      this.frameSamplesMs.length = 0;
      return;
    }

    if (this.warmupRemainingSec > 0) {
      this.warmupRemainingSec = Math.max(0, this.warmupRemainingSec - frameDeltaMs / 1000);
      return;
    }

    const effectiveMs =
      typeof gpuElapsedMs === 'number' && Number.isFinite(gpuElapsedMs) && gpuElapsedMs > 0
        ? Math.max(gpuElapsedMs, frameDeltaMs * 0.85)
        : frameDeltaMs;

    this.frameSamplesMs.push(effectiveMs);
    if (this.frameSamplesMs.length < WINDOW_SAMPLE_COUNT) return;

    const p85 = computePercentile85(this.frameSamplesMs);
    this.frameSamplesMs.length = 0;

    if (p85 > ECO_FALLBACK_THRESHOLD_MS) {
      this.ecoSlowStreak += 1;
      if (this.ecoSlowStreak >= ECO_FALLBACK_STREAK_WINDOWS) {
        this.autoTier = 'eco';
        this.ecoSlowStreak = 0;
        this.profile = this.computeCurrentProfile();
        this.callbacks.onProfileChanged?.(this.profile);
      }
    } else {
      this.ecoSlowStreak = 0;
    }
  }
}
