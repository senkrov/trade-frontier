import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CAMERA_ZOOM,
  IsometricCameraController,
  MAX_CAMERA_ZOOM,
  TrackpadPanSmoother,
  classifyDesktopWheelEvent,
} from '../../src/render/cameraController';

type ListenerFn = (e: unknown) => void;

function createCameraHarness() {
  const canvasListeners = new Map<string, Set<ListenerFn>>();
  const windowListeners = new Map<string, Set<ListenerFn>>();

  const addTo = (map: Map<string, Set<ListenerFn>>, type: string, fn: ListenerFn) => {
    let set = map.get(type);
    if (!set) {
      set = new Set();
      map.set(type, set);
    }
    set.add(fn);
  };
  const removeFrom = (map: Map<string, Set<ListenerFn>>, type: string, fn: ListenerFn) => {
    map.get(type)?.delete(fn);
  };
  const emitTo = (map: Map<string, Set<ListenerFn>>, type: string, event: unknown) => {
    for (const fn of map.get(type) ?? []) {
      fn(event);
    }
  };

  const mockCanvas = {
    addEventListener: (type: string, fn: ListenerFn) => addTo(canvasListeners, type, fn),
    removeEventListener: (type: string, fn: ListenerFn) => removeFrom(canvasListeners, type, fn),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    setPointerCapture: () => {},
  } as unknown as HTMLCanvasElement;

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    addEventListener: (type: string, fn: ListenerFn) => addTo(windowListeners, type, fn),
    removeEventListener: (type: string, fn: ListenerFn) => removeFrom(windowListeners, type, fn),
  };

  const controller = new IsometricCameraController(mockCanvas);
  controller.setViewportSize(1280, 720);

  return {
    controller,
    canvas: mockCanvas,
    emitCanvas(type: string, event: Record<string, unknown>) {
      emitTo(canvasListeners, type, {
        preventDefault: () => {},
        target: mockCanvas,
        ...event,
      });
    },
    emitWindow(type: string, event: Record<string, unknown>) {
      emitTo(windowListeners, type, {
        preventDefault: () => {},
        target: mockCanvas,
        ...event,
      });
    },
    dispose() {
      controller.dispose();
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    },
  };
}

describe('Desktop Trackpad & Mouse Wheel Camera Classification', () => {
  it('treats trackpad pinch (ctrlKey/metaKey) as zoom', () => {
    expect(
      classifyDesktopWheelEvent(
        { deltaX: 0, deltaY: -8, deltaMode: 0, ctrlKey: true, metaKey: false, shiftKey: false },
        'pan',
        16,
      ),
    ).toBe('zoom');
    expect(
      classifyDesktopWheelEvent(
        { deltaX: 0, deltaY: 12, deltaMode: 0, ctrlKey: false, metaKey: true, shiftKey: false },
        null,
        999,
      ),
    ).toBe('zoom');
  });

  it('treats 2-finger trackpad swipes (diagonal, horizontal, or smooth vertical) as pan', () => {
    // Diagonal 2-finger trackpad swipe
    expect(
      classifyDesktopWheelEvent(
        { deltaX: 6, deltaY: -14, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false },
        null,
        999,
      ),
    ).toBe('pan');
    // Pure smooth vertical 2-finger trackpad swipe (small pixel delta)
    expect(
      classifyDesktopWheelEvent(
        { deltaX: 0, deltaY: 18, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, wheelDeltaY: -54 },
        null,
        999,
      ),
    ).toBe('pan');
    // Fractional Windows Precision Touchpad vertical delta
    expect(
      classifyDesktopWheelEvent(
        { deltaX: 0, deltaY: 100.5, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false },
        null,
        999,
      ),
    ).toBe('pan');
    // Keeps pan locked mid-swipe even if a single frame hits deltaY=120 with deltaX=0
    expect(
      classifyDesktopWheelEvent(
        { deltaX: 0, deltaY: 120, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, wheelDeltaY: -360 },
        'pan',
        32,
      ),
    ).toBe('pan');
  });

  it('treats discrete notched mouse wheel ticks as zoom', () => {
    // Chrome/Edge Windows & Linux notched mouse wheel
    expect(
      classifyDesktopWheelEvent(
        { deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, wheelDeltaY: -120 },
        null,
        999,
      ),
    ).toBe('zoom');
    // Firefox DOM_DELTA_LINE mouse wheel
    expect(
      classifyDesktopWheelEvent(
        { deltaX: 0, deltaY: 3, deltaMode: 1, ctrlKey: false, metaKey: false, shiftKey: false },
        null,
        999,
      ),
    ).toBe('zoom');
  });

  it('smoothly tracks active two-finger strokes 1:1 while tightly clamping post-lift OS momentum tails and immediately re-engaging on new input', () => {
    const smoother = new TrackpadPanSmoother();
    let now = 1000;
    let activeAppliedX = 0;

    // 1. Active steady stroke (10 ticks @ 16ms, 22px each = 220px)
    for (let i = 0; i < 10; i += 1) {
      smoother.pushDelta(22, 0, now);
      const step = smoother.step(0.016, now);
      activeAppliedX += step.dxPx;
      now += 16;
    }
    expect(smoother.isTailActive).toBe(false);

    // 2. Simulated 2-second macOS/ChromeOS post-lift OS momentum tail (~260px raw drift!)
    let tailAcceptedTotal = 0;
    const rawTailTicks = [
      20, 18, 16, 15, 13, 12, 11, 10, 9, 8, 7, 6, 6, 5, 5, 4, 4, 3, 3, 3,
      2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    ];
    let tailAppliedX = 0;
    for (const dx of rawTailTicks) {
      const { acceptedX } = smoother.pushDelta(dx, 0, now);
      tailAcceptedTotal += acceptedX;
      const step = smoother.step(0.016, now);
      tailAppliedX += step.dxPx;
      now += 16;
    }
    expect(smoother.isTailActive).toBe(true);
    // Clamped tightly well below the raw ~210px OS drift (under 85px residual ceiling!)
    expect(tailAcceptedTotal).toBeGreaterThan(10);
    expect(tailAcceptedTotal).toBeLessThanOrEqual(85);

    // Drain remaining frames over ~250ms -> settles cleanly to exact zero pending
    for (let f = 0; f < 25; f += 1) {
      const step = smoother.step(0.016, now);
      tailAppliedX += step.dxPx;
      now += 16;
    }
    expect(smoother.hasPending).toBe(false);
    expect(activeAppliedX + tailAppliedX).toBeGreaterThan(220);
    expect(activeAppliedX + tailAppliedX).toBeLessThan(310);

    // 3. Immediate re-engagement when user puts fingers back down and pans in a new direction
    const reengaged = smoother.pushDelta(0, -18, now);
    expect(smoother.isTailActive).toBe(false);
    expect(reengaged.acceptedY).toBeCloseTo(-18, 5);
  });
});

describe('IsometricCameraController Smooth Camera Follow', () => {
  it('converges smoothly toward a moving target, clamps to world bounds, and applies easeMinZoom only on fresh lock', () => {
    const h = createCameraHarness();
    try {
      const { controller } = h;
      controller.setViewWorld(10, 0.55, 10, 9.0, true);
      expect(controller.isFollowing).toBe(false);
      expect(controller.zoom).toBeCloseTo(9.0, 5);

      // Fresh follow lock raises desired zoom smoothly to easeMinZoom (14.5)
      controller.setFollowTarget(20, 0.55, 24, 14.5);
      expect(controller.isFollowing).toBe(true);

      // Single frame step follows exact k = 1 - exp(-7.5 * dt) damping
      const dt = 0.05;
      const expectedK = 1 - Math.exp(-7.5 * dt);
      controller.update(dt);
      expect(controller.target.x).toBeCloseTo(10 + (20 - 10) * expectedK, 5);
      expect(controller.target.z).toBeCloseTo(10 + (24 - 10) * expectedK, 5);
      expect(controller.zoom).toBeGreaterThan(9.0);

      // Track a moving villager across 40 frames (in-place update, no easeMinZoom re-override)
      let vx = 20;
      let vz = 24;
      for (let i = 0; i < 40; i += 1) {
        vx += 0.1;
        vz += 0.05;
        controller.setFollowTarget(vx, 0.55, vz, 14.5);
        controller.update(0.05);
      }
      expect(Math.hypot(controller.target.x - vx, controller.target.z - vz)).toBeLessThan(0.5);
      expect(controller.zoom).toBeCloseTo(14.5, 2);

      // Clamps extreme out-of-bounds target coordinates to camera pan limits ([3..42])
      controller.setFollowTarget(999, 0.55, -999);
      for (let i = 0; i < 80; i += 1) {
        controller.update(0.05);
      }
      expect(controller.target.x).toBeCloseTo(42, 2);
      expect(controller.target.z).toBeCloseTo(3, 2);

      // Caps easeMinZoom to MAX_CAMERA_ZOOM on a new lock
      controller.cancelFollow(false);
      expect(controller.isFollowing).toBe(false);
      controller.setFollowTarget(20, 0.55, 20, 999);
      for (let i = 0; i < 60; i += 1) {
        controller.update(0.05);
      }
      expect(controller.zoom).toBeCloseTo(MAX_CAMERA_ZOOM, 2);
    } finally {
      h.dispose();
    }
  });

  it('auto-cancels on pointer pan, 2-finger pinch, trackpad wheel pan, pinch wheel, keyboard pan, and setViewWorld, but NEVER on simple tap or desktop wheel zoom', () => {
    const h = createCameraHarness();
    try {
      const { controller } = h;
      const canceled = vi.fn();
      controller.onFollowCanceled = canceled;
      controller.setViewWorld(18, 0.55, 18, DEFAULT_CAMERA_ZOOM, true);
      controller.setFollowTarget(24, 0.55, 22, 13.0);
      for (let i = 0; i < 30; i += 1) controller.update(0.05);

      // 1. Simple tap (pointerdown + micro jitter within tap slop + pointerup) MUST NOT cancel
      h.emitCanvas('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 640, clientY: 360 });
      h.emitWindow('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 643, clientY: 362 });
      h.emitWindow('pointerup', { type: 'pointerup', pointerId: 1, pointerType: 'mouse', clientX: 643, clientY: 362 });
      expect(controller.isFollowing).toBe(true);
      expect(canceled).toHaveBeenCalledTimes(0);

      // 2. Normal discrete mouse wheel zoom preserves follow and adjusts zoom cleanly
      const zoomBeforeWheel = controller.zoom;
      h.emitCanvas('wheel', {
        deltaX: 0,
        deltaY: -100,
        deltaMode: 0,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        wheelDeltaY: 120,
        clientX: 200,
        clientY: 150,
      });
      for (let i = 0; i < 30; i += 1) controller.update(0.05);
      expect(controller.isFollowing).toBe(true);
      expect(canceled).toHaveBeenCalledTimes(0);
      expect(controller.zoom).toBeGreaterThan(zoomBeforeWheel + 0.5);
      // Camera remains centered on the followed target rather than pulled toward cursor at (200, 150)
      expect(controller.target.x).toBeCloseTo(24, 1);
      expect(controller.target.z).toBeCloseTo(22, 1);

      // 3. Releasing keyboard pan (0, 0) does NOT cancel, while non-zero keyboard pan cancels
      controller.setKeyboardPanDirection(0, 0);
      expect(controller.isFollowing).toBe(true);
      controller.setKeyboardPanDirection(1, 0);
      expect(controller.isFollowing).toBe(false);
      expect(canceled).toHaveBeenCalledTimes(1);
      controller.setKeyboardPanDirection(0, 0);

      // 4. Single-pointer drag past slop cancels follow
      controller.setFollowTarget(24, 0.55, 22);
      h.emitCanvas('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 0, clientX: 500, clientY: 360 });
      h.emitWindow('pointermove', { pointerId: 2, pointerType: 'mouse', clientX: 540, clientY: 360 });
      h.emitWindow('pointerup', { type: 'pointerup', pointerId: 2, pointerType: 'mouse', clientX: 540, clientY: 360 });
      expect(controller.isFollowing).toBe(false);
      expect(canceled).toHaveBeenCalledTimes(2);

      // 5. Two-finger pinch cancels follow on pointermove
      controller.setFollowTarget(24, 0.55, 22);
      h.emitCanvas('pointerdown', { pointerId: 10, pointerType: 'touch', button: 0, clientX: 500, clientY: 360 });
      h.emitCanvas('pointerdown', { pointerId: 11, pointerType: 'touch', button: 0, clientX: 620, clientY: 360 });
      h.emitWindow('pointermove', { pointerId: 11, pointerType: 'touch', clientX: 660, clientY: 360 });
      h.emitWindow('pointerup', { type: 'pointerup', pointerId: 10, pointerType: 'touch', clientX: 500, clientY: 360 });
      h.emitWindow('pointerup', { type: 'pointerup', pointerId: 11, pointerType: 'touch', clientX: 660, clientY: 360 });
      expect(controller.isFollowing).toBe(false);
      expect(canceled).toHaveBeenCalledTimes(3);

      // 6. Trackpad 2-finger pan wheel cancels follow
      controller.setFollowTarget(24, 0.55, 22);
      h.emitCanvas('wheel', {
        deltaX: 12,
        deltaY: -6,
        deltaMode: 0,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        clientX: 640,
        clientY: 360,
      });
      expect(controller.isFollowing).toBe(false);
      expect(canceled).toHaveBeenCalledTimes(4);

      // 7. Trackpad pinch wheel (ctrlKey=true) cancels follow
      controller.setFollowTarget(24, 0.55, 22);
      h.emitCanvas('wheel', {
        deltaX: 0,
        deltaY: -12,
        deltaMode: 0,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        clientX: 640,
        clientY: 360,
      });
      expect(controller.isFollowing).toBe(false);
      expect(canceled).toHaveBeenCalledTimes(5);

      // 8. External setViewWorld cancels follow
      controller.setFollowTarget(24, 0.55, 22);
      controller.setViewWorld(15, 0.55, 15, 11.0, true);
      expect(controller.isFollowing).toBe(false);
      expect(canceled).toHaveBeenCalledTimes(6);

      // 9. Silent cancelFollow(false) releases follow without invoking onFollowCanceled
      controller.setFollowTarget(24, 0.55, 22);
      controller.cancelFollow(false);
      expect(controller.isFollowing).toBe(false);
      expect(canceled).toHaveBeenCalledTimes(6);
    } finally {
      h.dispose();
    }
  });
});
