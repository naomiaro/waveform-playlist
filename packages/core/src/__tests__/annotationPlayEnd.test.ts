import { describe, it, expect } from 'vitest';
import { annotationPlayEnd } from '../annotations/playEnd';

describe('annotationPlayEnd (#1295)', () => {
  it.each([
    ['unchanged', 6, { end: 6, isOver: false }],
    ['moved later', 8, { end: 8, isOver: false }],
    ['moved earlier, ahead of the position', 5, { end: 5, isOver: false }],
    ['moved to the position', 4, { end: 4, isOver: true }],
    ['moved behind the position', 3, { end: 3, isOver: true }],
    ['moved to 0', 0, { end: 0, isOver: true }],
  ])('the end %s', (_name, end, expected) => {
    expect(annotationPlayEnd({ annotation: { end }, heldEnd: 6, position: 4 })).toEqual(expected);
  });

  it('an annotation that is gone leaves the play the end it had', () => {
    expect(annotationPlayEnd({ annotation: undefined, heldEnd: 6, position: 4 })).toEqual({
      end: 6,
      isOver: false,
    });
    expect(annotationPlayEnd({ annotation: undefined, heldEnd: 6, position: 6 })).toEqual({
      end: 6,
      isOver: true,
    });
  });
});
