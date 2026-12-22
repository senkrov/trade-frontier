import {
  DAWN_TRANSITION_SECONDS,
  DAY_DURATION_SECONDS,
  DUSK_TRANSITION_SECONDS,
  FULL_DAY_NIGHT_CYCLE_SECONDS,
} from './constants';
import type { DayPhase, WorldClockSnapshot } from './types';

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Normalizes any elapsed seconds value into `[0, FULL_DAY_NIGHT_CYCLE_SECONDS)`.
 */
export function normalizeCycleSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;
  const mod = seconds % FULL_DAY_NIGHT_CYCLE_SECONDS;
  return mod < 0 ? mod + FULL_DAY_NIGHT_CYCLE_SECONDS : mod;
}

/**
 * Advances `(worldClockSeconds, dayNumber)` by `deltaSeconds` across the continuous 45-minute cycle.
 */
export function advanceWorldClock(
  currentCycleSeconds: number,
  currentDayNumber: number,
  deltaSeconds: number,
): { readonly worldClockSeconds: number; readonly dayNumber: number } {
  const safeDelta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
  const baseSeconds = normalizeCycleSeconds(currentCycleSeconds);
  const total = baseSeconds + safeDelta;
  const completedCycles = Math.floor(total / FULL_DAY_NIGHT_CYCLE_SECONDS);
  const worldClockSeconds = total - completedCycles * FULL_DAY_NIGHT_CYCLE_SECONDS;
  return {
    worldClockSeconds,
    dayNumber: Math.max(1, Math.floor(currentDayNumber)) + completedCycles,
  };
}

/**
 * Evaluates the continuous 45-minute Day/Night world clock (30m day / 15m night):
 * - `[0, 120s)`: DAWN — smooth sunrise transition (`daylight 0 -> 1`, lanterns dim `1 -> 0`)
 * - `[120s, 1680s)`: DAY — full daylight (`daylight = 1`, artificial lights off)
 * - `[1680s, 1800s)`: DUSK — smooth sunset transition (`daylight 1 -> 0`, windows/lanterns ignite `0 -> 1`)
 * - `[1800s, 2700s)`: NIGHT — 15 full minutes of night (`daylight = 0`, artificial lights at `1`)
 */
export function evaluateWorldClock(
  cycleSecondsInput: number,
  dayNumber = 1,
): WorldClockSnapshot {
  const cycleSeconds = normalizeCycleSeconds(cycleSecondsInput);
  const normalizedTimeOfDay = cycleSeconds / FULL_DAY_NIGHT_CYCLE_SECONDS;
  const duskStart = DAY_DURATION_SECONDS - DUSK_TRANSITION_SECONDS;

  let phase: DayPhase;
  let daylightFactor: number;
  let twilightWarmth: number;

  if (cycleSeconds < DAWN_TRANSITION_SECONDS) {
    phase = 'DAWN';
    daylightFactor = smoothstep(0, DAWN_TRANSITION_SECONDS, cycleSeconds);
    const t = cycleSeconds / DAWN_TRANSITION_SECONDS;
    twilightWarmth = Math.sin(t * Math.PI);
  } else if (cycleSeconds < duskStart) {
    phase = 'DAY';
    daylightFactor = 1;
    twilightWarmth = 0;
  } else if (cycleSeconds < DAY_DURATION_SECONDS) {
    phase = 'DUSK';
    daylightFactor = 1 - smoothstep(duskStart, DAY_DURATION_SECONDS, cycleSeconds);
    const t = (cycleSeconds - duskStart) / DUSK_TRANSITION_SECONDS;
    twilightWarmth = Math.sin(t * Math.PI);
  } else {
    phase = 'NIGHT';
    daylightFactor = 0;
    twilightWarmth = 0;
  }

  const artificialLightFactor = clamp01(1 - daylightFactor);

  return {
    cycleSeconds,
    dayNumber: Math.max(1, Math.floor(dayNumber)),
    normalizedTimeOfDay,
    phase,
    isNight: cycleSeconds >= DAY_DURATION_SECONDS,
    daylightFactor,
    artificialLightFactor,
    twilightWarmth: clamp01(twilightWarmth),
  };
}
