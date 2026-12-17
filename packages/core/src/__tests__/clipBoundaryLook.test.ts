import { describe, it, expect } from 'vitest';
import { CLIP_BOUNDARY_HOVER_SHARE, CLIP_BOUNDARY_DRAG_SHARE } from '../index';

describe('clip trim handle look', () => {
  it('a hovered trim handle tints its band with 20 % of its line colour', () => {
    expect(CLIP_BOUNDARY_HOVER_SHARE).toBe(20);
  });

  it('a dragged trim handle tints its band with 40 % of its line colour', () => {
    expect(CLIP_BOUNDARY_DRAG_SHARE).toBe(40);
  });
});
