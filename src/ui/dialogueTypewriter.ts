/**
 * Snappy left-to-right typewriter timing helper for villager dialogue bubbles.
 *
 * Keeps `typed + untyped === fullText` at every frame so inline CSS hiding of
 * `.vdlg-untyped` (`color: transparent`) prevents word-wrap snapping and bubble
 * resize jitter while letters type out cleanly left-to-right.
 */

export const DIALOGUE_BASE_CHARS_PER_SEC = 32;
export const DIALOGUE_MINOR_PAUSE_SEC = 0.065;
export const DIALOGUE_MAJOR_PAUSE_SEC = 0.14;
export const DIALOGUE_MAX_REVEAL_SEC = 2.0;

export interface DialogueTypewriterState {
  readonly key: string;
  readonly fullText: string;
  readonly chars: readonly string[];
  readonly revealTimes: readonly number[];
  elapsedSec: number;
  revealedCount: number;
  typed: string;
  untyped: string;
  done: boolean;
}

const MINOR_PUNCT = new Set([',', ';', ':']);
const MAJOR_PUNCT = new Set(['.', '!', '?', '—', '…']);

/**
 * Builds monotonic reveal timestamps (seconds) for each character in `chars`.
 * Index 0 is always `0` (first character appears immediately on pop-in) and total
 * reveal duration is capped at `DIALOGUE_MAX_REVEAL_SEC` so long lines stay snappy.
 */
export function buildDialogueRevealTimes(chars: readonly string[]): number[] {
  const n = chars.length;
  if (n === 0) return [];
  const baseStep = 1 / DIALOGUE_BASE_CHARS_PER_SEC;
  const times = new Array<number>(n);
  times[0] = 0;

  let t = 0;
  for (let i = 1; i < n; i += 1) {
    const prev = chars[i - 1]!;
    t += baseStep;
    if (MAJOR_PUNCT.has(prev)) {
      t += DIALOGUE_MAJOR_PAUSE_SEC;
    } else if (MINOR_PUNCT.has(prev)) {
      t += DIALOGUE_MINOR_PAUSE_SEC;
    }
    times[i] = t;
  }

  const total = times[n - 1]!;
  if (total > DIALOGUE_MAX_REVEAL_SEC && total > 0) {
    const scale = DIALOGUE_MAX_REVEAL_SEC / total;
    for (let i = 1; i < n; i += 1) {
      times[i] = times[i]! * scale;
    }
  }
  return times;
}

export function createDialogueTypewriter(
  key: string,
  fullText: string,
  instant = false,
): DialogueTypewriterState {
  const chars = Array.from(fullText);
  const revealTimes = buildDialogueRevealTimes(chars);
  const initialCount = instant || chars.length === 0 ? chars.length : 1;
  return {
    key,
    fullText,
    chars,
    revealTimes,
    elapsedSec: 0,
    revealedCount: initialCount,
    typed: chars.slice(0, initialCount).join(''),
    untyped: chars.slice(initialCount).join(''),
    done: initialCount >= chars.length,
  };
}

export function stepDialogueTypewriter(
  tw: DialogueTypewriterState,
  dtSeconds: number,
  instant = false,
): void {
  if (tw.done) return;
  const n = tw.chars.length;
  if (instant || n === 0) {
    tw.revealedCount = n;
    tw.typed = tw.fullText;
    tw.untyped = '';
    tw.done = true;
    return;
  }

  const safeDt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? Math.min(dtSeconds, 0.25) : 0;
  tw.elapsedSec += safeDt;

  let nextCount = tw.revealedCount;
  while (nextCount < n && tw.revealTimes[nextCount]! <= tw.elapsedSec) {
    nextCount += 1;
  }

  if (nextCount !== tw.revealedCount) {
    tw.revealedCount = nextCount;
    tw.typed = tw.chars.slice(0, nextCount).join('');
    tw.untyped = tw.chars.slice(nextCount).join('');
    tw.done = nextCount >= n;
  }
}
