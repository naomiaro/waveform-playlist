// @vitest-environment jsdom
//
// useSnapFunction: a SnapTo value (or a function) to the snap a drag uses,
// from the zoom, the rate, the ruler drawn and the song's tempos. Warnings once per value.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { StrictMode } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach, type MockInstance } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import type { SnapTo, TimelineAxis } from '@waveform-playlist/core';

let settings = { sampleRate: 48000, samplesPerPixel: 1024 };
const NO_BEATS = { scaleMode: 'temporal', musicalTime: { tempos: [], meters: [] } };
// What `useBeatsAndBars` answers.
let beatsContext: Record<string, unknown> = NO_BEATS;
vi.mock('@waveform-playlist/ui-components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/ui-components')>()),
  useBeatsAndBars: () => beatsContext,
}));
vi.mock('../contexts/providerContexts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/providerContexts')>()),
  useAudioSettings: () => settings,
  useTimelineAxis: () => evenTime(settings.samplesPerPixel, settings.sampleRate),
}));

import { useSnapFunction, useViewSnap } from '../hooks/useSnapFunction';
import { resetPartWarnings } from '../components/partWarnings';
import { ClipInteractionOptions, type SnapFunction } from '../contexts/ClipInteractionContext';
import { evenBars, evenTime } from './helpers/evenTime';

type Input = Parameters<typeof useSnapFunction>[0];
let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  resetPartWarnings();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  warn.mockRestore();
  beatsContext = NO_BEATS;
  settings = { sampleRate: 48000, samplesPerPixel: 1024 };
});

const hook = (snap: Input) => renderHook(() => useSnapFunction(snap)).result.current;
const beats = (scaleMode: 'beats' | 'temporal') => ({
  scaleMode,
  musicalTime: {
    tempos: [
      { beat: 0, bpm: 120 },
      { beat: 4, bpm: 60 },
    ],
    meters: [{ beat: 0, numerator: 4, denominator: 4 }],
  },
});
const warnings = (): string[] => warn.mock.calls.map((call) => String(call[0]));

describe('useSnapFunction', () => {
  it("is no snap for 'off', null and undefined, without a warning", () => {
    expect(hook('off')).toBeUndefined();
    expect(hook(null)).toBeUndefined();
    expect(hook(undefined)).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns a function as it is', () => {
    const own: SnapFunction = (position) => position;
    expect(hook(own)).toBe(own);
  });

  it('snaps to a time unit and to the nearest sample', () => {
    expect(hook('decisecond')!(7000)).toBe(4800);
    expect(hook('sample')!(1234.4)).toBe(1234);
  });

  it("smart in time mode is the time ruler's step (1 s at 1024 samples per pixel)", () => {
    expect(hook('smart')!(30000)).toBe(48000);
  });

  it('smart is no snap where the time ruler draws no step', () => {
    settings = { sampleRate: 48000, samplesPerPixel: NaN };
    expect(hook('smart')).toBeUndefined();
  });

  it('a musical value snaps to 120 bpm in 4/4 where nothing was set', () => {
    expect(hook('beat')!(30000)).toBe(24000);
    expect(hook('bar')!(50000)).toBe(96000);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(['beats', 'temporal'] as const)(
    'a musical value snaps to the beats of the song, in %s mode',
    (scaleMode) => {
      beatsContext = beats(scaleMode);
      expect(hook('beat')!(30000)).toBe(24000);
      // From 2 s on a beat lasts a second.
      expect(hook('beat')!(2.6 * 48000)).toBe(3 * 48000);
      expect(hook('beat')!(3.4 * 48000)).toBe(3 * 48000);
      expect(hook('bar')!(4.1 * 48000)).toBe(6 * 48000);
    }
  );

  it('smart in beats mode follows the real beats', () => {
    beatsContext = beats('beats');
    expect(hook('smart')!(2.6 * 48000)).toBe(3 * 48000);
  });

  it("smart in beats mode is the beats ruler's step (one beat at 23.4 px a beat)", () => {
    beatsContext = beats('beats');
    expect(hook('smart')!(30000)).toBe(24000);
  });

  it('an unknown value is no snap, with one warning however often it renders', () => {
    const view = renderHook(({ snap }: { snap: Input }) => useSnapFunction(snap), {
      initialProps: { snap: 'nope' as SnapTo },
    });
    view.rerender({ snap: 'nope' as SnapTo });
    expect(view.result.current).toBeUndefined();
    expect(warnings().filter((w) => w.includes('is not a snap value'))).toHaveLength(1);
  });

  it('a leftover boolean from plain JavaScript is an unknown value', () => {
    expect(hook(true as unknown as SnapTo)).toBeUndefined();
    expect(hook(false as unknown as SnapTo)).toBeUndefined();
    // One message for both: it names the type.
    expect(warnings().filter((w) => w.includes('is not a snap value'))).toHaveLength(1);
  });

  it("names the refused value with core's shownValue (#1156)", () => {
    hook('nope' as SnapTo);
    hook(true as unknown as SnapTo);
    expect(warnings().filter((w) => w.includes('is not a snap value'))).toEqual([
      expect.stringContaining('snap: the string "nope" is not a snap value'),
      expect.stringContaining('snap: a value of type boolean is not a snap value'),
    ]);
  });

  it('warns once under StrictMode', () => {
    renderHook(() => useSnapFunction('nope' as SnapTo), { wrapper: StrictMode });
    expect(warnings().filter((w) => w.includes('is not a snap value'))).toHaveLength(1);
  });
});

describe('useViewSnap on even bars', () => {
  it('gives the beat itself, on no whole sample', () => {
    const musicalTime = { tempos: [{ beat: 0, bpm: 110 }], meters: [] };
    beatsContext = { scaleMode: 'beats', musicalTime };
    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
      <ClipInteractionOptions snap="beat">{children}</ClipInteractionOptions>
    );
    const beat = (60 / 110) * 48000; // 26181.8 samples
    const snapOn = (axis: TimelineAxis) =>
      renderHook(() => useViewSnap(axis), { wrapper }).result.current!(beat + 900);
    expect(snapOn(evenBars(musicalTime.tempos, 1024))).toBeCloseTo(beat, 4);
    expect(snapOn(evenTime(1024))).toBe(Math.round(beat));
  });
});
