import { describe, expect, it } from 'vitest';
import {
  ALL_SFX_IDS,
  AmbientNatureEngine,
  DAY_TEMPO_BPM,
  MAX_PHRASE_REST_BARS,
  MAX_WORLD_FOLEY_PER_SEC,
  MIN_COOLDOWN_MS,
  MIN_PHRASE_REST_BARS,
  NIGHT_TEMPO_BPM,
  PastoralMusicEngine,
  ROOM_DELAY_TAP1_SEC,
  ROOM_DELAY_TAP2_SEC,
  ROOM_DELAY_WET_GAIN,
  SfxSynth,
  SoundscapeManager,
  WORLD_FOLEY_CULL_RADIUS,
  computeAmbientSpatialContext,
  computeSpatialAttenuation,
  computeZoomAudioScale,
  createSharedNoiseBuffers,
  type WorldAtmospherePhase,
  type WorldFoleyKind,
} from '../../src/audio';
import type { NaturalPond } from '../../src/core';
import {
  VOLUME_STEPS,
  loadUserSettings,
  saveUserSettings,
  stepVolume,
} from '../../src/ui/settingsStore';

interface ScheduledRamp {
  readonly kind: 'set' | 'linear' | 'exp' | 'target';
  readonly value: number;
  readonly time: number;
}

class MockAudioParam {
  public value = 1;
  public readonly events: ScheduledRamp[] = [];

  public setValueAtTime(value: number, startTime: number): this {
    this.value = value;
    this.events.push({ kind: 'set', value, time: startTime });
    return this;
  }

  public linearRampToValueAtTime(value: number, endTime: number): this {
    this.value = value;
    this.events.push({ kind: 'linear', value, time: endTime });
    return this;
  }

  public exponentialRampToValueAtTime(value: number, endTime: number): this {
    if (value <= 0) {
      throw new RangeError('exponentialRampToValueAtTime requires positive value');
    }
    this.value = value;
    this.events.push({ kind: 'exp', value, time: endTime });
    return this;
  }

  public setTargetAtTime(target: number, startTime: number, _timeConstant: number): this {
    this.value = target;
    this.events.push({ kind: 'target', value: target, time: startTime });
    return this;
  }

  public cancelScheduledValues(_cancelTime: number): this {
    return this;
  }
}

class MockAudioNode {
  public connectedTo: unknown[] = [];
  public disconnected = false;

  public connect(dest: unknown): unknown {
    this.connectedTo.push(dest);
    return dest;
  }

  public disconnect(): void {
    this.disconnected = true;
    this.connectedTo = [];
  }
}

class MockGainNode extends MockAudioNode {
  public readonly gain = new MockAudioParam();
}

class MockBiquadFilterNode extends MockAudioNode {
  public type: BiquadFilterType = 'lowpass';
  public readonly frequency = new MockAudioParam();
  public readonly Q = new MockAudioParam();
}

class MockDelayNode extends MockAudioNode {
  public readonly delayTime = new MockAudioParam();
  public readonly maxDelayTime: number;

  constructor(maxDelayTime = 1.0) {
    super();
    this.maxDelayTime = maxDelayTime;
  }
}

class MockStereoPannerNode extends MockAudioNode {
  public readonly pan = new MockAudioParam();
}

class MockCompressorNode extends MockAudioNode {
  public readonly threshold = new MockAudioParam();
  public readonly knee = new MockAudioParam();
  public readonly ratio = new MockAudioParam();
  public readonly attack = new MockAudioParam();
  public readonly release = new MockAudioParam();
}

class MockOscillatorNode extends MockAudioNode {
  public type: OscillatorType = 'sine';
  public readonly frequency = new MockAudioParam();
  public startedAt: number | null = null;
  public stoppedAt: number | null = null;
  public onended: (() => void) | null = null;

  public start(when = 0): void {
    this.startedAt = when;
  }

  public stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class MockBufferSourceNode extends MockAudioNode {
  public buffer: AudioBuffer | null = null;
  public loop = false;
  public startedAt: number | null = null;
  public stoppedAt: number | null = null;
  public onended: (() => void) | null = null;

  public start(when = 0, _offset?: number, _duration?: number): void {
    this.startedAt = when;
  }

  public stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class MockAudioBuffer {
  public readonly numberOfChannels: number;
  public readonly length: number;
  public readonly sampleRate: number;
  public readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  public getChannelData(channel: number): Float32Array {
    return this.channels[channel] ?? new Float32Array(this.length);
  }
}

class MockAudioContext {
  public state: AudioContextState = 'suspended';
  public currentTime = 0;
  public sampleRate = 44100;
  public readonly destination = new MockAudioNode();

  public readonly createdGains: MockGainNode[] = [];
  public readonly createdOscillators: MockOscillatorNode[] = [];
  public readonly createdBufferSources: MockBufferSourceNode[] = [];
  public readonly createdFilters: MockBiquadFilterNode[] = [];
  public readonly createdDelays: MockDelayNode[] = [];
  public readonly createdPanners: MockStereoPannerNode[] = [];
  public readonly createdBuffers: MockAudioBuffer[] = [];
  public compressor: MockCompressorNode | null = null;

  public resumeCalls = 0;
  public suspendCalls = 0;
  public closeCalls = 0;

  public createGain(): MockGainNode {
    const g = new MockGainNode();
    this.createdGains.push(g);
    return g;
  }

  public createOscillator(): MockOscillatorNode {
    const osc = new MockOscillatorNode();
    this.createdOscillators.push(osc);
    return osc;
  }

  public createBufferSource(): MockBufferSourceNode {
    const src = new MockBufferSourceNode();
    this.createdBufferSources.push(src);
    return src;
  }

  public createBiquadFilter(): MockBiquadFilterNode {
    const f = new MockBiquadFilterNode();
    this.createdFilters.push(f);
    return f;
  }

  public createStereoPanner(): MockStereoPannerNode {
    const p = new MockStereoPannerNode();
    this.createdPanners.push(p);
    return p;
  }

  public createDynamicsCompressor(): MockCompressorNode {
    const c = new MockCompressorNode();
    this.compressor = c;
    return c;
  }

  public createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
    const buf = new MockAudioBuffer(channels, length, sampleRate);
    this.createdBuffers.push(buf);
    return buf;
  }

  public async resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = 'running';
  }

  public async suspend(): Promise<void> {
    this.suspendCalls += 1;
    this.state = 'suspended';
  }

  public async close(): Promise<void> {
    this.closeCalls += 1;
    this.state = 'closed';
  }
}

class MockDelayCapableAudioContext extends MockAudioContext {
  public createDelay(maxDelayTime = 1.0): MockDelayNode {
    const d = new MockDelayNode(maxDelayTime);
    this.createdDelays.push(d);
    return d;
  }
}

class MockEventTarget implements EventTarget {
  private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  public addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
  ): void {
    if (!listener) return;
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  public removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
  ): void {
    if (!listener) return;
    this.listeners.get(type)?.delete(listener);
  }

  public dispatchEvent(event: Event): boolean {
    const set = this.listeners.get(event.type);
    if (!set) return true;
    for (const listener of [...set]) {
      if (typeof listener === 'function') {
        listener(event);
      } else {
        listener.handleEvent(event);
      }
    }
    return true;
  }

  public listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

describe('Phase 4B — Cozy Pastoral Audio, 4-Biome Spatial Ambience & 20% Settings Volume Steppers', () => {
  describe('SettingsStore 20% Volume Steppers & Legacy Migration', () => {
    it('exports VOLUME_STEPS [0, 20, 40, 60, 80, 100] and steps cleanly without overflow', () => {
      expect(VOLUME_STEPS).toEqual([0, 20, 40, 60, 80, 100]);

      expect(stepVolume(80, 1)).toBe(100);
      expect(stepVolume(100, 1)).toBe(100);
      expect(stepVolume(80, -1)).toBe(60);
      expect(stepVolume(20, -1)).toBe(0);
      expect(stepVolume(0, -1)).toBe(0);
      expect(stepVolume(0, 1)).toBe(20);
      expect(stepVolume(55, 1)).toBe(80);
      expect(stepVolume(33, -1)).toBe(20);
    });

    it('migrates legacy v3 boolean settings to stepped volumes and derives soundEnabled/musicEnabled', () => {
      const store = new Map<string, string>();
      const prevStorage = globalThis.localStorage;
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
        },
      });
      try {
        // Fresh empty storage -> default 80 / 60
        expect(loadUserSettings()).toEqual({
          graphicsQuality: 'auto',
          soundVolume: 80,
          musicVolume: 60,
          soundEnabled: true,
          musicEnabled: true,
          notificationsEnabled: false,
        });

        // Legacy booleans without soundVolume / musicVolume
        store.set(
          'trade_frontier_settings_v3',
          JSON.stringify({ graphicsQuality: 'hd', soundEnabled: false, musicEnabled: true }),
        );
        expect(loadUserSettings()).toEqual({
          graphicsQuality: 'hd',
          soundVolume: 0,
          musicVolume: 60,
          soundEnabled: false,
          musicEnabled: true,
          notificationsEnabled: false,
        });

        store.set(
          'trade_frontier_settings_v3',
          JSON.stringify({ soundEnabled: true, musicEnabled: false }),
        );
        expect(loadUserSettings()).toEqual({
          graphicsQuality: 'auto',
          soundVolume: 80,
          musicVolume: 0,
          soundEnabled: true,
          musicEnabled: false,
          notificationsEnabled: false,
        });

        saveUserSettings({
          graphicsQuality: 'eco',
          soundVolume: 20,
          musicVolume: 100,
          soundEnabled: true,
          musicEnabled: true,
          notificationsEnabled: false,
        });
        expect(loadUserSettings()).toEqual({
          graphicsQuality: 'eco',
          soundVolume: 20,
          musicVolume: 100,
          soundEnabled: true,
          musicEnabled: true,
          notificationsEnabled: false,
        });
      } finally {
        Object.defineProperty(globalThis, 'localStorage', {
          configurable: true,
          value: prevStorage,
        });
      }
    });
  });

  describe('Headless / Node Safety (AudioContext undefined)', () => {
    it('constructs, runs all SFX, foley, phases, spatial context, volume steps, and disposes with zero errors', () => {
      const manager = new SoundscapeManager({
        soundVolume: 80,
        musicVolume: 60,
        soundEnabled: true,
        musicEnabled: true,
      });

      expect(manager.isUnlocked).toBe(false);
      expect(manager.settings).toEqual({
        soundVolume: 80,
        musicVolume: 60,
        soundEnabled: true,
        musicEnabled: true,
      });

      manager.attachGestureUnlock();
      expect(manager.unlock()).toBe(false);
      expect(manager.isUnlocked).toBe(false);

      manager.setSoundVolume(40);
      manager.setMusicVolume(0);
      expect(manager.settings).toEqual({
        soundVolume: 40,
        musicVolume: 0,
        soundEnabled: true,
        musicEnabled: false,
      });

      manager.setSpatialContext({
        seaSurf: 0.75,
        canyonBreeze: 0.1,
        forestDepth: 0.3,
        pondProximity: 0.5,
      });

      manager.applySettings({
        soundVolume: 80,
        musicVolume: 60,
        soundEnabled: true,
        musicEnabled: true,
      });

      for (const sfxId of ALL_SFX_IDS) {
        expect(() => manager.playSfx(sfxId, { volume: 0.85, pan: 0.25 })).not.toThrow();
      }

      const foleyKinds: readonly WorldFoleyKind[] = [
        'wood_chips',
        'stone_sparks',
        'wheat_chaff',
        'wool_tufts',
        'water_splash',
      ];
      for (const kind of foleyKinds) {
        expect(() => manager.playWorldFoley(kind, 22, 20, 20, 20, 11.5)).not.toThrow();
      }

      const phases: readonly WorldAtmospherePhase[] = ['DAWN', 'DAY', 'DUSK', 'NIGHT'];
      for (const phase of phases) {
        expect(() => manager.update(0.05, phase, 10.6, true)).not.toThrow();
        expect(() => manager.update(0.05, phase, 6.2, false)).not.toThrow();
      }

      expect(() => manager.dispose()).not.toThrow();
      expect(() => manager.dispose()).not.toThrow();
    });
  });

  describe('Pure Spatial, Zoom & 4-Biome Helpers', () => {
    it('computeZoomAudioScale is monotonically louder when zoomed in and bounded in [0.35, 1.0]', () => {
      const farOut = computeZoomAudioScale(2.0);
      const minZoom = computeZoomAudioScale(5.0);
      const midZoom = computeZoomAudioScale(10.6);
      const closeZoom = computeZoomAudioScale(15.0);
      const maxZoom = computeZoomAudioScale(18.0);
      const overZoom = computeZoomAudioScale(30.0);

      expect(farOut).toBeCloseTo(0.35, 5);
      expect(minZoom).toBeCloseTo(0.35, 5);
      expect(midZoom).toBeGreaterThan(minZoom);
      expect(closeZoom).toBeGreaterThan(midZoom);
      expect(maxZoom).toBeCloseTo(1.0, 5);
      expect(overZoom).toBeCloseTo(1.0, 5);

      const nanFallback = computeZoomAudioScale(Number.NaN);
      expect(nanFallback).toBeGreaterThanOrEqual(0.35);
      expect(nanFallback).toBeLessThanOrEqual(1.0);
    });

    it('computeSpatialAttenuation attenuates by distance, culls beyond 14u, and pans on True Isometric screen-right axis', () => {
      const center = computeSpatialAttenuation(20, 20, 20, 20, 18.0);
      const near = computeSpatialAttenuation(24, 20, 20, 20, 18.0);
      const mid = computeSpatialAttenuation(28, 20, 20, 20, 18.0);
      const edge = computeSpatialAttenuation(20 + WORLD_FOLEY_CULL_RADIUS - 0.5, 20, 20, 20, 18.0);
      const culled = computeSpatialAttenuation(20 + WORLD_FOLEY_CULL_RADIUS + 0.1, 20, 20, 20, 18.0);

      expect(center.culled).toBe(false);
      expect(center.volume).toBeCloseTo(1.0, 5);
      expect(center.pan).toBeCloseTo(0, 5);

      expect(near.volume).toBeLessThan(center.volume);
      expect(mid.volume).toBeLessThan(near.volume);
      expect(edge.volume).toBeLessThan(mid.volume);
      expect(edge.volume).toBeGreaterThan(0);

      expect(culled.culled).toBe(true);
      expect(culled.volume).toBe(0);

      const rightSide = computeSpatialAttenuation(25, 20, 20, 20, 14.0);
      const leftSide = computeSpatialAttenuation(20, 25, 20, 20, 14.0);
      const depthAligned = computeSpatialAttenuation(24, 24, 20, 20, 14.0);
      const hardRight = computeSpatialAttenuation(28, 12, 20, 20, 14.0);

      expect(rightSide.pan).toBeCloseTo(0.4, 5);
      expect(leftSide.pan).toBeCloseTo(-0.4, 5);
      expect(depthAligned.pan).toBeCloseTo(0, 5);
      expect(hardRight.culled).toBe(false);
      expect(hardRight.pan).toBeCloseTo(0.65, 5);

      const zoomedOutNear = computeSpatialAttenuation(24, 20, 20, 20, 5.0);
      expect(zoomedOutNear.volume).toBeLessThan(near.volume);
    });

    it('computeAmbientSpatialContext isolates SE coast, SW canyon, NW/NE forest ridges, and inland pond proximity', () => {
      const ponds: NaturalPond[] = [
        {
          id: 'pond_1',
          name: 'Natural Pond',
          cells: [
            { row: 52, col: 52 },
            { row: 52, col: 53 },
            { row: 53, col: 52 },
          ],
          fillDurationSeconds: 12,
          clearingJob: null,
        },
      ];
      const bounds = {
        grassMinMicroCol: 20,
        grassMinMicroRow: 20,
        grassMaxMicroCol: 79,
        grassMaxMicroRow: 79,
      };

      // 1. Center town meadow (far from pond at ~26.25, 26.25) -> neutral
      const center = computeAmbientSpatialContext(20, 20, 10.6, ponds, bounds);
      expect(center.seaSurf).toBeLessThan(0.05);
      expect(center.canyonBreeze).toBeLessThan(0.05);
      expect(center.forestDepth).toBeLessThan(0.05);
      expect(center.pondProximity).toBeLessThan(0.15);

      // 2. SE coastal shoreline (+X / +Z) -> high seaSurf
      const seCoast = computeAmbientSpatialContext(72, 42, 11.0, ponds, bounds);
      expect(seCoast.seaSurf).toBeGreaterThan(0.85);
      expect(seCoast.canyonBreeze).toBeLessThan(0.05);
      expect(seCoast.forestDepth).toBeLessThan(0.05);

      // 3. SW canyon (-X / +Z) -> high canyonBreeze
      const swCanyon = computeAmbientSpatialContext(22, 74, 11.0, ponds, bounds);
      expect(swCanyon.canyonBreeze).toBeGreaterThan(0.85);
      expect(swCanyon.seaSurf).toBeLessThan(0.05);
      expect(swCanyon.forestDepth).toBeLessThan(0.05);

      // 4. NW & NE mountain forest ridges -> high forestDepth
      const nwRidge = computeAmbientSpatialContext(4, 24, 11.0, ponds, bounds);
      const neRidge = computeAmbientSpatialContext(24, 4, 11.0, ponds, bounds);
      expect(nwRidge.forestDepth).toBeGreaterThan(0.85);
      expect(neRidge.forestDepth).toBeGreaterThan(0.85);
      expect(nwRidge.seaSurf).toBeLessThan(0.05);
      expect(neRidge.canyonBreeze).toBeLessThan(0.05);

      // 5. Over pond (52.5 * 0.5 = 26.25) zoomed in -> high pondProximity (louder than zoomed out)
      const overPondZoomIn = computeAmbientSpatialContext(26.25, 26.25, 16.0, ponds, bounds);
      const overPondZoomOut = computeAmbientSpatialContext(26.25, 26.25, 5.0, ponds, bounds);
      expect(overPondZoomIn.pondProximity).toBeGreaterThan(0.85);
      expect(overPondZoomIn.pondProximity).toBeGreaterThan(overPondZoomOut.pondProximity);
    });
  });

  describe('Mock AudioContext Routing, Volume Scaling, Delay Send & Nature Synthesis', () => {
    it('scales sfxBus, ambienceBus, and musicBus cleanly from 0..100% and mutes cleanly at 0%', () => {
      const mockCtx = new MockAudioContext();
      const target = new MockEventTarget();
      const manager = new SoundscapeManager(
        { soundVolume: 80, musicVolume: 60, soundEnabled: true, musicEnabled: true },
        { audioContextFactory: () => mockCtx as unknown as AudioContext },
      );

      manager.attachGestureUnlock(target);
      expect(target.listenerCount('pointerdown')).toBe(1);
      expect(manager.isUnlocked).toBe(false);

      target.dispatchEvent(new Event('pointerdown'));
      expect(manager.isUnlocked).toBe(true);
      expect(mockCtx.resumeCalls).toBe(1);
      expect(target.listenerCount('pointerdown')).toBe(0);

      expect(mockCtx.createdBuffers.length).toBe(2);
      expect(mockCtx.createdBuffers[0]?.duration).toBeCloseTo(1.5, 2);
      expect(mockCtx.createdBuffers[1]?.duration).toBeCloseTo(2.0, 2);

      expect(mockCtx.compressor).not.toBeNull();
      expect(mockCtx.compressor?.connectedTo).toContain(mockCtx.destination);

      // [0] sfxBus, [1] ambienceBus, [2] musicBus, [3] masterBus
      const sfxBus = mockCtx.createdGains[0];
      const ambienceBus = mockCtx.createdGains[1];
      const musicBus = mockCtx.createdGains[2];
      expect(sfxBus?.gain.value).toBeCloseTo(0.8, 5);
      expect(ambienceBus?.gain.value).toBeCloseTo(0.8, 5);
      expect(musicBus?.gain.value).toBeCloseTo(0.6, 5);

      // Step sound to 40% and music to 20%
      mockCtx.currentTime = 1.0;
      manager.setSoundVolume(40);
      manager.setMusicVolume(20);
      expect(sfxBus?.gain.events.at(-1)?.value).toBeCloseTo(0.4, 5);
      expect(sfxBus?.gain.events.at(-1)?.time).toBeCloseTo(1.12, 5);
      expect(ambienceBus?.gain.events.at(-1)?.value).toBeCloseTo(0.4, 5);
      expect(musicBus?.gain.events.at(-1)?.value).toBeCloseTo(0.2, 5);
      expect(musicBus?.gain.events.at(-1)?.time).toBeCloseTo(1.6, 5);

      // Mute sound at 0% -> buses ramp to 0 and SFX/foley produce zero oscillators/sources
      mockCtx.currentTime = 2.0;
      manager.setSoundVolume(0);
      expect(manager.settings.soundEnabled).toBe(false);
      expect(sfxBus?.gain.events.at(-1)).toEqual({ kind: 'linear', value: 0, time: 2.12 });
      expect(ambienceBus?.gain.events.at(-1)).toEqual({ kind: 'linear', value: 0, time: 2.12 });

      const oscBefore = mockCtx.createdOscillators.length;
      const srcBefore = mockCtx.createdBufferSources.length;
      manager.playSfx('ui_tap');
      manager.playWorldFoley('wood_chips', 20, 20, 20, 20, 14.0);
      expect(mockCtx.createdOscillators.length).toBe(oscBefore);
      expect(mockCtx.createdBufferSources.length).toBe(srcBefore);

      // Restore sound to 100%, mute music at 0%
      mockCtx.currentTime = 3.0;
      manager.applySettings({
        soundVolume: 100,
        musicVolume: 0,
        soundEnabled: true,
        musicEnabled: false,
      });
      expect(sfxBus?.gain.events.at(-1)).toEqual({ kind: 'linear', value: 1, time: 3.12 });
      expect(ambienceBus?.gain.events.at(-1)).toEqual({ kind: 'linear', value: 1, time: 3.12 });
      expect(musicBus?.gain.events.at(-1)).toEqual({ kind: 'linear', value: 0, time: 3.6 });

      manager.dispose();
      expect(mockCtx.closeCalls).toBe(1);
    });

    it('SfxSynth synthesizes all 41 SFX (incl. wagon_page_skip & 4 procedural animal voices; retired boat_horn removed) cleanly with pitchMultiplier, cooldowns, and <= 3/sec foley cap', () => {
      const mockCtx = new MockAudioContext();
      mockCtx.state = 'running';
      const bus = mockCtx.createGain();
      const buffers = createSharedNoiseBuffers(mockCtx as unknown as AudioContext);
      const synth = new SfxSynth(
        mockCtx as unknown as AudioContext,
        bus as unknown as AudioNode,
        buffers,
      );

      expect(ALL_SFX_IDS.length).toBe(41);
      expect(ALL_SFX_IDS as readonly string[]).not.toContain('boat_horn');

      const v1SfxIds = [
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

      for (const id of v1SfxIds) {
        expect(ALL_SFX_IDS).toContain(id);
        expect(MIN_COOLDOWN_MS[id]).toBeGreaterThan(0);
      }

      for (const id of ALL_SFX_IDS) {
        mockCtx.currentTime += 1.5;
        const oscBefore = mockCtx.createdOscillators.length;
        const srcBefore = mockCtx.createdBufferSources.length;
        if (id === 'work_water') {
          const played = synth.play(id, 0.9, 0.2);
          expect(played).toBe(true);
          // Soft band-passed pink-noise pond water lap: zero sine oscillators!
          expect(mockCtx.createdOscillators.length).toBe(oscBefore);
          const waterFilters = mockCtx.createdFilters.slice(-2);
          for (const f of waterFilters) {
            expect(f.type).toBe('bandpass');
            expect(f.frequency.value).toBeGreaterThanOrEqual(350);
            expect(f.frequency.value).toBeLessThanOrEqual(900);
          }
        } else {
          expect(synth.play(id, 0.9, 0.2)).toBe(true);
          expect(
            mockCtx.createdOscillators.length + mockCtx.createdBufferSources.length,
            `Expected ${id} to schedule at least one Web Audio voice`,
          ).toBeGreaterThan(oscBefore + srcBefore);
        }
      }

      // Verify onended teardown runs without throwing across every voice scheduled
      for (const osc of mockCtx.createdOscillators) {
        expect(() => osc.onended?.()).not.toThrow();
      }
      for (const src of mockCtx.createdBufferSources) {
        expect(() => src.onended?.()).not.toThrow();
      }

      // Verify pitchMultiplier scales animal voice frequencies & muted volume (0) suppresses playback
      mockCtx.currentTime += 2.0;
      expect(synth.play('animal_chicken', 0, 0, 1.35)).toBe(false);
      const lowCowStartIdx = mockCtx.createdOscillators.length;
      expect(synth.play('animal_cow', 0.85, -0.1, 0.82)).toBe(true);
      const lowCowFreq = mockCtx.createdOscillators[lowCowStartIdx]!.frequency.events[0]!.value;
      mockCtx.currentTime += 1.0;
      const highCowStartIdx = mockCtx.createdOscillators.length;
      expect(synth.play('animal_cow', 0.85, 0.1, 1.35)).toBe(true);
      const highCowFreq = mockCtx.createdOscillators[highCowStartIdx]!.frequency.events[0]!.value;
      expect(highCowFreq).toBeGreaterThan(lowCowFreq * 1.4);

      // Verify v1.0 SFX per-ID cooldowns work cleanly
      mockCtx.currentTime = 80.0;
      expect(synth.play('mayor_level_up', 1, 0)).toBe(true);
      mockCtx.currentTime += (MIN_COOLDOWN_MS.mayor_level_up - 20) / 1000;
      expect(synth.play('mayor_level_up', 1, 0)).toBe(false);
      mockCtx.currentTime += 0.05;
      expect(synth.play('mayor_level_up', 1, 0)).toBe(true);

      mockCtx.currentTime = 100.0;
      expect(synth.play('ui_tap')).toBe(true);
      mockCtx.currentTime += (MIN_COOLDOWN_MS.ui_tap - 5) / 1000;
      expect(synth.play('ui_tap')).toBe(false);
      mockCtx.currentTime += 0.02;
      expect(synth.play('ui_tap')).toBe(true);

      mockCtx.currentTime = 200.0;
      expect(MAX_WORLD_FOLEY_PER_SEC).toBe(3);
      expect(synth.play('work_wood', 0.8, -0.2)).toBe(true);
      mockCtx.currentTime += 0.1;
      expect(synth.play('work_stone', 0.8, 0.1)).toBe(true);
      mockCtx.currentTime += 0.1;
      expect(synth.play('work_wheat', 0.8, 0.3)).toBe(true);
      mockCtx.currentTime += 0.1;
      expect(synth.play('work_wool', 0.8, -0.3)).toBe(false);
      expect(synth.play('work_water', 0.8, 0.0)).toBe(false);
      expect(synth.play('ui_select')).toBe(true);

      mockCtx.currentTime = 201.05;
      expect(synth.play('work_wool', 0.8, -0.1)).toBe(true);
    });

    it('PastoralMusicEngine initializes wooden-room delay safely with or without createDelay, uses <= 1600 Hz lowpass & 60/50 BPM, and enforces 3-5 bar rests', () => {
      // 1. Without createDelay (headless fallback)
      const basicCtx = new MockAudioContext();
      basicCtx.state = 'running';
      const basicBus = basicCtx.createGain();
      const basicBuffers = createSharedNoiseBuffers(basicCtx as unknown as AudioContext);
      const basicMusic = new PastoralMusicEngine(
        basicCtx as unknown as AudioContext,
        basicBus as unknown as AudioNode,
        basicBuffers,
      );
      expect(basicMusic.hasRoomDelay).toBe(false);
      expect(DAY_TEMPO_BPM).toBe(60);
      expect(NIGHT_TEMPO_BPM).toBe(50);
      expect(MIN_PHRASE_REST_BARS).toBe(3);
      expect(MAX_PHRASE_REST_BARS).toBe(5);

      basicMusic.update(0.1, 'DAY', false);
      expect(basicMusic.scheduledNotes).toBe(0);

      // 2. With createDelay -> constructs 190ms & 310ms warm low-passed room delay send (~0.14 wet)
      const delayCtx = new MockDelayCapableAudioContext();
      delayCtx.state = 'running';
      const delayBus = delayCtx.createGain();
      const delayBuffers = createSharedNoiseBuffers(delayCtx as unknown as AudioContext);
      const music = new PastoralMusicEngine(
        delayCtx as unknown as AudioContext,
        delayBus as unknown as AudioNode,
        delayBuffers,
      );
      expect(music.hasRoomDelay).toBe(true);
      expect(delayCtx.createdDelays.length).toBe(2);
      expect(delayCtx.createdDelays[0]?.delayTime.value).toBeCloseTo(ROOM_DELAY_TAP1_SEC, 3);
      expect(delayCtx.createdDelays[1]?.delayTime.value).toBeCloseTo(ROOM_DELAY_TAP2_SEC, 3);
      const wetGainNode = delayCtx.createdGains.find(
        (g) => Math.abs(g.gain.value - ROOM_DELAY_WET_GAIN) < 0.001,
      );
      expect(wetGainNode).toBeDefined();

      for (let step = 0; step < 50; step += 1) {
        music.update(0.1, 'DAY', true);
        delayCtx.currentTime += 0.1;
      }
      const notesAfterDay = music.scheduledNotes;
      expect(notesAfterDay).toBeGreaterThan(6);
      expect(music.currentMood).toBe('SUNLIT_DAY');

      // Every music lowpass filter stays warm (<= 1600 Hz initial cutoff)
      const lpFilters = delayCtx.createdFilters.filter((f) => f.type === 'lowpass');
      for (const lp of lpFilters) {
        const firstSet = lp.frequency.events.find((ev) => ev.kind === 'set');
        if (firstSet) {
          expect(firstSet.value).toBeLessThanOrEqual(1600);
        }
      }

      // Verify 3-5 bar breathing silence occurs (at 60 BPM, 3 bars = 12.0s => >= 60 steps of 0.2s)
      let silentSteps = 0;
      let maxSilentSteps = 0;
      for (let step = 0; step < 260; step += 1) {
        const before = music.scheduledNotes;
        music.update(0.2, 'DAY', true);
        delayCtx.currentTime += 0.2;
        if (music.scheduledNotes === before) {
          silentSteps += 1;
          if (silentSteps > maxSilentSteps) maxSilentSteps = silentSteps;
        } else {
          silentSteps = 0;
        }
      }
      // 3..5 bars at 60 BPM is 12..20s -> 60..100 steps of 0.2s
      expect(maxSilentSteps).toBeGreaterThanOrEqual(55);

      // Re-enable at NIGHT -> switches to LANTERN_NIGHT (D Dorian at 50 BPM)
      for (let step = 0; step < 100; step += 1) {
        music.update(0.2, 'NIGHT', true);
        delayCtx.currentTime += 0.2;
      }
      expect(music.currentMood).toBe('LANTERN_NIGHT');

      // Turn off -> ceases scheduling immediately
      const beforeOff = music.scheduledNotes;
      for (let step = 0; step < 25; step += 1) {
        music.update(0.1, 'NIGHT', false);
        delayCtx.currentTime += 0.1;
      }
      expect(music.scheduledNotes).toBe(beforeOff);

      music.dispose();
      basicMusic.dispose();
      expect(delayCtx.createdDelays[0]?.disconnected).toBe(true);
    });

    it('suspends AudioContext when page becomes hidden and resumes smoothly when visible', () => {
      const mockCtx = new MockAudioContext();
      const target = new MockEventTarget();
      const mockDoc = Object.assign(new MockEventTarget(), {
        visibilityState: 'visible' as DocumentVisibilityState,
      });

      const prevDocument = globalThis.document;
      Object.defineProperty(globalThis, 'document', {
        value: mockDoc,
        configurable: true,
        writable: true,
      });

      try {
        const manager = new SoundscapeManager(
          { soundVolume: 80, musicVolume: 60, soundEnabled: true, musicEnabled: true },
          { audioContextFactory: () => mockCtx as unknown as AudioContext },
        );
        manager.attachGestureUnlock(target);
        target.dispatchEvent(new Event('pointerdown'));
        expect(manager.isUnlocked).toBe(true);
        expect(mockCtx.state).toBe('running');

        mockDoc.visibilityState = 'hidden';
        mockDoc.dispatchEvent(new Event('visibilitychange'));
        expect(mockCtx.suspendCalls).toBe(1);
        expect(mockCtx.state).toBe('suspended');

        const oscBefore = mockCtx.createdOscillators.length;
        manager.playSfx('ui_tap');
        expect(mockCtx.createdOscillators.length).toBe(oscBefore);

        mockDoc.visibilityState = 'visible';
        mockDoc.dispatchEvent(new Event('visibilitychange'));
        expect(mockCtx.resumeCalls).toBe(2);
        expect(mockCtx.state).toBe('running');

        mockCtx.currentTime += 0.5;
        manager.playSfx('ui_tap');
        expect(mockCtx.createdOscillators.length).toBeGreaterThan(oscBefore);

        manager.dispose();
        expect(mockDoc.listenerCount('visibilitychange')).toBe(0);
      } finally {
        Object.defineProperty(globalThis, 'document', {
          value: prevDocument,
          configurable: true,
          writable: true,
        });
      }
    });

    it('AmbientNatureEngine runs 4-biome beds, songbirds, pink-noise pond ripples (zero water sine blips), and night crickets cleanly', () => {
      const mockCtx = new MockAudioContext();
      mockCtx.state = 'running';
      const ambBus = mockCtx.createGain();
      const buffers = createSharedNoiseBuffers(mockCtx as unknown as AudioContext);
      const ambient = new AmbientNatureEngine(
        mockCtx as unknown as AudioContext,
        ambBus as unknown as AudioNode,
        buffers,
      );

      // Update with ponds at NIGHT so neither birds nor crickets fire except crickets,
      // verifying pond ripples create zero sine water-blip oscillators
      ambient.setSpatialContext({
        seaSurf: 0.9,
        canyonBreeze: 0.0,
        forestDepth: 0.0,
        pondProximity: 0.95,
      });

      // Advance ~10s at DAWN with ponds -> continuous beds + birds + pink-noise pond ripples
      for (let i = 0; i < 50; i += 1) {
        ambient.update(0.2, 'DAWN', 0.85, true, true);
        mockCtx.currentTime += 0.2;
      }
      const dawnOscs = mockCtx.createdOscillators.length;
      const dawnSources = mockCtx.createdBufferSources.length;
      expect(dawnOscs).toBeGreaterThan(3);
      // 5 continuous beds (breeze, hearth, surf, canyon, forest) + pond ripple pink-noise bursts
      expect(dawnSources).toBeGreaterThanOrEqual(7);

      // Verify pond ripple filters stay within 350-900 Hz bandpass
      const pondFilters = mockCtx.createdFilters.filter(
        (f) =>
          f.type === 'bandpass' &&
          f.frequency.events.some((ev) => ev.kind === 'set' && ev.value >= 350 && ev.value <= 900) &&
          f.frequency.events.some((ev) => ev.kind === 'exp' && ev.value >= 350 && ev.value <= 550),
      );
      expect(pondFilters.length).toBeGreaterThan(0);

      // Advance ~16s of NIGHT -> triggers pastoral night crickets + hearth ember pops
      ambient.setSpatialContext({
        seaSurf: 0,
        canyonBreeze: 0.85,
        forestDepth: 0.7,
        pondProximity: 0,
      });
      for (let i = 0; i < 80; i += 1) {
        ambient.update(0.2, 'NIGHT', 0.7, false, true);
        mockCtx.currentTime += 0.2;
      }
      expect(mockCtx.createdOscillators.length).toBeGreaterThan(dawnOscs);
      expect(mockCtx.createdBuffers.length).toBe(2);

      ambient.dispose();
    });
  });
});
