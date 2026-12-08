/**
 * A signal passed where a loader takes its options is refused: it would be
 * read as empty options and its abort lost.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { isAbortSignal, refuseSignalAsOptions } from '../utils/abort';
import { fetchArrayBuffer } from '../fetchArrayBuffer';
import { fetchPeaksFile } from '../fetchPeaksFile';

/** An object shaped like a signal: a signal of another realm (an iframe) fails instanceof. */
const foreignSignal = () => ({ aborted: false, addEventListener() {} });

describe('isAbortSignal', () => {
  it('is true for a signal and for an object of its shape (a signal of another realm)', () => {
    expect(isAbortSignal(new AbortController().signal)).toBe(true);
    expect(isAbortSignal({ aborted: true, addEventListener() {} })).toBe(true);
  });

  it('is false for options and for what is not an object', () => {
    for (const value of [{}, { signal: new AbortController().signal }, null, undefined, 'x']) {
      expect(isAbortSignal(value)).toBe(false);
    }
    expect(isAbortSignal({ aborted: 'no', addEventListener() {} })).toBe(false);
    expect(isAbortSignal({ aborted: false })).toBe(false);
  });
});

describe('refuseSignalAsOptions', () => {
  it('throws a TypeError that names the entry, the new shape and the old one', () => {
    expect(() =>
      refuseSignalAsOptions(
        new AbortController().signal,
        'parseMidiUrl',
        'parseMidiUrl(url, { signal })'
      )
    ).toThrow(
      new TypeError(
        '[waveform-playlist] parseMidiUrl takes the signal in its options: ' +
          'parseMidiUrl(url, { signal }), not parseMidiUrl(url, signal)'
      )
    );
    expect(() => refuseSignalAsOptions(foreignSignal(), 'x', 'x(url, { signal })')).toThrow(
      TypeError
    );
  });

  it('lets options, null and undefined through', () => {
    for (const options of [{}, { signal: new AbortController().signal }, null, undefined]) {
      expect(() => refuseSignalAsOptions(options, 'x', 'x(url, { signal })')).not.toThrow();
    }
  });
});

describe("core's loaders refuse a signal in the options' place, before fetching", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it.each([
    [
      'fetchArrayBuffer',
      fetchArrayBuffer,
      /fetchArrayBuffer\(url, \{ signal \}\), not fetchArrayBuffer\(url, signal\)/,
    ],
    [
      'fetchPeaksFile',
      fetchPeaksFile,
      /fetchPeaksFile\(src, \{ signal \}\), not fetchPeaksFile\(src, signal\)/,
    ],
  ] as Array<[string, (url: string, options: unknown) => Promise<unknown>, RegExp]>)(
    '%s',
    async (_name, entry, message) => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock as never;
      for (const signal of [new AbortController().signal, foreignSignal()]) {
        const error = await entry('a.dat', signal).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(TypeError);
        expect((error as Error).message).toMatch(message);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );
});
