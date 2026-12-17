import { describe, it, expect } from 'vitest';
import { CLIP_BOUNDARY_LINE_WIDTH, CLIP_BOUNDARY_DRAG_LINE_WIDTH } from '../index';

describe('clip trim handle look', () => {
  it('a hovered trim handle draws a 2 px line', () => {
    expect(CLIP_BOUNDARY_LINE_WIDTH).toBe(2);
  });

  it('a dragged trim handle draws a wider line, 4 px', () => {
    expect(CLIP_BOUNDARY_DRAG_LINE_WIDTH).toBe(4);
  });
});
