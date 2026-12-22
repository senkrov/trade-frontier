import { TRADE_FRONTIER_VERSION } from '../core';
import type { GraphicsQualitySetting } from '../render/qualityController';

export const APP_VERSION = TRADE_FRONTIER_VERSION;

export const VOLUME_STEPS = [0, 20, 40, 60, 80, 100] as const;
export type VolumeStep = (typeof VOLUME_STEPS)[number];

export const DEFAULT_SOUND_VOLUME: VolumeStep = 80;
export const DEFAULT_MUSIC_VOLUME: VolumeStep = 60;

/**
 * Persisted player preferences (graphics quality, stepped 0..100% audio volumes, opt-in reminders).
 */
export interface UserSettings {
  readonly graphicsQuality: GraphicsQualitySetting;
  readonly soundVolume: number;
  readonly musicVolume: number;
  readonly soundEnabled: boolean;
  readonly musicEnabled: boolean;
  readonly notificationsEnabled: boolean;
}

const SETTINGS_STORAGE_KEY = 'trade_frontier_settings_v3';

const DEFAULT_SETTINGS: UserSettings = {
  graphicsQuality: 'auto',
  soundVolume: DEFAULT_SOUND_VOLUME,
  musicVolume: DEFAULT_MUSIC_VOLUME,
  soundEnabled: true,
  musicEnabled: true,
  notificationsEnabled: false,
};

function parseGraphicsQuality(raw: unknown): GraphicsQualitySetting {
  if (raw === 'auto' || raw === 'eco' || raw === 'hd') return raw;
  return DEFAULT_SETTINGS.graphicsQuality;
}

/**
 * Snaps an arbitrary numeric volume to the nearest step in `VOLUME_STEPS`.
 */
export function snapVolumeToStep(value: number): VolumeStep {
  if (!Number.isFinite(value)) return DEFAULT_SOUND_VOLUME;
  const clamped = Math.max(0, Math.min(100, value));
  let best: VolumeStep = VOLUME_STEPS[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const step of VOLUME_STEPS) {
    const dist = Math.abs(step - clamped);
    if (dist < bestDist) {
      bestDist = dist;
      best = step;
    }
  }
  return best;
}

/**
 * Steps a volume up (`+1`) or down (`-1`) cleanly through `VOLUME_STEPS` (`0, 20, 40, 60, 80, 100`).
 */
export function stepVolume(current: number, delta: -1 | 1): number {
  const snapped = snapVolumeToStep(current);
  const idx = VOLUME_STEPS.indexOf(snapped);
  const nextIdx = Math.max(0, Math.min(VOLUME_STEPS.length - 1, idx + delta));
  return VOLUME_STEPS[nextIdx] ?? snapped;
}

function resolveVolume(
  rawVolume: unknown,
  rawEnabled: unknown,
  defaultVolume: VolumeStep,
): VolumeStep {
  if (typeof rawVolume === 'number' && Number.isFinite(rawVolume)) {
    return snapVolumeToStep(rawVolume);
  }
  if (typeof rawEnabled === 'boolean') {
    return rawEnabled ? defaultVolume : 0;
  }
  return defaultVolume;
}

export function loadUserSettings(): UserSettings {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const soundVolume = resolveVolume(
      parsed.soundVolume,
      parsed.soundEnabled,
      DEFAULT_SOUND_VOLUME,
    );
    const musicVolume = resolveVolume(
      parsed.musicVolume,
      parsed.musicEnabled,
      DEFAULT_MUSIC_VOLUME,
    );
    return {
      graphicsQuality: parseGraphicsQuality(parsed.graphicsQuality),
      soundVolume,
      musicVolume,
      soundEnabled: soundVolume > 0,
      musicEnabled: musicVolume > 0,
      notificationsEnabled: parsed.notificationsEnabled === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveUserSettings(settings: UserSettings): void {
  try {
    const soundVolume = resolveVolume(
      settings.soundVolume,
      settings.soundEnabled,
      DEFAULT_SOUND_VOLUME,
    );
    const musicVolume = resolveVolume(
      settings.musicVolume,
      settings.musicEnabled,
      DEFAULT_MUSIC_VOLUME,
    );
    const normalized: UserSettings = {
      graphicsQuality: parseGraphicsQuality(settings.graphicsQuality),
      soundVolume,
      musicVolume,
      soundEnabled: soundVolume > 0,
      musicEnabled: musicVolume > 0,
      notificationsEnabled: settings.notificationsEnabled === true,
    };
    globalThis.localStorage?.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify(normalized),
    );
  } catch {
    // Ignore storage privacy restrictions gracefully
  }
}
