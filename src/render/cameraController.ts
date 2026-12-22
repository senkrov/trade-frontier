import * as THREE from 'three';
import { CELL_WORLD_SIZE, type MicroBounds } from '../core';

export type CameraPresetName = 'hero' | 'pond' | 'village' | 'hillside' | 'overview';

export interface CameraPresetSpec {
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly zoom: number;
}

const SQRT2 = Math.SQRT2;
const INV_SQRT2 = Math.SQRT1_2;
/** Exact vertical screen-to-ground ratio for True Isometric 35.264° orthographic camera: √(3/2). */
const SQRT_THREE_HALVES = Math.sqrt(1.5);

/** Canonical framing constant: world view height = REF / (zoom * √2). */
const VIEW_FRAMING_REFERENCE = 352;

export const MIN_CAMERA_ZOOM = 5.0;
export const MAX_CAMERA_ZOOM = 30.0;
export const DEFAULT_CAMERA_ZOOM = 10.6;
const CAMERA_OFFSET_DISTANCE = 76;

/** Forgiving thumb tap slop (CSS px) — natural taps never get swallowed as micro-pans. */
export const TOUCH_TAP_SLOP_PX = 13;
/** Slightly forgiving mouse/trackpad click slop so physical clickpads never drop clicks. */
export const MOUSE_TAP_SLOP_PX = 9;
const TAP_MAX_DURATION_MS = 520;
const MULTI_TOUCH_TAP_COOLDOWN_MS = 160;

/** Momentum glide tuning (world units / second, exponential decay per second). */
const INERTIA_DECAY_PER_SEC = 5.4;
const INERTIA_MIN_SPEED = 0.06;
const INERTIA_MAX_SPEED = 85;
const VELOCITY_SAMPLE_WINDOW_MS = 90;
const RELEASE_STILL_MS = 70;
/** A tap that lands while the map is still gliding fast only halts the glide. */
const GLIDE_TAP_SUPPRESS_SPEED = 2.2;

const ZOOM_DAMPING_PER_SEC = 18;
const FLY_DAMPING_PER_SEC = 6.5;
const FOLLOW_DAMPING_PER_SEC = 7.5;

/** Screen-space keyboard pan speed (CSS px/s) & smoothing factor. */
const KEYBOARD_PAN_SPEED_PX_PER_SEC = 620;
const KEYBOARD_PAN_SMOOTHING = 14;
/** Idle window (ms) keeping an active trackpad pan or mouse-wheel zoom burst locked. */
const WHEEL_GESTURE_LOCK_MS = 240;

/** Trackpad 2-finger pan smoothing & OS post-lift momentum tail clamping constants. */
const TRACKPAD_FOLLOW_ACTIVE_PER_SEC = 28;
const TRACKPAD_FOLLOW_TAIL_PER_SEC = 18;
const TRACKPAD_TAIL_ATTENUATION_PER_SEC = 10.5;
const TRACKPAD_TAIL_MAX_RESIDUAL_PX = 82;
const TRACKPAD_TAIL_MAX_DURATION_SEC = 0.36;
const TRACKPAD_TAIL_GAP_RESET_MS = 110;
const TRACKPAD_TAIL_MIN_TICK_PX = 0.35;
const TRACKPAD_PENDING_SNAP_PX = 0.14;
const WHEEL_PAN_ACTIVE_WINDOW_MS = 55;

/**
 * Pure frame-synced trackpad two-finger pan smoother & OS momentum-tail clamp:
 * - Accumulates raw `wheel` deltas and drains them smoothly inside `requestAnimationFrame`,
 *   eliminating 0-event / 2-event cadence aliasing against the display refresh rate.
 * - Detects synthetic post-lift OS momentum tails (monotonic magnitude decay in the same
 *   direction) and smoothly attenuates + soft-clamps residual movement (~82 CSS px ceiling,
 *   ~220-320ms settle) while snapping micro-jitter ticks to zero.
 * - Immediately re-engages full 1:1 tracking on fresh finger contact, acceleration, or turn.
 */
export class TrackpadPanSmoother {
  private pendingX = 0;
  private pendingY = 0;
  private lastEventMs = -1;
  private prevDirX = 0;
  private prevDirY = 0;
  private prevMag = 0;
  private decayStreak = 0;
  private tailActive = false;
  private tailStartMs = 0;
  private tailAcceptedPx = 0;

  public get hasPending(): boolean {
    return Math.hypot(this.pendingX, this.pendingY) > TRACKPAD_PENDING_SNAP_PX;
  }

  public get isTailActive(): boolean {
    return this.tailActive;
  }

  public reset(): void {
    this.pendingX = 0;
    this.pendingY = 0;
    this.lastEventMs = -1;
    this.prevDirX = 0;
    this.prevDirY = 0;
    this.prevMag = 0;
    this.decayStreak = 0;
    this.tailActive = false;
    this.tailStartMs = 0;
    this.tailAcceptedPx = 0;
  }

  /**
   * Feeds a raw CSS-pixel wheel pan delta at timestamp `nowMs`.
   * Returns the accepted (possibly tail-clamped) delta added to the smoothed accumulator.
   */
  public pushDelta(
    dxPx: number,
    dyPx: number,
    nowMs: number,
  ): { readonly acceptedX: number; readonly acceptedY: number } {
    const mag = Math.hypot(dxPx, dyPx);
    if (!Number.isFinite(mag) || mag < 1e-4) {
      return { acceptedX: 0, acceptedY: 0 };
    }

    const dirX = dxPx / mag;
    const dirY = dyPx / mag;
    const gapMs = this.lastEventMs >= 0 ? Math.max(0, nowMs - this.lastEventMs) : Number.POSITIVE_INFINITY;

    if (gapMs > TRACKPAD_TAIL_GAP_RESET_MS) {
      // Fresh gesture stroke after idle gap
      this.tailActive = false;
      this.decayStreak = 0;
      this.tailAcceptedPx = 0;
    } else if (this.prevMag > 1e-4) {
      const dot = dirX * this.prevDirX + dirY * this.prevDirY;
      const turned = dot < 0.88;
      const accelerated = mag > this.prevMag * 1.25 + 2.5;

      if (turned || accelerated) {
        // User actively turned or placed fingers back down -> immediate 1:1 re-engagement
        this.tailActive = false;
        this.decayStreak = 0;
        this.tailAcceptedPx = 0;
      } else if (this.tailActive) {
        // Already in OS momentum tail: keep clamped even across quantized 1px/2px flat ticks
        if (mag <= this.prevMag * 1.05 + 0.5) {
          this.decayStreak += 1;
        }
      } else {
        // Only enter OS momentum tail on strictly monotonically decreasing magnitudes
        // (steady-speed active two-finger drags NEVER trip tail clamping!)
        const strictlyDecaying =
          mag < this.prevMag * 0.965 && this.prevMag - mag >= 0.4;
        if (strictlyDecaying) {
          this.decayStreak += 1;
          if (this.decayStreak >= 2) {
            this.tailActive = true;
            this.tailStartMs = nowMs;
            this.tailAcceptedPx = 0;
          }
        } else {
          this.decayStreak = 0;
        }
      }
    }

    this.lastEventMs = nowMs;
    this.prevDirX = dirX;
    this.prevDirY = dirY;
    this.prevMag = mag;

    let acceptedX = dxPx;
    let acceptedY = dyPx;

    if (this.tailActive) {
      const elapsedSec = Math.max(0, (nowMs - this.tailStartMs) / 1000);
      if (elapsedSec > TRACKPAD_TAIL_MAX_DURATION_SEC) {
        return { acceptedX: 0, acceptedY: 0 };
      }
      const remainingBudget = Math.max(0, TRACKPAD_TAIL_MAX_RESIDUAL_PX - this.tailAcceptedPx);
      if (remainingBudget <= TRACKPAD_TAIL_MIN_TICK_PX) {
        return { acceptedX: 0, acceptedY: 0 };
      }
      const timeScale = Math.exp(-TRACKPAD_TAIL_ATTENUATION_PER_SEC * elapsedSec);
      const budgetScale = remainingBudget / TRACKPAD_TAIL_MAX_RESIDUAL_PX;
      const scale = timeScale * budgetScale;
      acceptedX = dxPx * scale;
      acceptedY = dyPx * scale;
      let acceptedMag = Math.hypot(acceptedX, acceptedY);
      if (acceptedMag < TRACKPAD_TAIL_MIN_TICK_PX) {
        return { acceptedX: 0, acceptedY: 0 };
      }
      if (acceptedMag > remainingBudget) {
        const ratio = remainingBudget / acceptedMag;
        acceptedX *= ratio;
        acceptedY *= ratio;
        acceptedMag = remainingBudget;
      }
      this.tailAcceptedPx += acceptedMag;
    }

    this.pendingX += acceptedX;
    this.pendingY += acceptedY;
    return { acceptedX, acceptedY };
  }

  /**
   * Advances frame-synced smoothing by `dtSeconds` and returns the CSS-pixel pan
   * displacement to apply on this `requestAnimationFrame` tick.
   */
  public step(dtSeconds: number, nowMs: number): { readonly dxPx: number; readonly dyPx: number } {
    const pendingMag = Math.hypot(this.pendingX, this.pendingY);
    if (pendingMag < 1e-6) {
      this.pendingX = 0;
      this.pendingY = 0;
      return { dxPx: 0, dyPx: 0 };
    }

    const dt = Math.max(0, Math.min(0.1, dtSeconds));
    const idleMs = this.lastEventMs >= 0 ? Math.max(0, nowMs - this.lastEventMs) : 999;
    const settling = this.tailActive || idleMs > 36;
    const rate = settling ? TRACKPAD_FOLLOW_TAIL_PER_SEC : TRACKPAD_FOLLOW_ACTIVE_PER_SEC;
    const alpha = 1 - Math.exp(-rate * dt);

    let stepX = this.pendingX * alpha;
    let stepY = this.pendingY * alpha;
    this.pendingX -= stepX;
    this.pendingY -= stepY;

    if (Math.hypot(this.pendingX, this.pendingY) <= TRACKPAD_PENDING_SNAP_PX) {
      stepX += this.pendingX;
      stepY += this.pendingY;
      this.pendingX = 0;
      this.pendingY = 0;
    }

    return { dxPx: stepX, dyPx: stepY };
  }
}

export interface WheelGestureSample {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaMode: number;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly wheelDeltaY?: number;
}

/**
 * Classifies a desktop `wheel` event as trackpad 2-finger pan (`'pan'`) vs
 * trackpad pinch / discrete mouse wheel zoom (`'zoom'`).
 */
export function classifyDesktopWheelEvent(
  e: WheelGestureSample,
  prevMode: 'pan' | 'zoom' | null,
  elapsedSincePrevMs: number,
): 'pan' | 'zoom' {
  // 1. Trackpad pinch-to-zoom (browsers set ctrlKey=true) or Meta+scroll
  if (e.ctrlKey || e.metaKey) return 'zoom';

  // 2. Shift+scroll or any non-zero horizontal delta is a trackpad 2-finger pan
  if (e.shiftKey || Math.abs(e.deltaX) > 0) return 'pan';

  // 3. Line/page deltaMode (Firefox discrete mouse wheel) is always wheel zoom
  if (e.deltaMode !== 0) return 'zoom';

  // 4. Keep an active gesture burst locked so vertical segments of a trackpad pan never hiccup into zoom
  if (prevMode !== null && elapsedSincePrevMs < WHEEL_GESTURE_LOCK_MS) {
    return prevMode;
  }

  // 5. Fresh vertical-only pixel wheel event: detect discrete notched mouse wheel vs smooth trackpad pan
  const absY = Math.abs(e.deltaY);
  const wdy = e.wheelDeltaY;
  const isExact120Notch =
    typeof wdy === 'number' &&
    wdy !== 0 &&
    Math.abs(wdy) % 120 === 0 &&
    absY >= 40;
  const isDiscreteMouseTick =
    isExact120Notch ||
    (Number.isInteger(absY) &&
      (absY === 100 || absY === 120 || absY === 150 || absY === 200 || absY === 240));

  return isDiscreteMouseTick ? 'zoom' : 'pan';
}

export interface ProjectedScreenPoint {
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
}

export interface CachedCanvasRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface PanSample {
  readonly t: number;
  readonly x: number;
  readonly z: number;
}

interface ZoomAnchor {
  readonly screenX: number;
  readonly screenY: number;
  readonly worldX: number;
  readonly worldZ: number;
}

export class IsometricCameraController {
  public readonly camera: THREE.OrthographicCamera;

  /** Optional callback fired on clean tap/click (not drag/pinch). */
  public onTap: ((clientX: number, clientY: number, pointerType: string) => void) | null = null;
  /** Optional callback fired on non-touch pointer hover over the canvas. */
  public onPointerHover: ((clientX: number, clientY: number, pointerType: string) => void) | null = null;
  /** Optional callback fired when the cursor leaves the canvas. */
  public onPointerLeave: (() => void) | null = null;
  /** Optional callback fired when pointer-dragging camera or preview starts/ends. */
  public onDragStateChange: ((dragging: boolean) => void) | null = null;
  /** Optional callback fired when trackpad 2-finger wheel panning starts/settles. */
  public onWheelPanStateChange: ((panning: boolean) => void) | null = null;
  /** Optional hooks allowing single-finger/left-drag brush painting (roads, borders, bulk demolish). */
  public onBrushDragStart: ((clientX: number, clientY: number, pointerType: string) => boolean) | null = null;
  public onBrushDragMove: ((clientX: number, clientY: number) => void) | null = null;
  public onBrushDragEnd: (() => void) | null = null;
  /** Optional hook allowing single-finger dragging of an active building placement ghost. */
  public onPreviewDragStart: ((clientX: number, clientY: number, pointerType: string) => boolean) | null = null;
  public onPreviewDragMove: ((clientX: number, clientY: number) => void) | null = null;
  public onPreviewDragEnd: (() => void) | null = null;
  /** Optional callback fired when manual camera navigation cancels an active camera follow. */
  public onFollowCanceled: (() => void) | null = null;

  private readonly canvas: HTMLCanvasElement;
  private readonly currentTarget = new THREE.Vector3(21.2, 0.55, 22.8);
  private readonly flyTarget = new THREE.Vector3(21.2, 0.55, 22.8);
  private flyActive = false;
  private followTarget: { x: number; y: number; z: number } | null = null;
  private currentZoom = DEFAULT_CAMERA_ZOOM;
  private desiredZoom = DEFAULT_CAMERA_ZOOM;
  private zoomAnchor: ZoomAnchor | null = null;

  private minPanX = 3;
  private maxPanX = 42;
  private minPanZ = 3;
  private maxPanZ = 42;
  private grassCenterX = 17.5;
  private grassCenterZ = 17.5;
  private overviewZoom = 7.6;

  private viewportCssWidth = 1280;
  private viewportCssHeight = 720;
  private cachedRect: CachedCanvasRect = { left: 0, top: 0, width: 1280, height: 720 };
  private hasCachedRect = false;
  private rectResizeObserver: ResizeObserver | null = null;

  // Gesture state
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private primaryPointerId: number | null = null;
  private primaryPointerType = 'mouse';
  private primaryButton = 0;
  private primaryStartX = 0;
  private primaryStartY = 0;
  private primaryStartTime = 0;
  private primaryMovedSq = 0;
  private gestureHadMultiTouch = false;
  private gestureDidPan = false;
  private tapSuppressed = false;
  private isDraggingBrush = false;
  private isDraggingPreview = false;
  private draggingNotified = false;
  private multiTouchCooldownUntil = 0;

  // Desktop trackpad/wheel & keyboard state
  private wheelGestureMode: 'pan' | 'zoom' | null = null;
  private wheelGestureLastMs = 0;
  private lastWheelPanMs = -1;
  private wheelPanNotified = false;
  private readonly trackpadPan = new TrackpadPanSmoother();
  private lastHoverClientX = 0;
  private lastHoverClientY = 0;
  private safariGestureStartZoom = DEFAULT_CAMERA_ZOOM;
  private safariGestureAnchor: ZoomAnchor | null = null;
  private readonly keyPanInput = new THREE.Vector2(0, 0);
  private readonly keyPanSmooth = new THREE.Vector2(0, 0);

  /** World point (on y=0 plane) locked 1:1 under the panning finger. */
  private panAnchor: { x: number; z: number } | null = null;
  private readonly panSamples: PanSample[] = [];
  private readonly velocity = new THREE.Vector2(0, 0);

  private pinchStartDistance = 0;
  private pinchStartZoom = DEFAULT_CAMERA_ZOOM;
  private pinchAnchor: { x: number; z: number } | null = null;
  private pinchMidX = 0;
  private pinchMidY = 0;

  private readonly tmpProjVec = new THREE.Vector3();
  private readonly tmpRaycaster = new THREE.Raycaster();
  private readonly tmpNdc = new THREE.Vector2();
  private viewAspect = 16 / 9;

  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: (e: PointerEvent) => void;
  private readonly onPointerLeaveBound: () => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;
  private readonly onWheelBound: (e: WheelEvent) => void;
  private readonly onGestureStartBound: (e: Event) => void;
  private readonly onGestureChangeBound: (e: Event) => void;
  private readonly onGestureEndBound: (e: Event) => void;
  private readonly onWindowLayoutBound: () => void;
  private readonly onWindowBlurBound: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.camera = new THREE.OrthographicCamera(-20, 20, 12, -12, 2, 220);
    this.camera.layers.set(0);

    this.onPointerDownBound = (e) => this.handlePointerDown(e);
    this.onPointerMoveBound = (e) => this.handlePointerMove(e);
    this.onPointerUpBound = (e) => this.handlePointerUp(e);
    this.onPointerLeaveBound = () => this.onPointerLeave?.();
    this.onContextMenuBound = (e) => e.preventDefault();
    this.onWheelBound = (e) => this.handleWheel(e);
    this.onGestureStartBound = (e) => this.handleSafariGestureStart(e);
    this.onGestureChangeBound = (e) => this.handleSafariGestureChange(e);
    this.onGestureEndBound = (e) => this.handleSafariGestureEnd(e);
    this.onWindowLayoutBound = () => this.refreshCanvasRect();
    this.onWindowBlurBound = () => this.handleWindowBlur();

    this.canvas.addEventListener('pointerdown', this.onPointerDownBound);
    this.canvas.addEventListener('pointerleave', this.onPointerLeaveBound);
    this.canvas.addEventListener('contextmenu', this.onContextMenuBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('pointercancel', this.onPointerUpBound);
    window.addEventListener('blur', this.onWindowBlurBound);
    window.addEventListener('resize', this.onWindowLayoutBound, { passive: true });
    window.addEventListener('scroll', this.onWindowLayoutBound, { passive: true });
    this.canvas.addEventListener('wheel', this.onWheelBound, { passive: false });
    this.canvas.addEventListener('gesturestart', this.onGestureStartBound, { passive: false } as AddEventListenerOptions);
    this.canvas.addEventListener('gesturechange', this.onGestureChangeBound, { passive: false } as AddEventListenerOptions);
    this.canvas.addEventListener('gestureend', this.onGestureEndBound);
    if (typeof ResizeObserver !== 'undefined') {
      try {
        this.rectResizeObserver = new ResizeObserver(() => this.refreshCanvasRect());
        this.rectResizeObserver.observe(this.canvas);
      } catch {
        this.rectResizeObserver = null;
      }
    }
    this.refreshCanvasRect();
    this.syncCamera();
  }

  public dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeaveBound);
    this.canvas.removeEventListener('contextmenu', this.onContextMenuBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
    window.removeEventListener('blur', this.onWindowBlurBound);
    window.removeEventListener('resize', this.onWindowLayoutBound);
    window.removeEventListener('scroll', this.onWindowLayoutBound);
    this.canvas.removeEventListener('wheel', this.onWheelBound);
    this.canvas.removeEventListener('gesturestart', this.onGestureStartBound);
    this.canvas.removeEventListener('gesturechange', this.onGestureChangeBound);
    this.canvas.removeEventListener('gestureend', this.onGestureEndBound);
    this.rectResizeObserver?.disconnect();
    this.rectResizeObserver = null;
  }

  public refreshCanvasRect(): void {
    if (typeof this.canvas.getBoundingClientRect !== 'function') return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.cachedRect = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      };
      this.hasCachedRect = true;
    }
  }

  public getCachedCanvasRect(): CachedCanvasRect {
    if (!this.hasCachedRect) {
      this.refreshCanvasRect();
      if (!this.hasCachedRect) {
        return {
          left: 0,
          top: 0,
          width: Math.max(1, this.viewportCssWidth),
          height: Math.max(1, this.viewportCssHeight),
        };
      }
    }
    return this.cachedRect;
  }

  public setViewportSize(cssWidth: number, cssHeight: number): void {
    this.viewportCssWidth = Math.max(1, cssWidth);
    this.viewportCssHeight = Math.max(1, cssHeight);
    this.viewAspect = this.viewportCssWidth / this.viewportCssHeight;
    this.refreshCanvasRect();
    if (!this.hasCachedRect) {
      this.cachedRect = {
        left: 0,
        top: 0,
        width: this.viewportCssWidth,
        height: this.viewportCssHeight,
      };
    }
    this.syncCamera();
  }

  public setMapBounds(bounds: MicroBounds): void {
    const minX = bounds.minMicroCol * CELL_WORLD_SIZE;
    const maxX = (bounds.maxMicroCol + 1) * CELL_WORLD_SIZE;
    const minZ = bounds.minMicroRow * CELL_WORLD_SIZE;
    const maxZ = (bounds.maxMicroRow + 1) * CELL_WORLD_SIZE;
    const gMinX = bounds.grassMinMicroCol * CELL_WORLD_SIZE;
    const gMaxX = (bounds.grassMaxMicroCol + 1) * CELL_WORLD_SIZE;
    const gMinZ = bounds.grassMinMicroRow * CELL_WORLD_SIZE;
    const gMaxZ = (bounds.grassMaxMicroRow + 1) * CELL_WORLD_SIZE;
    const panPad = 12;
    this.minPanX = minX - panPad;
    this.maxPanX = maxX + panPad;
    this.minPanZ = minZ - panPad;
    this.maxPanZ = maxZ + panPad;
    this.grassCenterX = (gMinX + gMaxX) * 0.5;
    this.grassCenterZ = (gMinZ + gMaxZ) * 0.5;

    const spanWorld = Math.max(maxX - minX, maxZ - minZ);
    this.overviewZoom = Math.max(
      MIN_CAMERA_ZOOM,
      Math.min(8.4, (35 / Math.max(22, spanWorld)) * 6.55),
    );
  }

  public getPresetSpec(preset: CameraPresetName): CameraPresetSpec {
    switch (preset) {
      case 'hero':
        return {
          targetX: this.grassCenterX,
          targetY: 0.55,
          targetZ: this.grassCenterZ + 0.6,
          zoom: 10.6,
        };
      case 'pond':
        return { targetX: 15.5, targetY: 0.05, targetZ: 30.8, zoom: 14.8 };
      case 'village':
        return {
          targetX: this.grassCenterX,
          targetY: 0.8,
          targetZ: this.grassCenterZ,
          zoom: 12.6,
        };
      case 'hillside':
        return { targetX: 14.5, targetY: 0.85, targetZ: 12.2, zoom: 13.6 };
      case 'overview':
        return {
          targetX: this.grassCenterX - 0.8,
          targetY: 0.1,
          targetZ: this.grassCenterZ - 0.8,
          zoom: this.overviewZoom,
        };
    }
  }

  public applyPreset(preset: CameraPresetName, instant = false): void {
    const spec = this.getPresetSpec(preset);
    this.setViewWorld(spec.targetX, spec.targetY, spec.targetZ, spec.zoom, instant);
  }

  public setViewWorld(
    x: number,
    y: number,
    z: number,
    zoom = this.desiredZoom,
    instant = true,
  ): void {
    this.cancelFollow(true);
    const clampedZoom = this.clampZoom(zoom);
    this.flyTarget.set(this.clampX(x), y, this.clampZ(z));
    this.desiredZoom = clampedZoom;
    this.zoomAnchor = null;
    this.velocity.set(0, 0);
    this.trackpadPan.reset();
    this.setWheelPanningState(false);
    if (instant) {
      this.currentTarget.copy(this.flyTarget);
      this.currentZoom = clampedZoom;
      this.flyActive = false;
      this.syncCamera();
    } else {
      this.flyActive = true;
    }
  }

  public get isFollowing(): boolean {
    return this.followTarget !== null;
  }

  /**
   * Smoothly locks the camera onto a moving world target (e.g., an inspected villager).
   * Updating an active follow target mutates coordinates in place (zero per-frame allocations)
   * and only applies `easeMinZoom` when initiating a fresh follow lock.
   */
  public setFollowTarget(x: number, y: number, z: number, easeMinZoom?: number): void {
    if (!this.followTarget) {
      this.followTarget = { x, y, z };
      if (easeMinZoom !== undefined && Number.isFinite(easeMinZoom)) {
        this.desiredZoom = Math.min(MAX_CAMERA_ZOOM, Math.max(this.desiredZoom, easeMinZoom));
        this.zoomAnchor = null;
      }
      this.trackpadPan.reset();
      this.setWheelPanningState(false);
      this.keyPanSmooth.set(0, 0);
    } else {
      this.followTarget.x = x;
      this.followTarget.y = y;
      this.followTarget.z = z;
    }
    this.flyActive = false;
    this.velocity.set(0, 0);
  }

  /** Releases active camera follow lock; invokes `onFollowCanceled` when `notify` is true. */
  public cancelFollow(notify = true): void {
    if (this.followTarget !== null) {
      this.followTarget = null;
      if (notify) {
        this.onFollowCanceled?.();
      }
    }
  }

  public setView(microRow: number, microCol: number, zoom = DEFAULT_CAMERA_ZOOM): void {
    this.setViewWorld(microCol * CELL_WORLD_SIZE, 0.5, microRow * CELL_WORLD_SIZE, zoom, true);
  }

  /**
   * Gently glides the camera so a world point lands inside the given screen-space safe
   * rectangle (e.g. to keep a selected building clear of the slide-in inspector card).
   */
  public nudgeWorldPointIntoView(
    x: number,
    y: number,
    z: number,
    safe: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number },
  ): void {
    const p = this.projectWorldToScreen(x, y, z);
    let dxPx = 0;
    let dyPx = 0;
    if (p.x < safe.left) dxPx = p.x - safe.left;
    else if (p.x > safe.right) dxPx = p.x - safe.right;
    if (p.y < safe.top) dyPx = p.y - safe.top;
    else if (p.y > safe.bottom) dyPx = p.y - safe.bottom;
    if (Math.abs(dxPx) < 1 && Math.abs(dyPx) < 1) return;

    const { dx, dz } = this.screenPixelsToWorldDeltaXZ(dxPx, dyPx);
    this.flyTarget.set(
      this.clampX(this.currentTarget.x + dx),
      this.currentTarget.y,
      this.clampZ(this.currentTarget.z + dz),
    );
    this.velocity.set(0, 0);
    this.trackpadPan.reset();
    this.flyActive = true;
  }

  public get zoom(): number {
    return this.currentZoom;
  }

  public get target(): THREE.Vector3 {
    return this.currentTarget;
  }

  /** True while the user is actively touching/keyboard-panning, trackpad-panning, or gliding. */
  public get isInMotion(): boolean {
    return (
      this.activePointers.size > 0 ||
      this.velocity.lengthSq() > 0 ||
      this.keyPanSmooth.lengthSq() > 1e-4 ||
      this.trackpadPan.hasPending ||
      this.flyActive
    );
  }

  /** True while trackpad 2-finger wheel panning is actively moving (never stalls hover during faint OS momentum tails). */
  public get isWheelPanning(): boolean {
    return (
      (!this.trackpadPan.isTailActive && this.trackpadPan.hasPending) ||
      (this.lastWheelPanMs >= 0 && performance.now() - this.lastWheelPanMs < WHEEL_PAN_ACTIVE_WINDOW_MS)
    );
  }

  /** True only while a pointer is actively dragging the camera, brush, or a placement ghost. */
  public get isActivelyDragging(): boolean {
    return (
      this.gestureDidPan ||
      this.isDraggingBrush ||
      this.isDraggingPreview ||
      this.gestureHadMultiTouch
    );
  }

  /** Sets screen-space keyboard pan direction (`x, y ∈ [-1, 1]`; WASD / Arrow keys). */
  public setKeyboardPanDirection(dxScreen: number, dyScreen: number): void {
    const len = Math.hypot(dxScreen, dyScreen);
    if (len > 1e-4) {
      this.cancelFollow(true);
      this.keyPanInput.set(dxScreen / len, dyScreen / len);
      this.flyActive = false;
      this.velocity.set(0, 0);
      this.trackpadPan.reset();
    } else {
      this.keyPanInput.set(0, 0);
    }
  }

  /** Smoothly zooms by a multiplicative factor anchored at the viewport center (or optional client point). */
  public stepZoom(factor: number, clientX?: number, clientY?: number): void {
    const sx = clientX ?? this.viewportCssWidth * 0.5;
    const sy = clientY ?? this.viewportCssHeight * 0.5;
    this.desiredZoom = this.clampZoom(this.desiredZoom * factor);
    this.flyActive = false;
    this.velocity.set(0, 0);
    this.trackpadPan.reset();
    this.setWheelPanningState(false);
    const hit = this.followTarget ? null : this.screenToPlaneXZ(sx, sy, 0);
    this.zoomAnchor = hit ? { screenX: sx, screenY: sy, worldX: hit.x, worldZ: hit.z } : null;
  }

  /**
   * Closed-form zero-DOM analytic screen-pixel -> ground-plane `(dx, dz)` conversion
   * for the True Isometric 35.264° orthographic camera (avoids `getBoundingClientRect`
   * reflows and `Raycaster` work on every pan frame).
   */
  public screenPixelsToWorldDeltaXZ(
    dxPx: number,
    dyPx: number,
  ): { readonly dx: number; readonly dz: number } {
    const viewHeight = VIEW_FRAMING_REFERENCE / (this.currentZoom * SQRT2);
    const worldPerCssPx = viewHeight / Math.max(1, this.viewportCssHeight);
    return {
      dx: (dxPx * INV_SQRT2 + dyPx * SQRT_THREE_HALVES) * worldPerCssPx,
      dz: (-dxPx * INV_SQRT2 + dyPx * SQRT_THREE_HALVES) * worldPerCssPx,
    };
  }

  /** Pans the camera directly by a screen-space CSS pixel delta (used by trackpad 2-finger & WASD pan). */
  public panByScreenPixels(dxPx: number, dyPx: number): void {
    if (Math.abs(dxPx) < 1e-4 && Math.abs(dyPx) < 1e-4) return;
    const { dx, dz } = this.screenPixelsToWorldDeltaXZ(dxPx, dyPx);
    this.currentTarget.x = this.clampX(this.currentTarget.x + dx);
    this.currentTarget.z = this.clampZ(this.currentTarget.z + dz);
    this.syncCamera();
  }

  /** Approximate CSS pixels per world unit at the current zoom (used for magnetic picking). */
  public get cssPixelsPerWorldUnit(): number {
    const viewHeight = VIEW_FRAMING_REFERENCE / (this.currentZoom * SQRT2);
    return this.viewportCssHeight / viewHeight;
  }

  /** Current orthographic frustum height in world units (`top - bottom`). */
  public get viewHeightWorld(): number {
    return VIEW_FRAMING_REFERENCE / (this.currentZoom * SQRT2);
  }

  /** Current orthographic frustum width in world units (`right - left`). */
  public get viewWidthWorld(): number {
    return this.viewHeightWorld * this.viewAspect;
  }

  /**
   * Projects a 3D world coordinate `(x, y, z)` into viewport CSS pixel coordinates.
   */
  public projectWorldToScreen(x: number, y: number, z: number): ProjectedScreenPoint {
    this.tmpProjVec.set(x, y, z).project(this.camera);
    const sx = (this.tmpProjVec.x * 0.5 + 0.5) * this.viewportCssWidth;
    const sy = (-this.tmpProjVec.y * 0.5 + 0.5) * this.viewportCssHeight;
    const visible =
      this.tmpProjVec.z >= -1 &&
      this.tmpProjVec.z <= 1 &&
      sx >= -120 &&
      sx <= this.viewportCssWidth + 120 &&
      sy >= -120 &&
      sy <= this.viewportCssHeight + 120;
    return { x: sx, y: sy, visible };
  }

  /**
   * Builds a Three.js `Raycaster` from a viewport client pointer position using cached
   * canvas bounds (zero `getBoundingClientRect()` DOM layout reflows during hover/rAF).
   */
  public getRaycasterForClientPoint(clientX: number, clientY: number): THREE.Raycaster {
    const rect = this.getCachedCanvasRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    this.tmpNdc.set(
      ((clientX - rect.left) / w) * 2 - 1,
      -(((clientY - rect.top) / h) * 2 - 1),
    );
    this.tmpRaycaster.setFromCamera(this.tmpNdc, this.camera);
    return this.tmpRaycaster;
  }

  /**
   * Intersects a viewport client pointer position against a horizontal world plane `y = planeY`.
   */
  public screenToPlaneXZ(
    clientX: number,
    clientY: number,
    planeY = 0,
  ): { readonly x: number; readonly z: number } | null {
    const rc = this.getRaycasterForClientPoint(clientX, clientY);
    const dy = rc.ray.direction.y;
    if (Math.abs(dy) < 1e-6) return null;
    const t = (planeY - rc.ray.origin.y) / dy;
    return {
      x: rc.ray.origin.x + rc.ray.direction.x * t,
      z: rc.ray.origin.z + rc.ray.direction.z * t,
    };
  }

  /**
   * Advances momentum glide, damped anchored zoom & preset fly-to, then rebuilds the
   * camera matrices for this frame.
   */
  public update(dtSeconds: number): void {
    const dt = Math.max(0, Math.min(0.1, dtSeconds));

    // 1. Exponential momentum glide after release (skipped while actively following)
    if (!this.followTarget && this.activePointers.size === 0 && this.velocity.lengthSq() > 0) {
      this.currentTarget.x = this.clampX(this.currentTarget.x + this.velocity.x * dt);
      this.currentTarget.z = this.clampZ(this.currentTarget.z + this.velocity.y * dt);
      this.velocity.multiplyScalar(Math.exp(-INERTIA_DECAY_PER_SEC * dt));
      if (this.velocity.length() < INERTIA_MIN_SPEED) this.velocity.set(0, 0);
    }

    // 1a. Frame-synced trackpad two-finger pan smoothing & clamped residual settle
    const nowMs = performance.now();
    const tpStep = this.trackpadPan.step(dt, nowMs);
    if (Math.abs(tpStep.dxPx) > 1e-5 || Math.abs(tpStep.dyPx) > 1e-5) {
      const { dx, dz } = this.screenPixelsToWorldDeltaXZ(tpStep.dxPx, tpStep.dyPx);
      this.currentTarget.x = this.clampX(this.currentTarget.x + dx);
      this.currentTarget.z = this.clampZ(this.currentTarget.z + dz);
    }
    if (this.wheelPanNotified && !this.isWheelPanning) {
      this.setWheelPanningState(false);
    }

    // 1b. Smooth keyboard panning (WASD / Arrow keys)
    if (this.keyPanInput.lengthSq() > 0 || this.keyPanSmooth.lengthSq() > 1e-5) {
      const k = 1 - Math.exp(-KEYBOARD_PAN_SMOOTHING * dt);
      this.keyPanSmooth.lerp(this.keyPanInput, k);
      if (this.keyPanInput.lengthSq() === 0 && this.keyPanSmooth.lengthSq() < 1e-4) {
        this.keyPanSmooth.set(0, 0);
      } else {
        const { dx, dz } = this.screenPixelsToWorldDeltaXZ(
          this.keyPanSmooth.x * KEYBOARD_PAN_SPEED_PX_PER_SEC * dt,
          this.keyPanSmooth.y * KEYBOARD_PAN_SPEED_PX_PER_SEC * dt,
        );
        this.currentTarget.x = this.clampX(this.currentTarget.x + dx);
        this.currentTarget.z = this.clampZ(this.currentTarget.z + dz);
      }
    }

    // 2. Preset / nudge fly-to
    if (this.flyActive) {
      const k = 1 - Math.exp(-FLY_DAMPING_PER_SEC * dt);
      this.currentTarget.lerp(this.flyTarget, k);
      if (this.currentTarget.distanceToSquared(this.flyTarget) < 1e-5) {
        this.currentTarget.copy(this.flyTarget);
        this.flyActive = false;
      }
    }

    // 2b. Smooth camera follow (clamped to island world bounds, zero-GC)
    if (this.followTarget !== null) {
      const k = 1 - Math.exp(-FOLLOW_DAMPING_PER_SEC * dt);
      const goalX = this.clampX(this.followTarget.x);
      const goalZ = this.clampZ(this.followTarget.z);
      this.currentTarget.x += (goalX - this.currentTarget.x) * k;
      this.currentTarget.z += (goalZ - this.currentTarget.z) * k;
    }

    // 3. Damped zoom (pinch / wheel / preset), keeping its anchor locked under the fingers/cursor
    if (Math.abs(this.desiredZoom - this.currentZoom) > 1e-4) {
      const k = 1 - Math.exp(-ZOOM_DAMPING_PER_SEC * dt);
      this.currentZoom += (this.desiredZoom - this.currentZoom) * k;
      if (Math.abs(this.desiredZoom - this.currentZoom) < 1e-4) {
        this.currentZoom = this.desiredZoom;
      }
      this.syncCamera();
      if (this.followTarget === null) {
        const anchor = this.pinchAnchor
          ? { screenX: this.pinchMidX, screenY: this.pinchMidY, worldX: this.pinchAnchor.x, worldZ: this.pinchAnchor.z }
          : this.zoomAnchor;
        if (anchor) this.relockAnchor(anchor.screenX, anchor.screenY, anchor.worldX, anchor.worldZ);
      }
    } else if (!this.pinchAnchor) {
      this.zoomAnchor = null;
    }

    this.syncCamera();
  }

  /** Rebuilds orthographic frustum + true-isometric camera pose from target & zoom. */
  private syncCamera(): void {
    const viewHeight = VIEW_FRAMING_REFERENCE / (this.currentZoom * SQRT2);
    const viewWidth = viewHeight * this.viewAspect;
    const d = CAMERA_OFFSET_DISTANCE;
    const t = this.currentTarget;
    this.camera.left = -viewWidth * 0.5;
    this.camera.right = viewWidth * 0.5;
    this.camera.top = viewHeight * 0.5;
    this.camera.bottom = -viewHeight * 0.5;
    this.camera.position.set(t.x + d, t.y + d, t.z + d);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(t);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
  }

  /** Shifts the camera so world point `(wx, 0, wz)` sits exactly under client point `(sx, sy)`. */
  private relockAnchor(sx: number, sy: number, wx: number, wz: number): void {
    const hit = this.screenToPlaneXZ(sx, sy, 0);
    if (!hit) return;
    this.currentTarget.x = this.clampX(this.currentTarget.x + (wx - hit.x));
    this.currentTarget.z = this.clampZ(this.currentTarget.z + (wz - hit.z));
    this.syncCamera();
  }

  private clampX(x: number): number {
    return Math.max(this.minPanX, Math.min(this.maxPanX, x));
  }

  private clampZ(z: number): number {
    return Math.max(this.minPanZ, Math.min(this.maxPanZ, z));
  }

  private clampZoom(z: number): number {
    return Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, z));
  }

  private tapSlopPx(): number {
    return this.primaryPointerType === 'mouse' ? MOUSE_TAP_SLOP_PX : TOUCH_TAP_SLOP_PX;
  }

  private recordPanSample(now: number): void {
    this.panSamples.push({ t: now, x: this.currentTarget.x, z: this.currentTarget.z });
    while (this.panSamples.length > 2 && now - this.panSamples[0]!.t > VELOCITY_SAMPLE_WINDOW_MS * 2) {
      this.panSamples.shift();
    }
  }

  private beginPinch(): void {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return;
    const a = pts[0]!;
    const b = pts[1]!;
    this.pinchStartDistance = Math.max(8, Math.hypot(a.x - b.x, a.y - b.y));
    this.pinchStartZoom = this.desiredZoom;
    this.pinchMidX = (a.x + b.x) * 0.5;
    this.pinchMidY = (a.y + b.y) * 0.5;
    this.pinchAnchor = this.screenToPlaneXZ(this.pinchMidX, this.pinchMidY, 0);
    this.panAnchor = null;
    this.zoomAnchor = null;
  }

  private setDraggingState(dragging: boolean): void {
    if (this.draggingNotified === dragging) return;
    this.draggingNotified = dragging;
    this.onDragStateChange?.(dragging);
  }

  private setWheelPanningState(panning: boolean): void {
    if (this.wheelPanNotified === panning) return;
    this.wheelPanNotified = panning;
    this.onWheelPanStateChange?.(panning);
  }

  private handlePointerDown(e: PointerEvent): void {
    // Allow left (0), middle (1), and right (2) buttons for smooth desktop camera panning
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    if (e.pointerType === 'mouse' && e.button === 1) e.preventDefault();
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Any touch-down instantly halts momentum glide, trackpad pan & fly-to
    const glideSpeed = this.velocity.length();
    this.velocity.set(0, 0);
    this.trackpadPan.reset();
    this.setWheelPanningState(false);
    this.flyActive = false;

    if (this.activePointers.size === 1) {
      this.primaryPointerId = e.pointerId;
      this.primaryPointerType = e.pointerType || 'mouse';
      this.primaryButton = e.pointerType === 'mouse' ? e.button : 0;
      this.primaryStartX = e.clientX;
      this.primaryStartY = e.clientY;
      this.primaryStartTime = performance.now();
      this.primaryMovedSq = 0;
      this.gestureHadMultiTouch = false;
      // Right-click & middle-click immediately enter pan-only mode (never fire tap)
      this.gestureDidPan = this.primaryButton !== 0;
      this.tapSuppressed = glideSpeed > GLIDE_TAP_SUPPRESS_SPEED || this.primaryButton !== 0;
      this.panSamples.length = 0;
      this.isDraggingBrush =
        this.primaryButton === 0 &&
        Boolean(this.onBrushDragStart?.(e.clientX, e.clientY, e.pointerType || 'mouse'));
      this.isDraggingPreview =
        !this.isDraggingBrush &&
        this.primaryButton === 0 &&
        Boolean(this.onPreviewDragStart?.(e.clientX, e.clientY, e.pointerType || 'mouse'));
      this.panAnchor =
        this.isDraggingBrush || this.isDraggingPreview
          ? null
          : this.screenToPlaneXZ(e.clientX, e.clientY, 0);
      if (this.isDraggingPreview || this.primaryButton !== 0) {
        this.setDraggingState(true);
      }
    } else {
      // Transition cleanly from any single-finger brush or preview drag into 2-finger pinch-zoom
      if (this.isDraggingBrush) {
        this.isDraggingBrush = false;
        this.onBrushDragEnd?.();
      }
      if (this.isDraggingPreview) {
        this.isDraggingPreview = false;
        this.onPreviewDragEnd?.();
      }
      this.gestureHadMultiTouch = true;
      this.gestureDidPan = true;
      this.setDraggingState(true);
      this.beginPinch();
    }

    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without capture support
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    const prev = this.activePointers.get(e.pointerId);
    if (e.pointerType !== 'touch') {
      const dxHover = e.clientX - this.lastHoverClientX;
      const dyHover = e.clientY - this.lastHoverClientY;
      this.lastHoverClientX = e.clientX;
      this.lastHoverClientY = e.clientY;
      // Resuming real cursor movement immediately releases any post-scroll hover suppression
      if (!prev && dxHover * dxHover + dyHover * dyHover >= 2.25) {
        this.lastWheelPanMs = -1;
        this.trackpadPan.reset();
        if (this.wheelPanNotified) {
          this.setWheelPanningState(false);
        }
      }
    }

    if (!prev) {
      if (e.pointerType !== 'touch' && e.target === this.canvas && this.onPointerHover) {
        this.onPointerHover(e.clientX, e.clientY, e.pointerType || 'mouse');
      }
      return;
    }

    prev.x = e.clientX;
    prev.y = e.clientY;

    if (e.pointerId === this.primaryPointerId) {
      const totalDx = e.clientX - this.primaryStartX;
      const totalDy = e.clientY - this.primaryStartY;
      this.primaryMovedSq = Math.max(this.primaryMovedSq, totalDx * totalDx + totalDy * totalDy);
    }

    const now = performance.now();
    if (this.activePointers.size === 1) {
      if (this.isDraggingBrush) {
        this.onBrushDragMove?.(e.clientX, e.clientY);
        return;
      }
      if (this.isDraggingPreview) {
        this.onPreviewDragMove?.(e.clientX, e.clientY);
        return;
      }
      const slop = this.tapSlopPx();
      if (!this.gestureDidPan && this.primaryMovedSq <= slop * slop) return;
      if (!this.gestureDidPan) {
        this.gestureDidPan = true;
        this.setDraggingState(true);
        if (this.followTarget !== null) {
          this.cancelFollow(true);
          this.panAnchor = this.screenToPlaneXZ(e.clientX, e.clientY, 0);
        }
        this.recordPanSample(now);
      } else if (this.followTarget !== null) {
        this.cancelFollow(true);
        this.panAnchor = this.screenToPlaneXZ(e.clientX, e.clientY, 0);
      }
      if (!this.panAnchor) {
        this.panAnchor = this.screenToPlaneXZ(e.clientX, e.clientY, 0);
        return;
      }
      // Exact 1:1 world-under-finger lock (ortho: plane delta == camera delta)
      this.relockAnchor(e.clientX, e.clientY, this.panAnchor.x, this.panAnchor.z);
      this.recordPanSample(now);
    } else if (this.activePointers.size >= 2) {
      this.gestureHadMultiTouch = true;
      this.gestureDidPan = true;
      this.setDraggingState(true);
      const pts = Array.from(this.activePointers.values());
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.max(8, Math.hypot(a.x - b.x, a.y - b.y));
      this.pinchMidX = (a.x + b.x) * 0.5;
      this.pinchMidY = (a.y + b.y) * 0.5;
      if (this.followTarget !== null) {
        this.cancelFollow(true);
        this.pinchAnchor = this.screenToPlaneXZ(this.pinchMidX, this.pinchMidY, 0);
      }
      this.desiredZoom = this.clampZoom(this.pinchStartZoom * (dist / this.pinchStartDistance));
      // Two-finger drag pans 1:1 too: keep the midpoint anchor under the fingers
      if (this.pinchAnchor) {
        this.relockAnchor(this.pinchMidX, this.pinchMidY, this.pinchAnchor.x, this.pinchAnchor.z);
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.activePointers.has(e.pointerId)) return;

    const isCancel = e.type === 'pointercancel';
    const wasPrimary = e.pointerId === this.primaryPointerId;
    const wasBrushDrag = this.isDraggingBrush;
    const wasPreviewDrag = this.isDraggingPreview;
    const now = performance.now();

    this.activePointers.delete(e.pointerId);

    if (wasBrushDrag && (wasPrimary || this.activePointers.size === 0)) {
      this.isDraggingBrush = false;
      this.onBrushDragEnd?.();
    }
    if (wasPreviewDrag && (wasPrimary || this.activePointers.size === 0)) {
      this.isDraggingPreview = false;
      this.onPreviewDragEnd?.();
    }

    // A finger remains after a pinch: hand the gesture back to 1-finger 1:1 pan
    if (this.activePointers.size > 0) {
      this.pinchAnchor = null;
      if (this.activePointers.size >= 2) {
        this.beginPinch();
        return;
      }
      const nextEntry = this.activePointers.entries().next().value as
        | [number, { x: number; y: number }]
        | undefined;
      if (nextEntry) {
        this.primaryPointerId = nextEntry[0];
        this.primaryStartX = nextEntry[1].x;
        this.primaryStartY = nextEntry[1].y;
        this.primaryMovedSq = Number.MAX_SAFE_INTEGER;
        this.panAnchor = this.screenToPlaneXZ(nextEntry[1].x, nextEntry[1].y, 0);
        this.panSamples.length = 0;
      }
      return;
    }

    // All fingers lifted: launch momentum glide from smoothed recent pan velocity
    this.pinchAnchor = null;
    this.panAnchor = null;
    if (
      this.gestureDidPan &&
      !this.gestureHadMultiTouch &&
      !wasBrushDrag &&
      !wasPreviewDrag &&
      !isCancel
    ) {
      this.launchInertia(now);
    }
    this.panSamples.length = 0;

    // Evaluate clean single-finger/left-button tap ONLY when zero pan/pinch/drag occurred
    const elapsed = now - this.primaryStartTime;
    const slop = this.tapSlopPx();
    const canFireTap =
      !isCancel &&
      wasPrimary &&
      this.primaryButton === 0 &&
      !wasBrushDrag &&
      !wasPreviewDrag &&
      !this.gestureHadMultiTouch &&
      !this.gestureDidPan &&
      !this.tapSuppressed &&
      now >= this.multiTouchCooldownUntil &&
      this.primaryMovedSq <= slop * slop &&
      elapsed <= TAP_MAX_DURATION_MS;

    if (this.gestureHadMultiTouch) {
      this.multiTouchCooldownUntil = now + MULTI_TOUCH_TAP_COOLDOWN_MS;
    }

    const pointerType = this.primaryPointerType;
    const startX = this.primaryStartX;
    const startY = this.primaryStartY;
    this.primaryPointerId = null;
    this.primaryButton = 0;
    this.gestureHadMultiTouch = false;
    this.gestureDidPan = false;
    this.tapSuppressed = false;
    this.isDraggingBrush = false;
    this.isDraggingPreview = false;
    this.setDraggingState(false);

    if (canFireTap && this.onTap) {
      // Use initial touchdown coords for touch taps so thumb-lift roll never shifts 1x1 cell taps
      const tapX = e.pointerType === 'touch' ? startX : e.clientX;
      const tapY = e.pointerType === 'touch' ? startY : e.clientY;
      this.onTap(tapX, tapY, pointerType);
    } else if (pointerType !== 'touch' && e.target === this.canvas && this.onPointerHover) {
      this.onPointerHover(e.clientX, e.clientY, pointerType);
    }
  }

  private handleWindowBlur(): void {
    if (this.isDraggingBrush) {
      this.isDraggingBrush = false;
      this.onBrushDragEnd?.();
    }
    if (this.isDraggingPreview) {
      this.isDraggingPreview = false;
      this.onPreviewDragEnd?.();
    }
    if (this.activePointers.size > 0) {
      this.activePointers.clear();
      this.primaryPointerId = null;
      this.primaryButton = 0;
      this.gestureHadMultiTouch = false;
      this.gestureDidPan = false;
      this.tapSuppressed = false;
      this.panAnchor = null;
      this.pinchAnchor = null;
      this.panSamples.length = 0;
      this.setDraggingState(false);
    }
  }

  /** Smoothed release velocity over the last ~90ms (zero if the finger paused before lifting). */
  private launchInertia(now: number): void {
    this.recordPanSample(now);
    const samples = this.panSamples;
    const last = samples[samples.length - 1];
    if (!last) return;

    let first: PanSample | undefined;
    for (const s of samples) {
      if (last.t - s.t <= VELOCITY_SAMPLE_WINDOW_MS) {
        first = s;
        break;
      }
    }

    let lastMoveT = last.t;
    for (let i = samples.length - 1; i > 0; i -= 1) {
      const s = samples[i]!;
      const p = samples[i - 1]!;
      if (Math.hypot(s.x - p.x, s.z - p.z) > 1e-4) {
        lastMoveT = s.t;
        break;
      }
      lastMoveT = p.t;
    }

    if (!first || last.t - first.t < 8 || now - lastMoveT > RELEASE_STILL_MS) return;
    const dtSec = (last.t - first.t) / 1000;
    this.velocity.set((last.x - first.x) / dtSec, (last.z - first.z) / dtSec);
    const speed = this.velocity.length();
    if (speed > INERTIA_MAX_SPEED) this.velocity.multiplyScalar(INERTIA_MAX_SPEED / speed);
    if (speed < INERTIA_MIN_SPEED * 4) this.velocity.set(0, 0);
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    const now = performance.now();
    const mode = classifyDesktopWheelEvent(
      {
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        wheelDeltaY: (e as unknown as { wheelDeltaY?: number }).wheelDeltaY,
      },
      this.wheelGestureMode,
      now - this.wheelGestureLastMs,
    );
    this.wheelGestureMode = mode;
    this.wheelGestureLastMs = now;
    this.flyActive = false;
    this.velocity.set(0, 0);

    const scale = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 320 : 1;
    const dx = e.deltaX * scale;
    const dy = e.deltaY * scale;

    if (mode === 'pan') {
      this.cancelFollow(true);
      // Frame-synced smooth trackpad two-finger pan with fast, smooth OS residual clamping
      // (Shift+wheel swaps vertical to horizontal; hover raycasting suppressed until settled)
      const panDx = e.shiftKey && Math.abs(dx) < 1e-4 ? dy : dx;
      const panDy = e.shiftKey && Math.abs(dx) < 1e-4 ? 0 : dy;
      this.zoomAnchor = null;
      this.lastHoverClientX = e.clientX;
      this.lastHoverClientY = e.clientY;
      const { acceptedX, acceptedY } = this.trackpadPan.pushDelta(panDx, panDy, now);
      if (Math.hypot(acceptedX, acceptedY) > 1e-4 && !this.trackpadPan.isTailActive) {
        this.lastWheelPanMs = now;
        this.setWheelPanningState(true);
      }
      return;
    }

    // Trackpad pinch (ctrlKey/metaKey) uses finer sensitivity; mouse wheel uses crisp notch scaling
    this.trackpadPan.reset();
    this.setWheelPanningState(false);
    const isPinch = e.ctrlKey || e.metaKey;
    if (isPinch) {
      this.cancelFollow(true);
    }
    const clampedDy = isPinch ? Math.max(-80, Math.min(80, dy)) : Math.max(-420, Math.min(420, dy));
    const factor = Math.exp(-clampedDy * (isPinch ? 0.0085 : 0.00145));
    this.desiredZoom = this.clampZoom(this.desiredZoom * factor);
    const hit = this.followTarget ? null : this.screenToPlaneXZ(e.clientX, e.clientY, 0);
    this.zoomAnchor = hit
      ? { screenX: e.clientX, screenY: e.clientY, worldX: hit.x, worldZ: hit.z }
      : null;
  }

  private handleSafariGestureStart(e: Event): void {
    e.preventDefault();
    this.safariGestureStartZoom = this.desiredZoom;
    this.flyActive = false;
    this.velocity.set(0, 0);
    this.trackpadPan.reset();
    this.setWheelPanningState(false);
    const sx = this.lastHoverClientX || this.viewportCssWidth * 0.5;
    const sy = this.lastHoverClientY || this.viewportCssHeight * 0.5;
    const hit = this.screenToPlaneXZ(sx, sy, 0);
    this.safariGestureAnchor = hit
      ? { screenX: sx, screenY: sy, worldX: hit.x, worldZ: hit.z }
      : null;
  }

  private handleSafariGestureChange(e: Event): void {
    e.preventDefault();
    const scale = (e as unknown as { scale?: number }).scale;
    if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0) return;
    if (this.followTarget !== null) {
      this.cancelFollow(true);
    }
    this.desiredZoom = this.clampZoom(this.safariGestureStartZoom * scale);
    this.zoomAnchor = this.safariGestureAnchor;
  }

  private handleSafariGestureEnd(e: Event): void {
    e.preventDefault();
    this.safariGestureAnchor = null;
  }
}
