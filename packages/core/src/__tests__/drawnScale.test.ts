import { describe, expect, it } from 'vitest';
import { drawnScaleX, drawnScaleY } from '../drawnScale';

/** An element of this size in the layout, drawn at this size on the screen. Its other side: no scale. */
const SIDES = {
  drawnScaleY: (offsetHeight: number, height: number) =>
    ({
      offsetHeight,
      offsetWidth: 50,
      getBoundingClientRect: () => ({ height, width: 50 }),
    }) as unknown as HTMLElement,
  drawnScaleX: (offsetWidth: number, width: number) =>
    ({
      offsetWidth,
      offsetHeight: 50,
      getBoundingClientRect: () => ({ width, height: 50 }),
    }) as unknown as HTMLElement,
};

describe.each([
  ['drawnScaleY', drawnScaleY, SIDES.drawnScaleY],
  ['drawnScaleX', drawnScaleX, SIDES.drawnScaleX],
] as const)('%s', (_, scaleOf, drawn) => {
  it.each([
    [400, 200, 0.5],
    [400, 600, 1.5],
    [400, 400, 1],
  ])('%s px in the layout, %s on the screen: %s', (layout, screen, scale) => {
    expect(scaleOf(drawn(layout, screen))).toBe(scale);
  });

  it('a layout size that was rounded is no scale', () => {
    expect(scaleOf(drawn(400, 400.49))).toBe(1);
    expect(scaleOf(drawn(401, 400.5))).toBe(1);
  });

  it('an element with no box: 1', () => {
    expect(scaleOf(drawn(0, 0))).toBe(1);
    expect(scaleOf(drawn(0, 20))).toBe(1);
    expect(scaleOf(drawn(20, 0))).toBe(1);
  });
});
