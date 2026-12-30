import { afterEach, describe, expect, it, vi } from 'vitest';
import { GivenLatencies, isLatency, latencySamples } from '../utils/latency';

describe('isLatency', () => {
  it.each([0, 0.024, 2])('%s is one', (value) => {
    expect(isLatency(value)).toBe(true);
  });

  it.each([-0.001, NaN, Infinity, '0.02', null, undefined])('%s is none', (value) => {
    expect(isLatency(value)).toBe(false);
  });
});

describe('latencySamples', () => {
  it('is the whole samples of a latency at the rate', () => {
    expect(latencySamples(0.105, 48000)).toBe(5040);
    expect(latencySamples(0.105, 44100)).toBe(4630); // 4630.5
  });

  it.each([
    [0, 48000],
    [-0.005, 48000],
    [NaN, 48000],
    [Infinity, 48000],
    [0.1, NaN],
    [0.1, 0],
    [0.1, -48000],
  ])('is 0 for %s s at %s Hz', (seconds, rate) => {
    expect(latencySamples(seconds, rate)).toBe(0);
  });
});

describe('GivenLatencies', () => {
  const NAMES = ['outputLatency', 'roundTripLatency'] as const;
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('holds nothing until the app gives a value', () => {
    const given = new GivenLatencies('TestAdapter');
    expect([given.outputLatency, given.roundTripLatency]).toEqual([undefined, undefined]);
  });

  it('holds the two values apart, 0 included', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const given = new GivenLatencies('TestAdapter', { outputLatency: 0, roundTripLatency: 0.05 });
    expect([given.outputLatency, given.roundTripLatency]).toEqual([0, 0.05]);
    given.outputLatency = 0.2;
    expect([given.outputLatency, given.roundTripLatency]).toEqual([0.2, 0.05]);
    expect(warn).not.toHaveBeenCalled();
  });

  describe.each(NAMES)('%s', (name) => {
    it.each([undefined, null])('%s: not given again', (none) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const given = new GivenLatencies('TestAdapter', { [name]: 0.05 });
      given[name] = none as undefined;
      expect(given[name]).toBeUndefined();
      expect(warn).not.toHaveBeenCalled();
    });

    it.each([
      [NaN, 'NaN'],
      [Infinity, 'Infinity'],
      [-0.01, '-0.01'],
      ['0.05', 'the string "0.05"'],
    ])('refuses %s: it counts as not given', (value, shown) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const given = new GivenLatencies('TestAdapter', { [name]: 0.05 });
      given[name] = value as number;
      expect(given[name]).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain(
        `TestAdapter: ${name} must be a finite number of seconds, 0 or more, got ${shown}`
      );
    });

    it('refuses one given at the start too, and warns once however often it is given', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const given = new GivenLatencies('TestAdapter', { [name]: NaN });
      expect(given[name]).toBeUndefined();
      given[name] = -1;
      given[name] = 0.03;
      expect(given[name]).toBe(0.03);
      given[name] = NaN;
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });

  it('a warning about one value does not hide that of the other', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    new GivenLatencies('TestAdapter', { outputLatency: NaN, roundTripLatency: NaN });
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

it.each([undefined, null])('GivenLatencies reads %s as no options', (none) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const given = new GivenLatencies('createToneAdapter', none);
  expect([given.outputLatency, given.roundTripLatency]).toEqual([undefined, undefined]);
  expect(warn).not.toHaveBeenCalled();
});
