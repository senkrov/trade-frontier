import * as THREE from 'three';
import {
  CELL_WORLD_SIZE,
  evaluateWorldClock,
  type MicroBounds,
  type WorldClockSnapshot,
} from '../core';
import {
  DYNAMIC_SHADOW_LAYER,
  FOLIAGE_SHADOW_LAYER,
  MAX_LANTERN_LIGHTS,
  SHADOW_CASTER_LAYER,
  SHADOW_MAP_RESOLUTION,
  syncLinearToSrgbColor,
  type QuackSharedUniforms,
} from './quackShader';

export { SHADOW_CASTER_LAYER, FOLIAGE_SHADOW_LAYER, DYNAMIC_SHADOW_LAYER };

export type LightSocketKind = 'lantern' | 'window' | 'hearth';

export interface RegisteredLightSocket {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly kind: LightSocketKind;
  readonly phase: number;
  /** Lower number wins priority when trimming (0 = player-placed street lamps & torches). */
  readonly priority?: number;
  /** Optional group ID used to coalesce multi-torch open plots cleanly into 1 broad warm light. */
  readonly coalesceGroup?: string;
  /** Optional per-socket intensity multiplier (e.g. coalesced multi-torch plots). */
  readonly intensityScale?: number;
}

export interface CameraFrustumHint {
  readonly focusX: number;
  readonly focusZ: number;
  /** Orthographic camera frustum world width (`right - left`). */
  readonly viewWidth: number;
  /** Orthographic camera frustum world height (`top - bottom`). */
  readonly viewHeight: number;
}

interface PreparedSocket extends RegisteredLightSocket {
  readonly intensityScale: number;
  readonly edgeFade: number;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3 - 2 * t);
}

function srgbColor(hex: number): THREE.Color {
  return new THREE.Color(hex);
}

const PALETTE = {
  // Crisp, vibrant sunlit Trade Nations day with cool emerald-teal shadows
  dayKey: srgbColor(0xfff5d8),
  daySky: srgbColor(0x9adbf0),
  dayGround: srgbColor(0x3a8240),
  dayGrassShadow: srgbColor(0x246141),
  dayArchShadow: srgbColor(0x34526e),
  dayFog: srgbColor(0xcce5ea),
  dayOutline: new THREE.Vector3(0.095, 0.175, 0.165),

  dawnKey: srgbColor(0xffc299),
  dawnSky: srgbColor(0x88b4d6),
  dawnGround: srgbColor(0x366944),
  dawnGrassShadow: srgbColor(0x255342),
  dawnArchShadow: srgbColor(0x3a486b),
  dawnFog: srgbColor(0xd6bfb3),
  dawnOutline: new THREE.Vector3(0.10, 0.16, 0.19),

  // Vibrant golden-amber dusk with crisp violet-indigo twilight sky
  duskKey: srgbColor(0xff9b4f),
  duskSky: srgbColor(0x636399),
  duskGround: srgbColor(0x2c4f44),
  duskGrassShadow: srgbColor(0x1f4946),
  duskArchShadow: srgbColor(0x363e66),
  duskFog: srgbColor(0x9a757e),
  duskOutline: new THREE.Vector3(0.105, 0.145, 0.205),

  // Crisp, vibrant twilight-blue moonlit night (never muddy grey!)
  nightKey: srgbColor(0x74a6eb),
  nightSky: srgbColor(0x254873),
  nightGround: srgbColor(0x1a333d),
  nightGrassShadow: srgbColor(0x16333d),
  nightArchShadow: srgbColor(0x213a5c),
  nightFog: srgbColor(0x1b2d42),
  nightOutline: new THREE.Vector3(0.085, 0.135, 0.185),
} as const;

/**
 * Coalesces sockets sharing the same `coalesceGroup` (e.g., 5 perimeter torches on a Wheat Farm Lv.1)
 * into a single warm centroid socket for Eco mode so 1 farm consumes 1 light slot instead of 5.
 */
export function coalesceGroupedSockets(
  sockets: readonly RegisteredLightSocket[],
): RegisteredLightSocket[] {
  const out: RegisteredLightSocket[] = [];
  const groups = new Map<string, RegisteredLightSocket[]>();

  for (const s of sockets) {
    if (!s.coalesceGroup) {
      out.push(s);
      continue;
    }
    let bucket = groups.get(s.coalesceGroup);
    if (!bucket) {
      bucket = [];
      groups.set(s.coalesceGroup, bucket);
    }
    bucket.push(s);
  }

  for (const [groupKey, bucket] of groups.entries()) {
    if (bucket.length === 1) {
      out.push(bucket[0]!);
      continue;
    }
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let maxR = 0;
    let minPriority = Infinity;
    for (const b of bucket) {
      sx += b.x;
      sy += b.y;
      sz += b.z;
      if (b.radius > maxR) maxR = b.radius;
      const p = b.priority ?? 1;
      if (p < minPriority) minPriority = p;
    }
    const inv = 1 / bucket.length;
    const cx = sx * inv;
    const cy = sy * inv;
    const cz = sz * inv;
    let maxSpread = 0;
    for (const b of bucket) {
      const d = Math.hypot(b.x - cx, b.z - cz);
      if (d > maxSpread) maxSpread = d;
    }
    let allWindows = true;
    let hasHearth = false;
    for (const b of bucket) {
      if (b.kind !== 'window') allWindows = false;
      if (b.kind === 'hearth') hasHearth = true;
    }
    const mergedKind: LightSocketKind = allWindows ? 'window' : hasHearth ? 'hearth' : 'lantern';
    const maxCapRadius = mergedKind === 'window' ? 6.4 : 8.4;
    out.push({
      x: cx,
      y: cy,
      z: cz,
      radius: Math.min(maxCapRadius, maxR + maxSpread * 0.65),
      kind: mergedKind,
      phase: bucket[0]!.phase,
      priority: Number.isFinite(minPriority) ? minPriority : 1,
      coalesceGroup: groupKey,
      intensityScale: mergedKind === 'window' ? 1.12 : 1.05,
    });
  }

  return out;
}

const INV_SQRT2 = Math.SQRT1_2;
const INV_SQRT6 = 1 / Math.sqrt(6);

/**
 * Pure isometric screen-rectangle frustum culling, off-screen fade & aspect-balanced socket selector.
 * Keeps every light whose illumination pool overlaps the visible viewport at full brightness
 * (including far left/right edges on wide 16:9 / 20:9 displays), fading smoothly only off-screen.
 */
export function selectVisibleNightSockets(
  allSockets: readonly RegisteredLightSocket[],
  frustum: CameraFrustumHint,
  maxCount: number,
  coalescePlots: boolean,
): PreparedSocket[] {
  if (allSockets.length === 0 || maxCount <= 0) return [];
  const cap = Math.min(MAX_LANTERN_LIGHTS, Math.max(1, Math.floor(maxCount)));

  const halfW = Math.max(4, frustum.viewWidth * 0.5);
  const halfH = Math.max(4, frustum.viewHeight * 0.5);
  const offscreenFadeMargin = 3.5;

  const evaluatePool = (
    pool: readonly RegisteredLightSocket[],
  ): { readonly socket: PreparedSocket; readonly score: number; readonly onScreen: boolean }[] => {
    const out: { readonly socket: PreparedSocket; readonly score: number; readonly onScreen: boolean }[] = [];
    for (let i = 0; i < pool.length; i += 1) {
      const s = pool[i]!;
      const dx = s.x - frustum.focusX;
      const dz = s.z - frustum.focusZ;
      const projX = (dx - dz) * INV_SQRT2;
      const projY = (-(dx + dz) + 2 * (s.y - 0.5)) * INV_SQRT6;

      // Exact screen-space illumination footprint in True Isometric 35.264° projection
      const lightScreenRx = s.radius;
      const lightScreenRy = s.radius * 0.68;
      const outX = Math.max(0, Math.abs(projX) - (halfW + lightScreenRx));
      const outY = Math.max(0, Math.abs(projY) - (halfH + lightScreenRy));
      const overshoot = Math.hypot(outX, outY);

      if (overshoot >= offscreenFadeMargin) continue;

      const onScreen = overshoot <= 1e-4;
      const edgeFade = onScreen
        ? 1.0
        : 1.0 - smoothstep(0, offscreenFadeMargin, overshoot);
      if (edgeFade <= 0.01) continue;

      // Strictly keep on-screen lights ahead of off-screen margin lights, with aspect-normalized screen distance
      const prio = s.priority ?? (s.kind === 'lantern' ? 1 : s.kind === 'hearth' ? 1.3 : 1.8);
      const prioBias = prio === 0 ? -0.45 : (prio - 1) * 0.18;
      const normScreenDist = Math.hypot(projX / halfW, projY / halfH);
      const score = (onScreen ? 0 : 100 + overshoot * 10) + normScreenDist + prioBias;

      out.push({
        socket: {
          ...s,
          intensityScale: s.intensityScale ?? 1.0,
          edgeFade,
        },
        score,
        onScreen,
      });
    }
    return out;
  };

  let candidates = evaluatePool(coalescePlots ? coalesceGroupedSockets(allSockets) : allSockets);
  if (!coalescePlots) {
    let onScreenCount = 0;
    for (let i = 0; i < candidates.length; i += 1) {
      if (candidates[i]!.onScreen) onScreenCount += 1;
    }
    // Automatically coalesce multi-torch farm plots in large HD towns before dropping any visible edge light
    if (onScreenCount > cap) {
      candidates = evaluatePool(coalesceGroupedSockets(allSockets));
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  const trimmed = candidates.slice(0, cap);

  // Smooth fade only on the final overflow slots when total visible lights exceed GPU budget
  return trimmed.map((entry, idx) => {
    const rankFade =
      candidates.length > cap && idx >= cap - 2
        ? idx === cap - 1
          ? 0.55
          : 0.82
        : 1.0;
    return {
      ...entry.socket,
      edgeFade: entry.socket.edgeFade * rankFade,
    };
  });
}

export class LightingSystem {
  public readonly shadowCamera: THREE.OrthographicCamera;
  public readonly coolOutlineTint = new THREE.Vector3(0.102, 0.169, 0.145);

  private readonly sharedUniforms: QuackSharedUniforms;
  private allSockets: RegisteredLightSocket[] = [];
  private sockets: PreparedSocket[] = [];
  private islandCenter = new THREE.Vector3(22.5, 0, 22.5);
  private islandMaxSpan = 60;
  private shadowMapRes = SHADOW_MAP_RESOLUTION;
  private maxNightSockets = MAX_LANTERN_LIGHTS;
  private coalescePlotSockets = false;

  private frustumHint: CameraFrustumHint = {
    focusX: 22.5,
    focusZ: 22.5,
    viewWidth: 42,
    viewHeight: 24,
  };
  /** Snapshot of the frustum at the last `selectVisibleNightSockets` evaluation (prevents smooth-pan drift bug). */
  private lastSelectedFrustum: CameraFrustumHint | null = null;
  private socketsDirty = false;
  private shadowCameraDirty = true;
  private lastSnappedCx = Number.NaN;
  private lastSnappedCy = Number.NaN;
  private lastSpan = Number.NaN;
  private readonly lastLightDir = new THREE.Vector3();

  private readonly tmpLightDir = new THREE.Vector3();
  private readonly tmpSunDir = new THREE.Vector3();
  private readonly tmpMoonDir = new THREE.Vector3(-0.46, 0.86, 0.28).normalize();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpWorldUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpCamPos = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpFocusAnchor = new THREE.Vector3();
  private readonly tmpColorA = new THREE.Color();

  constructor(sharedUniforms: QuackSharedUniforms) {
    this.sharedUniforms = sharedUniforms;
    this.shadowCamera = new THREE.OrthographicCamera(-30, 30, 30, -30, 1, 180);
    this.shadowCamera.layers.set(SHADOW_CASTER_LAYER);
  }

  public get didShadowFrustumMove(): boolean {
    return this.shadowCameraDirty;
  }

  public setQualityParams(opts: {
    readonly shadowMapRes: number;
    readonly shadowHighQualityPcf: boolean;
    readonly maxActiveNightSockets: number;
    readonly coalescePlotSockets: boolean;
  }): void {
    const nextRes = Math.max(512, Math.floor(opts.shadowMapRes));
    if (nextRes !== this.shadowMapRes) {
      this.shadowMapRes = nextRes;
      this.sharedUniforms.uShadowMapRes.value = nextRes;
      this.shadowCameraDirty = true;
    }
    this.sharedUniforms.uShadowQuality.value = opts.shadowHighQualityPcf ? 1.0 : 0.0;
    if (
      opts.maxActiveNightSockets !== this.maxNightSockets ||
      opts.coalescePlotSockets !== this.coalescePlotSockets
    ) {
      this.maxNightSockets = opts.maxActiveNightSockets;
      this.coalescePlotSockets = opts.coalescePlotSockets;
      this.lastSelectedFrustum = null;
      this.socketsDirty = true;
    }
  }

  public setIslandBounds(bounds: MicroBounds): void {
    const minPlayX = bounds.minMicroCol * CELL_WORLD_SIZE;
    const maxPlayX = (bounds.maxMicroCol + 1) * CELL_WORLD_SIZE;
    const minPlayZ = bounds.minMicroRow * CELL_WORLD_SIZE;
    const maxPlayZ = (bounds.maxMicroRow + 1) * CELL_WORLD_SIZE;
    this.sharedUniforms.uFogBounds.value.set(minPlayX, maxPlayX, minPlayZ, maxPlayZ);

    this.islandCenter.set((minPlayX + maxPlayX) * 0.5, 0, (minPlayZ + maxPlayZ) * 0.5);
    const diag = Math.hypot(maxPlayX - minPlayX, maxPlayZ - minPlayZ);
    this.islandMaxSpan = Math.max(48, Math.ceil(diag * 1.18));
    this.shadowCameraDirty = true;
    this.lastSelectedFrustum = null;
    this.socketsDirty = true;
  }

  public setLightSockets(
    sockets: readonly RegisteredLightSocket[],
    focusXZ?: { readonly x: number; readonly z: number },
  ): void {
    this.allSockets = [...sockets];
    if (focusXZ !== undefined) {
      this.frustumHint = {
        ...this.frustumHint,
        focusX: focusXZ.x,
        focusZ: focusXZ.z,
      };
    }
    this.lastSelectedFrustum = null;
    this.socketsDirty = true;
  }

  /** Alias for `setLightSockets` allowing focus-sorted lantern/torch prioritization. */
  public setLanternLights(
    sockets: readonly RegisteredLightSocket[],
    focusXZ?: { readonly x: number; readonly z: number },
  ): void {
    this.setLightSockets(sockets, focusXZ);
  }

  /** Updates camera focus & visible orthographic frustum dimensions for tight shadow fitting & socket culling. */
  public setCameraFrustum(hint: CameraFrustumHint): void {
    this.frustumHint = hint;
    const ref = this.lastSelectedFrustum;
    if (
      !ref ||
      Math.hypot(hint.focusX - ref.focusX, hint.focusZ - ref.focusZ) >= 0.22 ||
      Math.abs(hint.viewWidth - ref.viewWidth) >= 0.25 ||
      Math.abs(hint.viewHeight - ref.viewHeight) >= 0.25
    ) {
      this.socketsDirty = true;
    }
  }

  /** Legacy compatibility helper updating focus XZ only. */
  public setLightFocus(focusXZ?: { readonly x: number; readonly z: number }): void {
    if (!focusXZ) return;
    this.setCameraFrustum({
      ...this.frustumHint,
      focusX: focusXZ.x,
      focusZ: focusXZ.z,
    });
  }

  public update(
    elapsedTimeSec: number,
    worldClockSeconds: number,
    dayNumber: number,
  ): WorldClockSnapshot {
    const snap = evaluateWorldClock(worldClockSeconds, dayNumber);
    const u = this.sharedUniforms;

    u.uTime.value = elapsedTimeSec;
    u.uDaylight.value = snap.daylightFactor;
    u.uArtificialLight.value = snap.artificialLightFactor;
    const warmGlow = smoothstep(0.1, 0.5, snap.artificialLightFactor);
    u.uWarmGlow.value = warmGlow;
    u.uTwilightWarmth.value = snap.twilightWarmth;

    // Directional Sun/Moon trajectory across the 45m cycle (day = 0..1800s, night = 1800..2700s).
    // Pop-free twilight choreography:
    //   1. uDaylight in [0.32, 1.00]: 100% Sun, uShadowStrength = 1.0
    //   2. uDaylight in [0.14, 0.32]: Sun stays locked while Sun shadows fade smoothly 1.0 -> 0.0
    //   3. uDaylight in [0.04, 0.14]: uShadowStrength === 0.0 while uLightDir swings smoothly Sun <-> Moon
    //   4. uDaylight in [0.00, 0.04]: Moon stays locked while soft Moon shadows ramp 0.0 <-> 0.56
    const dayFrac = clamp01(snap.cycleSeconds / 1800);
    const sunAzimuth = -0.36 + dayFrac * 0.68;
    const sunElevation = 0.5 + Math.sin(dayFrac * Math.PI) * 0.42;
    this.tmpSunDir.set(0.68, sunElevation, sunAzimuth).normalize();

    const moonBlend = snap.isNight
      ? 1.0
      : 1.0 - smoothstep(0.06, 0.16, snap.daylightFactor);
    this.tmpLightDir
      .copy(this.tmpSunDir)
      .lerp(this.tmpMoonDir, moonBlend)
      .normalize();
    u.uLightDir.value.copy(this.tmpLightDir);

    const sunShadowStrength = smoothstep(0.16, 0.52, snap.daylightFactor);
    const moonShadowStrength = (1.0 - smoothstep(0.0, 0.06, snap.daylightFactor)) * 0.56;
    u.uShadowStrength.value = Math.max(sunShadowStrength, moonShadowStrength);

    const isDawnSide = snap.cycleSeconds < 900;
    const twilightKey = isDawnSide ? PALETTE.dawnKey : PALETTE.duskKey;
    const twilightSky = isDawnSide ? PALETTE.dawnSky : PALETTE.duskSky;
    const twilightGround = isDawnSide ? PALETTE.dawnGround : PALETTE.duskGround;
    const twilightGrassShad = isDawnSide ? PALETTE.dawnGrassShadow : PALETTE.duskGrassShadow;
    const twilightArchShad = isDawnSide ? PALETTE.dawnArchShadow : PALETTE.duskArchShadow;
    const twilightFog = isDawnSide ? PALETTE.dawnFog : PALETTE.duskFog;
    const twilightOut = isDawnSide ? PALETTE.dawnOutline : PALETTE.duskOutline;

    u.uKeyColor.value
      .copy(PALETTE.nightKey)
      .lerp(PALETTE.dayKey, snap.daylightFactor)
      .lerp(twilightKey, snap.twilightWarmth * 0.78);
    syncLinearToSrgbColor(u.uKeyColor.value, u.uKeyColorSrgb.value);

    u.uKeyIntensity.value =
      0.42 + snap.daylightFactor * 0.88 - snap.twilightWarmth * 0.14;

    u.uSkyColor.value
      .copy(PALETTE.nightSky)
      .lerp(PALETTE.daySky, snap.daylightFactor)
      .lerp(twilightSky, snap.twilightWarmth * 0.72);
    syncLinearToSrgbColor(u.uSkyColor.value, u.uSkyColorSrgb.value);

    u.uGroundColor.value
      .copy(PALETTE.nightGround)
      .lerp(PALETTE.dayGround, snap.daylightFactor)
      .lerp(twilightGround, snap.twilightWarmth * 0.65);
    syncLinearToSrgbColor(u.uGroundColor.value, u.uGroundColorSrgb.value);

    u.uGrassShadowColor.value
      .copy(PALETTE.nightGrassShadow)
      .lerp(PALETTE.dayGrassShadow, snap.daylightFactor)
      .lerp(twilightGrassShad, snap.twilightWarmth * 0.6);
    syncLinearToSrgbColor(u.uGrassShadowColor.value, u.uGrassShadowColorSrgb.value);

    this.tmpColorA
      .copy(PALETTE.nightArchShadow)
      .lerp(PALETTE.dayArchShadow, snap.daylightFactor)
      .lerp(twilightArchShad, snap.twilightWarmth * 0.6);
    u.uArchShadowTint.value.copy(this.tmpColorA);
    syncLinearToSrgbColor(u.uArchShadowTint.value, u.uArchShadowTintSrgb.value);

    u.uFogColor.value
      .copy(PALETTE.nightFog)
      .lerp(PALETTE.dayFog, snap.daylightFactor)
      .lerp(twilightFog, snap.twilightWarmth * 0.74);
    syncLinearToSrgbColor(u.uFogColor.value, u.uFogColorSrgb.value);

    this.coolOutlineTint
      .copy(PALETTE.nightOutline)
      .lerp(PALETTE.dayOutline, snap.daylightFactor)
      .lerp(twilightOut, snap.twilightWarmth * 0.55);

    // Update viewport-fitted, 3-axis light-space world-snapped orthographic shadow camera
    this.updateSnappedShadowCamera();

    // Refresh visible frustum-culled night sockets when focus/layout/settings changed
    if (
      (this.socketsDirty || (this.lastSelectedFrustum === null && this.allSockets.length > 0)) &&
      warmGlow > 0.002
    ) {
      this.sockets = selectVisibleNightSockets(
        this.allSockets,
        this.frustumHint,
        this.maxNightSockets,
        this.coalescePlotSockets,
      );
      this.lastSelectedFrustum = { ...this.frustumHint };
      this.socketsDirty = false;
    }

    const posArr = u.uLanternPosRadius.value;
    const colArr = u.uLanternColorIntensity.value;
    const activeCount = warmGlow > 0.002 ? Math.min(this.sockets.length, MAX_LANTERN_LIGHTS) : 0;
    u.uLanternCount.value = activeCount;

    for (let i = 0; i < activeCount; i += 1) {
      const s = this.sockets[i]!;
      const dstPos = posArr[i]!;
      const dstCol = colArr[i]!;
      dstPos.set(s.x, s.y, s.z, s.radius);
      const fade = s.edgeFade * s.intensityScale;

      if (s.kind === 'lantern') {
        const breath = 0.96 + 0.04 * Math.sin(elapsedTimeSec * 3.1 + s.phase);
        dstCol.set(1.0, 0.90, 0.72, 1.24 * breath * fade);
      } else if (s.kind === 'hearth') {
        const flicker = 0.92 + 0.08 * Math.sin(elapsedTimeSec * 6.4 + s.phase);
        dstCol.set(1.0, 0.80, 0.54, 1.18 * flicker * fade);
      } else {
        // Warm glowing cottage, workshop & Town Hall windows cast cozy porch & yard bounce!
        dstCol.set(1.0, 0.84, 0.56, 0.90 * fade);
      }
    }

    return snap;
  }

  public clearShadowDirtyFlag(): void {
    this.shadowCameraDirty = false;
  }

  public syncShadowVPUniform(): void {
    this.sharedUniforms.uShadowVPMatrix.value.multiplyMatrices(
      this.shadowCamera.projectionMatrix,
      this.shadowCamera.matrixWorldInverse,
    );
  }

  private updateSnappedShadowCamera(): void {
    // Tightly fit shadow orthographic span to the visible camera frustum (+ upwind tree caster margin),
    // quantized to 4u steps so zooming is rock-steady and panning snaps cleanly in all 3 light-space axes!
    const visDiam = Math.hypot(
      this.frustumHint.viewWidth,
      this.frustumHint.viewHeight * 1.45,
    );
    const desiredSpan = Math.ceil((visDiam + 14.0) / 4.0) * 4.0;
    const span = Math.max(22, Math.min(this.islandMaxSpan + 16, desiredSpan));
    const half = span * 0.5;
    const lightDist = Math.max(56, Math.ceil(this.islandMaxSpan * 0.85));

    this.tmpForward.copy(this.tmpLightDir).negate().normalize();
    this.tmpRight.crossVectors(this.tmpForward, this.tmpWorldUp).normalize();
    this.tmpUp.crossVectors(this.tmpRight, this.tmpForward).normalize();

    const texelWorld = span / Math.max(512, this.shadowMapRes);

    // Shift focus slightly upwind (+3.2u toward light XZ) so tall off-screen trees cast unbroken shadows
    // into the viewport even at 30x hero zoom!
    const horizLen = Math.hypot(this.tmpLightDir.x, this.tmpLightDir.z);
    const upwindShiftX = horizLen > 1e-4 ? (this.tmpLightDir.x / horizLen) * 3.0 : 0;
    const upwindShiftZ = horizLen > 1e-4 ? (this.tmpLightDir.z / horizLen) * 3.0 : 0;

    this.tmpFocusAnchor.set(
      this.frustumHint.focusX + upwindShiftX,
      0.4,
      this.frustumHint.focusZ + upwindShiftZ,
    );
    const cx = this.tmpFocusAnchor.dot(this.tmpRight);
    const cy = this.tmpFocusAnchor.dot(this.tmpUp);
    // Lock forward depth plane strictly to `islandCenter` so panning NEVER drifts `refDepth`!
    const cz = this.islandCenter.dot(this.tmpForward);
    const snappedCx = Math.round(cx / texelWorld) * texelWorld;
    const snappedCy = Math.round(cy / texelWorld) * texelWorld;

    const lightChanged =
      this.lastLightDir.lengthSq() < 0.5 ||
      this.tmpLightDir.dot(this.lastLightDir) < 0.999999;
    const posChanged =
      !Number.isFinite(this.lastSnappedCx) ||
      !Number.isFinite(this.lastSnappedCy) ||
      Math.abs(snappedCx - this.lastSnappedCx) >= 0.5 * texelWorld ||
      Math.abs(snappedCy - this.lastSnappedCy) >= 0.5 * texelWorld;
    const spanChanged = span !== this.lastSpan;

    if (lightChanged || posChanged || spanChanged) {
      this.shadowCameraDirty = true;
    }

    if (!this.shadowCameraDirty) {
      return;
    }

    this.lastSnappedCx = snappedCx;
    this.lastSnappedCy = snappedCy;
    this.lastSpan = span;
    this.lastLightDir.copy(this.tmpLightDir);
    this.sharedUniforms.uShadowTexelWorld.value = texelWorld;

    this.tmpLookTarget
      .set(0, 0, 0)
      .addScaledVector(this.tmpRight, snappedCx)
      .addScaledVector(this.tmpUp, snappedCy)
      .addScaledVector(this.tmpForward, cz);

    this.tmpCamPos
      .copy(this.tmpLookTarget)
      .addScaledVector(this.tmpLightDir, lightDist);

    this.shadowCamera.left = -half;
    this.shadowCamera.right = half;
    this.shadowCamera.top = half;
    this.shadowCamera.bottom = -half;
    this.shadowCamera.near = 2;
    this.shadowCamera.far = lightDist * 2;
    this.shadowCamera.position.copy(this.tmpCamPos);
    this.shadowCamera.up.copy(this.tmpUp);
    this.shadowCamera.lookAt(this.tmpLookTarget);
    this.shadowCamera.updateMatrixWorld(true);
    this.shadowCamera.updateProjectionMatrix();

    this.syncShadowVPUniform();
  }
}
