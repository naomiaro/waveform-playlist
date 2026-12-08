import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { BeatsAndBarsProvider, useBeatsAndBars } from '../contexts/BeatsAndBars';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function seenWith(bpm: number, timeSignature: [number, number]) {
  let seen: ReturnType<typeof useBeatsAndBars> = null;
  const Probe = () => {
    seen = useBeatsAndBars();
    return null;
  };
  const view = render(
    <BeatsAndBarsProvider bpm={bpm} timeSignature={timeSignature}>
      <Probe />
    </BeatsAndBarsProvider>
  );
  return { seen: () => seen, view, Probe };
}

describe('BeatsAndBarsProvider', () => {
  it('provides the tempo and meter, and no snap value (a leftover snapTo is ignored)', () => {
    let seen: ReturnType<typeof useBeatsAndBars> = null;
    const Probe = () => {
      seen = useBeatsAndBars();
      return null;
    };
    // A leftover prop from code written for the old API, in plain JavaScript.
    const leftover = { snapTo: 'beat' } as Record<string, unknown>;
    render(
      <BeatsAndBarsProvider bpm={120} timeSignature={[3, 4]} {...leftover}>
        <Probe />
      </BeatsAndBarsProvider>
    );
    expect(seen).toEqual({
      bpm: 120,
      timeSignature: [3, 4],
      scaleMode: 'beats',
      ticksPerBeat: 192,
      ticksPerBar: 576,
      hasTempo: true,
    });
  });

  it.each([
    [0, [4, 4]],
    [NaN, [4, 4]],
    [Infinity, [4, 4]],
    [-120, [4, 4]],
    [120, [4, 0]],
    [120, [1.5, 4]],
    [120, [4, 6]],
    [120, [33, 4]],
  ] as Array<[number, [number, number]]>)(
    'bpm %s and %j: no tempo, the values kept as passed, and a development warning',
    (bpm, timeSignature) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { seen } = seenWith(bpm, timeSignature);
      expect(seen()?.hasTempo).toBe(false);
      expect(seen()?.bpm).toBe(bpm);
      expect(seen()?.timeSignature).toEqual(timeSignature);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toMatch(/^BeatsAndBarsProvider: .* there is no tempo/);
    }
  );

  it('names a numeric string bpm as a string, not as the number it holds (#1156)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    seenWith('120' as unknown as number, [4, 4]);
    expect(String(warn.mock.calls[0][0])).toContain(
      'bpm must be a finite number above 0, got the string "120"'
    );
  });

  it('warns once per bad value, and not for a good one', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { view, Probe } = seenWith(0, [4, 4]);
    view.rerender(
      <BeatsAndBarsProvider bpm={0} timeSignature={[4, 4]} scaleMode="temporal">
        <Probe />
      </BeatsAndBarsProvider>
    );
    expect(warn).toHaveBeenCalledTimes(1);
    view.rerender(
      <BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]}>
        <Probe />
      </BeatsAndBarsProvider>
    );
    expect(warn).toHaveBeenCalledTimes(1);
    view.rerender(
      <BeatsAndBarsProvider bpm={120} timeSignature={[4, 0]}>
        <Probe />
      </BeatsAndBarsProvider>
    );
    expect(warn).toHaveBeenCalledTimes(2);
    // Back to a problem already reported: no second warning.
    view.rerender(
      <BeatsAndBarsProvider bpm={0} timeSignature={[4, 4]}>
        <Probe />
      </BeatsAndBarsProvider>
    );
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('warns once under StrictMode', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <React.StrictMode>
        <BeatsAndBarsProvider bpm={0} timeSignature={[4, 4]}>
          <span />
        </BeatsAndBarsProvider>
      </React.StrictMode>
    );
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
