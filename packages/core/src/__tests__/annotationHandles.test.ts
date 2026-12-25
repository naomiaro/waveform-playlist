import { describe, expect, it } from 'vitest';
import * as core from '../index';
import { ANNOTATION_HANDLE_STRIP_WIDTH, annotationHandleWidth } from '../annotationHandles';

/** The width in px the browser computes for the handle of a box `box` px wide. */
function pixels(box: number): number {
  const css = annotationHandleWidth();
  const js = css
    .replace(/calc/g, '')
    .replace(/px/g, '')
    .replace(/(\d+)%/g, (_, n) => String((Number(n) / 100) * box))
    .replace(/clamp\(/g, 'clamp(')
    .replace(/min\(/g, 'Math.min(');
  const clamp = (low: number, value: number, high: number) => Math.max(low, Math.min(value, high));
  return new Function('clamp', `return ${js}`)(clamp) as number;
}

describe('annotationHandleWidth (#1111, WCAG 2.5.8)', () => {
  it('is exported by the package', () => {
    expect(core.annotationHandleWidth).toBe(annotationHandleWidth);
    expect(core.ANNOTATION_HANDLE_STRIP_WIDTH).toBe(ANNOTATION_HANDLE_STRIP_WIDTH);
  });

  it.each([
    // box, handle
    [400, 24],
    [72, 24],
    [71, 23.5],
    [56, 16],
    [40, 8],
    [30, 8],
    [16, 8],
    [10, 5],
  ])('a box %d px wide has handles %d px wide', (box, handle) => {
    expect(pixels(box)).toBe(handle);
  });

  it('leaves a body of 24 px from a box of 40 px on, and never overlaps the two', () => {
    for (let box = 1; box <= 200; box++) {
      const body = box - 2 * pixels(box);
      expect(body).toBeGreaterThanOrEqual(0);
      if (box >= 40) expect(body).toBeGreaterThanOrEqual(24);
    }
  });

  it('takes the length of the box, where the percentage is not the whole of it', () => {
    expect(annotationHandleWidth('(100% + 2px)')).toBe(
      'min((100% + 2px) / 2, clamp(8px, ((100% + 2px) - 24px) / 2, 24px))'
    );
  });
});
