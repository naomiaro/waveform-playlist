import { describe, expect, it } from 'vitest';
import { drawnScaleY } from '../drawnScale';

/** An element of this height in the layout, drawn at this height on the screen. */
const drawn = (offsetHeight: number, height: number) =>
  ({ offsetHeight, getBoundingClientRect: () => ({ height }) }) as unknown as HTMLElement;

describe('drawnScaleY', () => {
  it.each([
    [400, 200, 0.5],
    [400, 600, 1.5],
    [400, 400, 1],
  ])('%s px in the layout, %s on the screen: %s', (layout, screen, scale) => {
    expect(drawnScaleY(drawn(layout, screen))).toBe(scale);
  });

  it('a layout height that was rounded is no scale', () => {
    expect(drawnScaleY(drawn(400, 400.49))).toBe(1);
    expect(drawnScaleY(drawn(401, 400.5))).toBe(1);
  });

  it('an element with no box: 1', () => {
    expect(drawnScaleY(drawn(0, 0))).toBe(1);
    expect(drawnScaleY(drawn(0, 20))).toBe(1);
    expect(drawnScaleY(drawn(20, 0))).toBe(1);
  });
});
