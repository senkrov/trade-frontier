import {
  attachOptionalPanner,
  createSeededRandom,
  createSharedNoiseBuffers,
  type SharedNoiseBuffers,
} from './sfxSynth';

export type WorldAtmospherePhase = 'DAWN' | 'DAY' | 'DUSK' | 'NIGHT';

export type PastoralMood = 'SUNLIT_DAY' | 'LANTERN_NIGHT';

const EPSILON_GAIN = 0.0001;
const MAX_VOICE_CUTOFF_HZ = 1600;

export const DAY_TEMPO_BPM = 60;
export const NIGHT_TEMPO_BPM = 50;
export const MIN_PHRASE_REST_BARS = 3;
export const MAX_PHRASE_REST_BARS = 5;
export const ROOM_DELAY_TAP1_SEC = 0.19;
export const ROOM_DELAY_TAP2_SEC = 0.31;
export const ROOM_DELAY_WET_GAIN = 0.14;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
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

interface ChordBar {
  /** Voicing MIDI notes from lowest bass to highest top string (length >= 4). */
  readonly notes: readonly number[];
  /** Warm lyrical melody tone (MIDI) suitable for wooden flute / felt celeste on this bar. */
  readonly melodyOptions: readonly number[];
}

// Sunlit Day / Dawn (D Major pastoral, ~60 BPM)
const DAY_PROGRESSIONS: readonly (readonly ChordBar[])[] = [
  // Dmaj7 -> A/C# -> Bm7 -> Gmaj7
  [
    { notes: [50, 57, 62, 66, 69, 73], melodyOptions: [74, 78, 81] },
    { notes: [49, 57, 64, 69, 73], melodyOptions: [76, 81, 73] },
    { notes: [47, 54, 59, 62, 69], melodyOptions: [74, 78, 76] },
    { notes: [43, 50, 55, 59, 66], melodyOptions: [74, 71, 78] },
  ],
  // Gmaj7 -> D/F# -> Em7 -> Asus4
  [
    { notes: [43, 50, 59, 66, 71], melodyOptions: [78, 76, 74] },
    { notes: [42, 50, 57, 62, 66], melodyOptions: [74, 81, 78] },
    { notes: [40, 47, 55, 62, 64], melodyOptions: [76, 74, 71] },
    { notes: [45, 52, 57, 62, 64], melodyOptions: [76, 73, 74] },
  ],
  // Dadd9 -> Gmaj7 -> Bm7 -> A6
  [
    { notes: [50, 57, 64, 66, 69], melodyOptions: [78, 81, 76] },
    { notes: [43, 50, 59, 66, 69], melodyOptions: [74, 78, 81] },
    { notes: [47, 54, 62, 66, 69], melodyOptions: [81, 78, 74] },
    { notes: [45, 52, 61, 66, 69], melodyOptions: [76, 74, 73] },
  ],
];

// Lantern Dusk / Starry Night (D Dorian / A Minor hearthside lullaby, ~50 BPM)
const NIGHT_PROGRESSIONS: readonly (readonly ChordBar[])[] = [
  // Dm9 -> Cmaj7 -> Bbmaj7 -> Asus4
  [
    { notes: [50, 57, 64, 65, 72], melodyOptions: [74, 77, 79] },
    { notes: [48, 55, 59, 64, 67], melodyOptions: [76, 79, 72] },
    { notes: [46, 53, 57, 62, 65], melodyOptions: [74, 77, 72] },
    { notes: [45, 52, 57, 62, 64], melodyOptions: [76, 74, 69] },
  ],
  // Am7 -> Fmaj7 -> Dm9 -> Em7
  [
    { notes: [45, 52, 55, 60, 64], melodyOptions: [76, 72, 79] },
    { notes: [41, 48, 52, 57, 60], melodyOptions: [72, 76, 74] },
    { notes: [50, 57, 64, 65, 69], melodyOptions: [77, 76, 74] },
    { notes: [40, 47, 55, 62, 64], melodyOptions: [74, 71, 76] },
  ],
];

// Eighth-note fingerpicking patterns referencing indices into a ChordBar's `notes` array (`-1` = rest)
const DAY_ARP_PATTERNS: readonly (readonly number[])[] = [
  [0, 1, 2, 3, 2, 4, 3, -1],
  [0, 2, 1, 3, 4, 2, 3, 1],
  [0, 1, 3, 2, 4, 3, 2, -1],
];

const NIGHT_ARP_PATTERNS: readonly (readonly number[])[] = [
  [0, -1, 1, -1, 2, -1, 3, -1],
  [0, -1, 2, 1, -1, 3, -1, 2],
];

const LOOKAHEAD_SECONDS = 0.24;
const STEPS_PER_BAR = 8; // Eighth notes in 4/4
const PHRASE_BARS = 4;
const PHRASE_STEPS = PHRASE_BARS * STEPS_PER_BAR;

function moodForPhase(phase: WorldAtmospherePhase): PastoralMood {
  return phase === 'DAWN' || phase === 'DAY' ? 'SUNLIT_DAY' : 'LANTERN_NIGHT';
}

/**
 * Generative acoustic pastoral soundtrack routed into `musicBus`.
 * Synthesizes warm low-passed felt-harp (`<= 1600 Hz`), breathy wooden flute swells,
 * and soft storybook highlights across two phase-adaptive moods (`D Major` at 60 BPM day &
 * `D Dorian` at 50 BPM dusk/night) with a subtle wooden-room feedback delay send and
 * 3-5 bar breathing silences between phrases.
 */
export class PastoralMusicEngine {
  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;
  private readonly voiceBus: AudioNode;
  private readonly buffers: SharedNoiseBuffers;
  private readonly rand: () => number;

  private readonly activeSources = new Set<AudioScheduledSourceNode>();
  private readonly ownedNodes: AudioNode[] = [];
  private _hasRoomDelay = false;

  private mood: PastoralMood = 'SUNLIT_DAY';
  private progressionIdx = 0;
  private arpPatternIdx = 0;
  private stepInPhrase = 0;
  private restStepsRemaining = 0;
  private nextStepTime: number | null = null;
  private _scheduledNotes = 0;
  private disposed = false;

  constructor(
    ctx: AudioContext,
    destination: AudioNode,
    sharedBuffers?: SharedNoiseBuffers,
  ) {
    this.ctx = ctx;
    this.destination = destination;
    this.buffers = sharedBuffers ?? createSharedNoiseBuffers(ctx);
    this.rand = createSeededRandom(0x5446_4d55); // "TFMU"

    const now = Math.max(0, Number.isFinite(ctx.currentTime) ? ctx.currentTime : 0);
    const mixBus = ctx.createGain();
    mixBus.gain.setValueAtTime(1.0, now);
    mixBus.connect(destination);
    this.ownedNodes.push(mixBus);
    this.voiceBus = mixBus;

    this.initWoodenRoomDelay(mixBus, now);
  }

  public get currentMood(): PastoralMood {
    return this.mood;
  }

  public get scheduledNotes(): number {
    return this._scheduledNotes;
  }

  public get hasRoomDelay(): boolean {
    return this._hasRoomDelay;
  }

  public get isResting(): boolean {
    return this.restStepsRemaining > 0;
  }

  private initWoodenRoomDelay(inputNode: AudioNode, now: number): void {
    if (typeof this.ctx.createDelay !== 'function') {
      this._hasRoomDelay = false;
      return;
    }

    try {
      const tap1 = this.ctx.createDelay(1.0);
      tap1.delayTime.setValueAtTime(ROOM_DELAY_TAP1_SEC, now);

      const tap2 = this.ctx.createDelay(1.0);
      tap2.delayTime.setValueAtTime(ROOM_DELAY_TAP2_SEC, now);

      const damp1 = this.ctx.createBiquadFilter();
      damp1.type = 'lowpass';
      damp1.frequency.setValueAtTime(1180, now);
      damp1.Q.setValueAtTime(0.6, now);

      const damp2 = this.ctx.createBiquadFilter();
      damp2.type = 'lowpass';
      damp2.frequency.setValueAtTime(960, now);
      damp2.Q.setValueAtTime(0.6, now);

      const feedbackGain = this.ctx.createGain();
      feedbackGain.gain.setValueAtTime(0.22, now);

      const wetGain = this.ctx.createGain();
      wetGain.gain.setValueAtTime(ROOM_DELAY_WET_GAIN, now);

      inputNode.connect(tap1);
      inputNode.connect(tap2);

      tap1.connect(damp1);
      damp1.connect(wetGain);

      tap2.connect(damp2);
      damp2.connect(wetGain);
      damp2.connect(feedbackGain);
      feedbackGain.connect(tap1);

      wetGain.connect(this.destination);

      this.ownedNodes.push(tap1, tap2, damp1, damp2, feedbackGain, wetGain);
      this._hasRoomDelay = true;
    } catch {
      this._hasRoomDelay = false;
    }
  }

  /**
   * Lookahead scheduler driven cleanly from the main loop.
   * Immediately stops scheduling new notes when `musicEnabled === false`.
   */
  public update(_dt: number, phase: WorldAtmospherePhase, musicEnabled: boolean): void {
    if (this.disposed) return;
    if (!musicEnabled) {
      this.nextStepTime = null;
      return;
    }

    const now = Math.max(0, Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0);

    // Initialize or resync after pause/backgrounding so we never burst catch-up notes
    if (this.nextStepTime === null) {
      this.mood = moodForPhase(phase);
      this.nextStepTime = now + 0.04;
    } else if (this.nextStepTime < now - 0.5) {
      this.nextStepTime = now + 0.08;
    }

    const horizon = now + LOOKAHEAD_SECONDS;
    let safetySteps = 0;

    while (this.nextStepTime < horizon && safetySteps < 16) {
      safetySteps += 1;
      this.scheduleCurrentStep(this.nextStepTime, phase);
      const bpm = this.mood === 'SUNLIT_DAY' ? DAY_TEMPO_BPM : NIGHT_TEMPO_BPM;
      const eighthSec = 60 / bpm / 2;
      this.nextStepTime += eighthSec;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.nextStepTime = null;

    for (const src of this.activeSources) {
      safeStop(src);
      safeDisconnect(src);
    }
    this.activeSources.clear();

    for (const node of this.ownedNodes) {
      safeDisconnect(node);
    }
    this.ownedNodes.length = 0;
  }

  private scheduleCurrentStep(stepTime: number, phase: WorldAtmospherePhase): void {
    // 1. Natural 3-5 bar breathing silence between 4-bar phrases
    if (this.restStepsRemaining > 0) {
      this.restStepsRemaining -= 1;
      if (this.restStepsRemaining === 0) {
        this.beginNextPhrase(phase);
      }
      return;
    }

    // 2. Smooth mood transitions happen only at phrase boundaries (`stepInPhrase === 0`)
    if (this.stepInPhrase === 0) {
      const desiredMood = moodForPhase(phase);
      if (desiredMood !== this.mood) {
        this.mood = desiredMood;
        this.progressionIdx = 0;
        this.arpPatternIdx = 0;
      }
    }

    const barIdx = Math.floor(this.stepInPhrase / STEPS_PER_BAR);
    const beatStep = this.stepInPhrase % STEPS_PER_BAR;

    const progressions =
      this.mood === 'SUNLIT_DAY' ? DAY_PROGRESSIONS : NIGHT_PROGRESSIONS;
    const progression = progressions[this.progressionIdx % progressions.length] ?? progressions[0];
    const bar = progression?.[barIdx];

    if (bar) {
      const arpPool = this.mood === 'SUNLIT_DAY' ? DAY_ARP_PATTERNS : NIGHT_ARP_PATTERNS;
      const arp = arpPool[this.arpPatternIdx % arpPool.length] ?? arpPool[0];
      const chordDegreeIdx = arp?.[beatStep] ?? -1;

      const humanTime = stepTime + (this.rand() * 2 - 1) * 0.01;
      const humanVel = 0.88 + this.rand() * 0.2;

      // Primary warm low-passed felt-harp voice
      if (chordDegreeIdx >= 0) {
        const clampedNoteIdx = Math.min(chordDegreeIdx, bar.notes.length - 1);
        const midi = bar.notes[clampedNoteIdx];
        if (midi !== undefined) {
          const isBass = chordDegreeIdx === 0;
          const vel = (isBass ? 0.105 : 0.08) * humanVel;
          const dur = this.mood === 'SUNLIT_DAY' ? (isBass ? 2.1 : 1.55) : isBass ? 2.6 : 2.05;
          const brightness = this.mood === 'SUNLIT_DAY' ? 1.0 : 0.72;
          const pan = clamp(((midi - 60) / 24) * 0.32 - 0.08, -0.32, 0.28);
          this.playFeltHarp(Math.max(0, humanTime), midi, vel, dur, brightness, pan);
        }
      }

      // Sparse lyrical Wooden Flute phrases (especially DAY/DAWN, occasional hushed DUSK)
      const isFluteSlot =
        (barIdx === 0 && beatStep === 2) ||
        (barIdx === 1 && beatStep === 4) ||
        (barIdx === 2 && beatStep === 0) ||
        (barIdx === 3 && beatStep === 2);

      if (isFluteSlot) {
        const fluteChance =
          phase === 'DAY' ? 0.56 : phase === 'DAWN' ? 0.46 : phase === 'DUSK' ? 0.32 : 0.14;
        if (this.rand() < fluteChance) {
          const melodyMidi = this.pickFrom(bar.melodyOptions);
          if (melodyMidi !== undefined) {
            const fluteVel = (this.mood === 'SUNLIT_DAY' ? 0.062 : 0.048) * humanVel;
            const fluteDur = this.mood === 'SUNLIT_DAY' ? 2.4 : 2.8;
            const pan = 0.1 + this.rand() * 0.16;
            this.playWoodenFlute(Math.max(0, humanTime + 0.02), melodyMidi, fluteVel, fluteDur, pan);
          }
        }
      }

      // Delicate warm felt celeste highlights (sparingly on NIGHT & DAWN, zero bright highs)
      const isCelesteSlot =
        (barIdx === 0 && beatStep === 6) ||
        (barIdx === 2 && beatStep === 4) ||
        (barIdx === 3 && beatStep === 6);

      if (isCelesteSlot && (phase === 'NIGHT' || phase === 'DUSK' || phase === 'DAWN')) {
        const celesteChance = phase === 'NIGHT' ? 0.58 : phase === 'DAWN' ? 0.4 : 0.32;
        if (this.rand() < celesteChance) {
          const baseMelody = this.pickFrom(bar.melodyOptions);
          if (baseMelody !== undefined) {
            const celesteVel = (phase === 'NIGHT' ? 0.048 : 0.04) * humanVel;
            const pan = -0.3 + this.rand() * 0.6;
            this.playSoftCeleste(Math.max(0, humanTime + 0.015), baseMelody, celesteVel, 2.2, pan);
          }
        }
      }
    }

    // Advance phrase cursor; enter peaceful 3-5 bar breathing rest at end of phrase
    this.stepInPhrase += 1;
    if (this.stepInPhrase >= PHRASE_STEPS) {
      this.stepInPhrase = 0;
      const restBars =
        MIN_PHRASE_REST_BARS +
        Math.floor(this.rand() * (MAX_PHRASE_REST_BARS - MIN_PHRASE_REST_BARS + 1));
      this.restStepsRemaining = restBars * STEPS_PER_BAR;
    }
  }

  private beginNextPhrase(phase: WorldAtmospherePhase): void {
    this.mood = moodForPhase(phase);
    const progressions =
      this.mood === 'SUNLIT_DAY' ? DAY_PROGRESSIONS : NIGHT_PROGRESSIONS;
    const arpPool = this.mood === 'SUNLIT_DAY' ? DAY_ARP_PATTERNS : NIGHT_ARP_PATTERNS;

    this.progressionIdx = (this.progressionIdx + 1 + (this.rand() < 0.35 ? 1 : 0)) % progressions.length;
    this.arpPatternIdx = Math.floor(this.rand() * arpPool.length);
    this.stepInPhrase = 0;
  }

  private pickFrom(list: readonly number[]): number | undefined {
    if (list.length === 0) return undefined;
    return list[Math.floor(this.rand() * list.length)];
  }

  private trackSource(src: AudioScheduledSourceNode, onFinish?: () => void): void {
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      safeDisconnect(src);
      onFinish?.();
    };
  }

  /**
   * Voice 1: Warm Low-Passed Felt Harp (`<= 1600 Hz` cutoff, soft `28-34ms` attack).
   * Zero sharp pluck clicks or piercing high harmonics.
   */
  private playFeltHarp(
    t0: number,
    midi: number,
    velocity: number,
    duration: number,
    brightness: number,
    pan: number,
  ): void {
    this._scheduledNotes += 1;
    const freq = midiToHz(midi);
    const tEnd = t0 + duration;
    const attackSec = 0.028 + this.rand() * 0.008; // 28-36ms soft felt attack

    const { input: panDest, disconnect: releasePan } = attachOptionalPanner(
      this.ctx,
      this.voiceBus,
      pan,
      t0,
    );

    const bodyFilter = this.ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.Q.setValueAtTime(0.85, t0);
    const startCutoff = clamp(1500 * brightness, 650, MAX_VOICE_CUTOFF_HZ);
    bodyFilter.frequency.setValueAtTime(startCutoff, t0);
    bodyFilter.frequency.exponentialRampToValueAtTime(360, t0 + 0.55);
    bodyFilter.connect(panDest);

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(EPSILON_GAIN, t0);
    voiceGain.gain.linearRampToValueAtTime(velocity, t0 + attackSec);
    voiceGain.gain.exponentialRampToValueAtTime(EPSILON_GAIN, tEnd);
    voiceGain.gain.linearRampToValueAtTime(0, tEnd + 0.01);
    voiceGain.connect(bodyFilter);

    // Warm fundamental + gentle 2nd harmonic
    const harmonics = [
      { mult: 1.0, relGain: 1.0, relDur: 1.0 },
      { mult: 2.0, relGain: 0.24, relDur: 0.52 },
    ] as const;

    harmonics.forEach((h, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * h.mult, t0);

      const hGain = this.ctx.createGain();
      const hEnd = t0 + duration * h.relDur;
      hGain.gain.setValueAtTime(h.relGain, t0);
      if (idx > 0) {
        hGain.gain.exponentialRampToValueAtTime(EPSILON_GAIN, hEnd);
      }

      osc.connect(hGain);
      hGain.connect(voiceGain);

      this.trackSource(osc, () => {
        safeDisconnect(hGain);
        if (idx === 0) {
          safeDisconnect(voiceGain);
          safeDisconnect(bodyFilter);
          releasePan();
        }
      });

      osc.start(t0);
      osc.stop(hEnd + 0.02);
    });

    // Soft felt finger warmth puff (strictly low-passed <= 1200 Hz)
    const feltSrc = this.ctx.createBufferSource();
    feltSrc.buffer = this.buffers.pinkNoise;

    const feltFilter = this.ctx.createBiquadFilter();
    feltFilter.type = 'lowpass';
    feltFilter.frequency.setValueAtTime(clamp(1120 * brightness, 500, 1200), t0);
    feltFilter.Q.setValueAtTime(0.8, t0);

    const feltGain = this.ctx.createGain();
    feltGain.gain.setValueAtTime(EPSILON_GAIN, t0);
    feltGain.gain.linearRampToValueAtTime(velocity * 0.14, t0 + 0.026);
    feltGain.gain.exponentialRampToValueAtTime(EPSILON_GAIN, t0 + 0.058);
    feltGain.gain.linearRampToValueAtTime(0, t0 + 0.064);

    feltSrc.connect(feltFilter);
    feltFilter.connect(feltGain);
    feltGain.connect(bodyFilter);

    this.trackSource(feltSrc, () => {
      safeDisconnect(feltFilter);
      safeDisconnect(feltGain);
    });

    const offset = this.rand() * Math.max(0.01, this.buffers.pinkNoise.duration - 0.12);
    feltSrc.start(t0, offset, 0.07);
  }

  /**
   * Voice 2: Warm Low-Passed Wooden Flute (`<= 1500 Hz` cutoff, gentle `0.45s` breath swell).
   */
  private playWoodenFlute(
    t0: number,
    midi: number,
    velocity: number,
    sustainDuration: number,
    pan: number,
  ): void {
    this._scheduledNotes += 1;
    const freq = midiToHz(midi);
    const attack = 0.45;
    const release = 1.5;
    const holdEnd = t0 + Math.max(attack + 0.18, sustainDuration);
    const tEnd = holdEnd + release;

    const { input: panDest, disconnect: releasePan } = attachOptionalPanner(
      this.ctx,
      this.voiceBus,
      pan,
      t0,
    );

    const warmFilter = this.ctx.createBiquadFilter();
    warmFilter.type = 'lowpass';
    warmFilter.frequency.setValueAtTime(
      this.mood === 'SUNLIT_DAY' ? 1480 : 1220,
      t0,
    );
    warmFilter.Q.setValueAtTime(0.65, t0);
    warmFilter.connect(panDest);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);

    const vibOsc = this.ctx.createOscillator();
    vibOsc.type = 'sine';
    vibOsc.frequency.setValueAtTime(4.3, t0);
    const vibGain = this.ctx.createGain();
    vibGain.gain.setValueAtTime(EPSILON_GAIN, t0);
    vibGain.gain.linearRampToValueAtTime(Math.min(2.6, freq * 0.004), t0 + attack + 0.32);
    vibOsc.connect(vibGain);
    vibGain.connect(osc.frequency);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(EPSILON_GAIN, t0);
    env.gain.linearRampToValueAtTime(velocity, t0 + attack);
    env.gain.setValueAtTime(velocity * 0.9, holdEnd);
    env.gain.exponentialRampToValueAtTime(EPSILON_GAIN, tEnd);
    env.gain.linearRampToValueAtTime(0, tEnd + 0.01);

    osc.connect(env);
    env.connect(warmFilter);

    // Subtle soft octave shimmer only when below 1500 Hz
    const overtone = this.ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2.0, t0);
    const overtoneGain = this.ctx.createGain();
    overtoneGain.gain.setValueAtTime(freq * 2 <= 1480 ? 0.05 : 0.015, t0);
    overtone.connect(overtoneGain);
    overtoneGain.connect(env);

    // Soft breath-noise halo (strictly <= 1450 Hz)
    const breathSrc = this.ctx.createBufferSource();
    breathSrc.buffer = this.buffers.pinkNoise;
    breathSrc.loop = true;

    const breathFilter = this.ctx.createBiquadFilter();
    breathFilter.type = 'bandpass';
    breathFilter.frequency.setValueAtTime(clamp(freq * 1.35, 620, 1450), t0);
    breathFilter.Q.setValueAtTime(3.0, t0);

    const breathGain = this.ctx.createGain();
    breathGain.gain.setValueAtTime(EPSILON_GAIN, t0);
    breathGain.gain.linearRampToValueAtTime(velocity * 0.13, t0 + attack);
    breathGain.gain.exponentialRampToValueAtTime(EPSILON_GAIN, tEnd);
    breathGain.gain.linearRampToValueAtTime(0, tEnd + 0.01);

    breathSrc.connect(breathFilter);
    breathFilter.connect(breathGain);
    breathGain.connect(warmFilter);

    this.trackSource(vibOsc, () => {
      safeDisconnect(vibGain);
    });
    this.trackSource(overtone, () => {
      safeDisconnect(overtoneGain);
    });
    this.trackSource(breathSrc, () => {
      safeDisconnect(breathFilter);
      safeDisconnect(breathGain);
    });
    this.trackSource(osc, () => {
      safeDisconnect(env);
      safeDisconnect(warmFilter);
      releasePan();
    });

    vibOsc.start(t0);
    overtone.start(t0);
    breathSrc.start(t0, this.rand() * 0.5);
    osc.start(t0);

    vibOsc.stop(tEnd + 0.02);
    overtone.stop(tEnd + 0.02);
    breathSrc.stop(tEnd + 0.02);
    osc.stop(tEnd + 0.02);
  }

  /**
   * Voice 3: Soft Felt Celeste (`<= 1560 Hz` cutoff, `34ms` attack).
   * Gentle warm night highlight without metallic high-frequency spikes.
   */
  private playSoftCeleste(
    t0: number,
    midi: number,
    velocity: number,
    duration: number,
    pan: number,
  ): void {
    this._scheduledNotes += 1;
    const freq = midiToHz(midi);
    const tEnd = t0 + duration;

    const { input: panDest, disconnect: releasePan } = attachOptionalPanner(
      this.ctx,
      this.voiceBus,
      pan,
      t0,
    );

    const silkFilter = this.ctx.createBiquadFilter();
    silkFilter.type = 'lowpass';
    silkFilter.frequency.setValueAtTime(1540, t0);
    silkFilter.Q.setValueAtTime(0.65, t0);
    silkFilter.connect(panDest);

    const fundOsc = this.ctx.createOscillator();
    fundOsc.type = 'sine';
    fundOsc.frequency.setValueAtTime(freq, t0);

    const fundGain = this.ctx.createGain();
    fundGain.gain.setValueAtTime(EPSILON_GAIN, t0);
    fundGain.gain.linearRampToValueAtTime(velocity, t0 + 0.034);
    fundGain.gain.exponentialRampToValueAtTime(EPSILON_GAIN, tEnd);
    fundGain.gain.linearRampToValueAtTime(0, tEnd + 0.008);

    fundOsc.connect(fundGain);
    fundGain.connect(silkFilter);

    const tineOsc = this.ctx.createOscillator();
    tineOsc.type = 'sine';
    tineOsc.frequency.setValueAtTime(freq * 2.0, t0);

    const tineEnd = t0 + Math.min(0.42, duration * 0.3);
    const tineGain = this.ctx.createGain();
    tineGain.gain.setValueAtTime(EPSILON_GAIN, t0);
    tineGain.gain.linearRampToValueAtTime(velocity * 0.14, t0 + 0.028);
    tineGain.gain.exponentialRampToValueAtTime(EPSILON_GAIN, tineEnd);
    tineGain.gain.linearRampToValueAtTime(0, tineEnd + 0.006);

    tineOsc.connect(tineGain);
    tineGain.connect(silkFilter);

    this.trackSource(tineOsc, () => {
      safeDisconnect(tineGain);
    });
    this.trackSource(fundOsc, () => {
      safeDisconnect(fundGain);
      safeDisconnect(silkFilter);
      releasePan();
    });

    tineOsc.start(t0);
    fundOsc.start(t0);
    tineOsc.stop(tineEnd + 0.015);
    fundOsc.stop(tEnd + 0.02);
  }
}
