import { describe, it, expect } from 'vitest';
import { isGridDrawn } from '../gridDrawn';
import * as core from '../index';

describe('isGridDrawn', () => {
  it.each([
    [{ requested: true, scaleMode: 'temporal', hasTempo: false }, true],
    [{ requested: true, scaleMode: 'temporal', hasTempo: true }, true],
    [{ requested: true, scaleMode: 'beats', hasTempo: true }, true],
    [{ requested: true, scaleMode: 'beats', hasTempo: false }, false],
    [{ requested: false, scaleMode: 'temporal', hasTempo: false }, false],
    [{ requested: false, scaleMode: 'temporal', hasTempo: true }, false],
    [{ requested: false, scaleMode: 'beats', hasTempo: true }, false],
    [{ requested: false, scaleMode: 'beats', hasTempo: false }, false],
  ] as const)('isGridDrawn(%o) is %s', (state, drawn) => {
    expect(isGridDrawn(state)).toBe(drawn);
  });

  it('is exported from the package entry', () => {
    expect(core.isGridDrawn).toBe(isGridDrawn);
  });
});
