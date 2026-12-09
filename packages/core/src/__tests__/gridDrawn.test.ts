import { describe, it, expect } from 'vitest';
import { isGridDrawn } from '../gridDrawn';
import * as core from '../index';

describe('isGridDrawn', () => {
  it.each([
    [{ scaleMode: 'temporal', hasTempo: false }, true],
    [{ scaleMode: 'temporal', hasTempo: true }, true],
    [{ scaleMode: 'beats', hasTempo: true }, true],
    [{ scaleMode: 'beats', hasTempo: false }, false],
  ] as const)('isGridDrawn(%o) is %s', (state, drawn) => {
    expect(isGridDrawn(state)).toBe(drawn);
  });

  it('is exported from the package entry', () => {
    expect(core.isGridDrawn).toBe(isGridDrawn);
  });
});
