import { describe, it, expect } from 'vitest';
import { FORCED_COLORS_QUERY } from '../forcedColors';
import {
  PLAYHEAD_EDGE_WIDTH,
  playheadEdgeColor,
  playheadEdgeCss,
  snapToDevicePixel,
  snapWidthToDevicePixel,
} from '../playheadLook';

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

/** The three channels the CSS colour computes for `hex`: 0 is black, 1 is white. */
function edgeOf(hex: string): number[] {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const css = playheadEdgeColor(hex);
  const match = css.match(/^color\(from (\S+) srgb-linear (clamp\(.*\)) \2 \2\)$/);
  expect(match?.[1]).toBe(hex);
  const clamp = (min: number, value: number, max: number) => Math.min(max, Math.max(min, value));
  const channel = new Function('clamp', 'r', 'g', 'b', `return ${match![2]}`)(clamp, r, g, b);
  return [channel, luminance(r, g, b)];
}
const luminance = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

describe('playheadEdgeColor', () => {
  it.each(['#ff0000', '#3a8838', '#d08070', '#ffffff', '#757575', '#767676', '#333333', '#0000ff'])(
    '%s gets black or white, whichever contrasts more',
    (hex) => {
      const [channel, l] = edgeOf(hex);
      const onBlack = (l + 0.05) / 0.05;
      const onWhite = 1.05 / (l + 0.05);
      expect(channel).toBe(onWhite > onBlack ? 1 : 0);
    }
  );

  it('takes a var(), which only the browser can resolve', () => {
    expect(playheadEdgeColor('var(--line, #f00)')).toMatch(/^color\(from var\(--line, #f00\) /);
  });
});

describe('playheadEdgeCss', () => {
  const css = playheadEdgeCss('#f00', '#123456').replace(/\s+/g, ' ');

  it('draws the edge outside the line, a border on each of its two sides', () => {
    expect(PLAYHEAD_EDGE_WIDTH).toBe(1);
    // A border, not an outline or a shadow: see the function's comment.
    expect(css).toContain(
      "&::before, &::after { content: ''; position: absolute; top: 0; bottom: 0; border-left: 1px solid #123456; }"
    );
    expect(css).toContain(
      '&::before { left: 0; transform: translateX(-100%); } &::after { left: 100%; }'
    );
  });

  it('draws none in print and in forced colours', () => {
    expect(css).toContain(
      `@media print, ${FORCED_COLORS_QUERY} { &::before, &::after { display: none; } }`
    );
  });

  it.each([undefined, ''])('an edge colour of %j is the automatic one', (edge) => {
    expect(playheadEdgeCss('#f00', edge)).toBe(playheadEdgeCss('#f00', playheadEdgeColor('#f00')));
  });
});

describe('snapToDevicePixel', () => {
  it.each([
    [10.4, 1, 10],
    [10.5, 1, 11],
    [10.3, 2, 10.5],
    [10.2, 1.25, 10.4],
    [7, 2, 7],
    [0, 1.5, 0],
  ])('%d px at a ratio of %d is drawn at %d px', (px, ratio, drawn) => {
    expect(snapToDevicePixel(px, ratio)).toBeCloseTo(drawn, 10);
  });

  it('moves the line by half a device pixel at most', () => {
    for (const ratio of [1, 1.25, 1.5, 2, 3]) {
      for (let px = 0; px < 5; px += 0.013) {
        const drawn = snapToDevicePixel(px, ratio);
        expect(Math.abs(drawn - px)).toBeLessThanOrEqual(0.5 / ratio + 1e-9);
      }
    }
  });

  it.each([0, NaN, undefined as unknown as number])('leaves px alone at a ratio of %s', (ratio) => {
    expect(snapToDevicePixel(10.3, ratio)).toBe(10.3);
  });
});

describe('snapWidthToDevicePixel', () => {
  it.each([
    [1, 1, 1],
    [1, 1.1, 1],
    [1, 1.25, 1],
    [1, 1.5, 2],
    [1, 1.75, 2],
    [1, 2, 2],
    [2, 1.25, 3],
    [5, 1.5, 8],
    [0.3, 1, 1],
    [1, 0.5, 1],
  ])('a width of %d px at a ratio of %d is %d device pixels', (width, ratio, devicePixels) => {
    expect(snapWidthToDevicePixel(width, ratio) * ratio).toBeCloseTo(devicePixels, 10);
  });

  it.each([0, NaN, undefined as unknown as number])('leaves it alone at a ratio of %s', (ratio) => {
    expect(snapWidthToDevicePixel(1.3, ratio)).toBe(1.3);
  });
});
