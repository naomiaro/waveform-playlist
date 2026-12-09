import { describe, it, expect, vi, afterEach } from 'vitest';
import { numberUnder } from '@waveform-playlist/core';
import {
  drawnNumber,
  requestedNumber,
  strictIntegerFrom,
  type DrawnNumberSpec,
  type DataNumberSpec,
} from '../utils/html-numbers';

afterEach(() => {
  vi.restoreAllMocks();
});

// The HTML parsers and numberUnder are core's, tested there (htmlNumbers.test.ts).
describe('strictIntegerFrom', () => {
  it('a strict integer must be safe, so its attribute reads back', () => {
    expect(numberUnder(1e21, strictIntegerFrom(0))).toBeNull();
    expect(numberUnder('99999999999999999999', strictIntegerFrom(0))).toBeNull();
    expect(numberUnder(Number.MAX_SAFE_INTEGER, strictIntegerFrom(0))).toBe(
      Number.MAX_SAFE_INTEGER
    );
  });
});

describe('drawnNumber: the native rule (draw the default)', () => {
  const spec: DrawnNumberSpec = {
    element: 'daw-x',
    attribute: 'wave-height',
    fallback: 128,
    rule: { kind: 'integer', isValid: (n) => n >= 1 },
  };

  it('gives the number a valid value means, without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(drawnNumber('40px', spec)).toBe(40);
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives the default for no value, without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(drawnNumber(null, spec)).toBe(128);
    expect(drawnNumber(undefined, spec)).toBe(128);
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives the default for an invalid value, with a warning naming the element, the attribute and the text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(drawnNumber('abc', spec)).toBe(128);
    expect(drawnNumber(0, spec)).toBe(128);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toBe(
      '[dawcore] <daw-x> wave-height the string "abc" is invalid — 128 is used'
    );
  });
});

describe('requestedNumber: refused with a warning (data values)', () => {
  const spec: DataNumberSpec = {
    element: 'daw-x',
    attribute: 'start',
    fallback: 0,
    rule: { kind: 'float', isValid: (n) => n >= 0 },
  };

  it('gives the number a valid value means', () => {
    expect(requestedNumber('12.5', spec)).toBe(12.5);
  });

  it('gives the default for no value (the attribute removed)', () => {
    expect(requestedNumber(null, spec)).toBe(0);
    expect(requestedNumber(null, { ...spec, fallback: null })).toBeNull();
  });

  it('gives undefined for an invalid value, undefined included, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(requestedNumber('abc', spec)).toBeUndefined();
    expect(requestedNumber(NaN, spec)).toBeUndefined();
    expect(requestedNumber(undefined, spec)).toBeUndefined();
    expect(requestedNumber({} as never, spec)).toBeUndefined();
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      '[dawcore] <daw-x> start the string "abc" is invalid — ignored',
      '[dawcore] <daw-x> start NaN is invalid — ignored',
      '[dawcore] <daw-x> start undefined is invalid — ignored',
      '[dawcore] <daw-x> start a value of type object is invalid — ignored',
    ]);
  });

  it('names the subject it is given in the warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    requestedNumber('abc', spec, 'editor.updateClip start');
    expect(warn.mock.calls[0][0]).toBe(
      '[dawcore] editor.updateClip start the string "abc" is invalid — ignored'
    );
  });
});

describe('withValidNumbers', () => {
  it('gives back the same object when nothing is refused, and -0 as 0', async () => {
    const { withValidNumbers, TRACK_NUMBERS } = await import('../utils/number-specs');
    const config = { volume: 0.5, name: 'A' };
    expect(withValidNumbers(config, TRACK_NUMBERS, 'call')).toBe(config);
    const checked = withValidNumbers({ pan: -0 }, TRACK_NUMBERS, 'call');
    expect(Object.is(checked.pan, 0)).toBe(true);
  });
});
