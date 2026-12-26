import { describe, it, expect } from 'vitest';
import { clipStepOf, nextSnapPosition } from '../clips/step';
import { DEFAULT_CLIP_SHORTCUTS } from '../clips/shortcuts';
import type { ClipShortcutAction } from '../clips/shortcuts';

const lines =
  (...at: number[]) =>
  (position: number) =>
    at.reduce((best, line) =>
      Math.abs(line - position) < Math.abs(best - position) ? line : best
    );
const every = (spacing: number) => (position: number) => Math.round(position / spacing) * spacing;

describe('nextSnapPosition', () => {
  it('moves one pixel without snap, and not below 0', () => {
    expect(nextSnapPosition(100, 1, 4)).toBe(104);
    expect(nextSnapPosition(100, -1, 4)).toBe(96);
    expect(nextSnapPosition(3, -1, 4)).toBe(0);
  });

  it('goes to the next line, however far it is', () => {
    expect(nextSnapPosition(0, 1, 1, every(1000))).toBe(1000);
    expect(nextSnapPosition(1000, 1, 1, every(1000))).toBe(2000);
    expect(nextSnapPosition(1000, -1, 1, every(1000))).toBe(0);
  });

  it('from between two lines, goes to the one on that side', () => {
    expect(nextSnapPosition(1300, 1, 1, every(1000))).toBe(2000);
    expect(nextSnapPosition(1300, -1, 1, every(1000))).toBe(1000);
  });

  it('skips no line of an uneven grid', () => {
    const uneven = lines(0, 10, 13, 40, 41.5, 100);
    const visited = [0];
    for (let i = 0; i < 5; i++) visited.push(nextSnapPosition(visited[i], 1, 1, uneven));
    expect(visited).toEqual([0, 10, 13, 40, 41.5, 100]);
    const back = [100];
    for (let i = 0; i < 5; i++) back.push(nextSnapPosition(back[i], -1, 1, uneven));
    expect(back).toEqual([100, 41.5, 40, 13, 10, 0]);
  });

  it('takes a line less than half a pixel away as the place it is at', () => {
    // A snap that rounds to whole samples, and a clip between two of them.
    expect(nextSnapPosition(999.6, 1, 4, every(1000))).toBe(2000);
    expect(nextSnapPosition(1000.4, -1, 4, every(1000))).toBe(0);
    expect(nextSnapPosition(998, 1, 4, every(1000))).toBe(1000);
  });

  it('steps a grid finer than a pixel by about a pixel', () => {
    const next = nextSnapPosition(1000, 1, 8, every(3));
    expect(next - 1000).toBeGreaterThanOrEqual(4);
    expect(next - 1000).toBeLessThanOrEqual(12);
  });

  it('reaches the start of the timeline from less than half a pixel away', () => {
    expect(nextSnapPosition(1, -1, 4, every(1000))).toBe(0);
  });

  it('stays when the snap function has no place that way', () => {
    expect(nextSnapPosition(50, 1, 1, () => 50)).toBe(50);
    expect(nextSnapPosition(50, 1, 1, () => 10)).toBe(50);
    expect(nextSnapPosition(50, 1, 1, () => NaN)).toBe(50);
  });

  it('gives no place below 0, whatever the snap function says', () => {
    expect(nextSnapPosition(5, -1, 1, () => -20)).toBe(0);
  });
});

describe('clipStepOf', () => {
  it('says what each step key moves, and how far the larger ones do', () => {
    expect(clipStepOf('moveEarlier')).toEqual({ part: 'move', direction: -1, count: 1 });
    expect(clipStepOf('trimStartLater')).toEqual({ part: 'left', direction: 1, count: 1 });
    expect(clipStepOf('trimEndFarEarlier')).toEqual({ part: 'right', direction: -1, count: 10 });
  });

  it('is null for exactly the keys that move nothing', () => {
    const none = (Object.keys(DEFAULT_CLIP_SHORTCUTS) as ClipShortcutAction[]).filter(
      (action) => clipStepOf(action) === null
    );
    expect(none).toEqual([
      'previousClip',
      'nextClip',
      'previousTrack',
      'nextTrack',
      'firstClip',
      'lastClip',
      'removeClip',
      'cancelEdit',
    ]);
  });
});
