import { describe, expect, it } from 'vitest';
import {
  DIALOGUE_MAX_REVEAL_SEC,
  buildDialogueRevealTimes,
  createDialogueTypewriter,
  stepDialogueTypewriter,
} from '../../src/ui/dialogueTypewriter';

describe('Villager Dialogue Typewriter (Readable Left-to-Right Reveal)', () => {
  it('reveals characters monotonically one by one left-to-right at a comfortable reading pace while preserving fullText layout', () => {
    const line = 'Fresh bread coming right up!';
    const tw = createDialogueTypewriter('v1|0', line);

    // Starts immediately with 1st character visible so the bubble never flashes blank
    expect(tw.revealedCount).toBe(1);
    expect(tw.typed).toBe('F');
    expect(tw.typed + tw.untyped).toBe(line);
    expect(tw.done).toBe(false);

    // At 0.35s, a ~28-char line should still be typing (not rushed!)
    stepDialogueTypewriter(tw, 0.2);
    stepDialogueTypewriter(tw, 0.15);
    expect(tw.done).toBe(false);
    expect(tw.revealedCount).toBeGreaterThan(1);
    expect(tw.revealedCount).toBeLessThan(line.length);

    let prevCount = tw.revealedCount;
    for (let i = 0; i < 60; i += 1) {
      stepDialogueTypewriter(tw, 1 / 60);
      expect(tw.revealedCount).toBeGreaterThanOrEqual(prevCount);
      expect(tw.typed + tw.untyped).toBe(line);
      prevCount = tw.revealedCount;
    }

    expect(tw.done).toBe(true);
    expect(tw.typed).toBe(line);
    expect(tw.untyped).toBe('');
  });

  it('caps long sentences to DIALOGUE_MAX_REVEAL_SEC and handles Unicode punctuation cleanly', () => {
    const longLine =
      'Firing the hearth at full tilt — hot Pantry Rations coming right up, Mayor!';
    const chars = Array.from(longLine);
    const times = buildDialogueRevealTimes(chars);

    expect(times[0]).toBe(0);
    expect(times[times.length - 1]!).toBeLessThanOrEqual(DIALOGUE_MAX_REVEAL_SEC + 1e-6);

    const tw = createDialogueTypewriter('v2|1', longLine);
    for (let i = 0; i < 9; i += 1) {
      stepDialogueTypewriter(tw, 0.25);
    }

    expect(tw.done).toBe(true);
    expect(tw.typed).toBe(longLine);
    expect(tw.untyped).toBe('');
  });

  it('reveals immediately when reduced-motion instant mode is active', () => {
    const line = 'Lovely breeze over the meadow today!';
    const tw = createDialogueTypewriter('v3|0', line, true);
    expect(tw.done).toBe(true);
    expect(tw.typed).toBe(line);
    expect(tw.untyped).toBe('');
  });
});
