// @vitest-environment jsdom
//
// useSnapFunction: a SnapTo value (or a function) to the snap a drag uses,
// from the zoom, the rate and the beats provider. Warnings once per value.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { StrictMode } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach, type MockInstance } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import type { SnapTo } from '@waveform-playlist/core';

let settings = { sampleRate: 48000, samplesPerPixel: 1024 };
// What `useBeatsAndBars` answers; null is no provider.
let beatsContext: Record<string, unknown> | null = null;
vi.mock('@waveform-playlist/ui-components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/ui-components')>()),
  useBeatsAndBars: () => beatsContext,
}));
vi.mock('../contexts/providerContexts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../contexts/providerContexts')>()),
  useAudioSettings: () => settings,
  useZoom: () => settings,
}));

import { useSnapFunction } from '../hooks/useSnapFunction';
import { resetPartWarnings } from '../components/partWarnings';
import type { SnapFunction } from '../contexts/ClipInteractionContext';

type Input = Parameters<typeof useSnapFunction>[0];
let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  resetPartWarnings();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  warn.mockRestore();
  beatsContext = null;
  settings = { sampleRate: 48000, samplesPerPixel: 1024 };
});

const hook = (snap: Input) => renderHook(() => useSnapFunction(snap)).result.current;
const beats = (scaleMode: 'beats' | 'temporal') => ({
  bpm: 120,
  timeSignature: [4, 4],
  scaleMode,
  ticksPerBeat: 192,
  ticksPerBar: 768,
  hasTempo: true,
});
/** A provider whose bpm or meter breaks core's rules (#1144). */
const noTempo = (scaleMode: 'beats' | 'temporal') => ({
  ...beats(scaleMode),
  bpm: 0,
  hasTempo: false,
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

  it('a musical value needs a BeatsAndBarsProvider: no snap and a warning', () => {
    expect(hook('beat')).toBeUndefined();
    expect(warnings().filter((w) => w.includes('needs a BeatsAndBarsProvider'))).toHaveLength(1);
  });

  it("a musical value snaps to beats under the provider's tempo, in temporal mode too", () => {
    beatsContext = beats('temporal');
    expect(hook('beat')!(30000)).toBe(24000);
  });

  it('a musical value is no snap under a provider without a tempo, with no warning of its own', () => {
    beatsContext = noTempo('temporal');
    expect(hook('beat')).toBeUndefined();
    expect(hook('bar')).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('smart is no snap in beats mode without a tempo (the beats ruler draws nothing)', () => {
    beatsContext = { ...noTempo('beats'), bpm: 120, timeSignature: [4, 6] };
    expect(hook('smart')).toBeUndefined();
  });

  it('time values and time-mode smart still snap under a provider without a tempo', () => {
    beatsContext = noTempo('temporal');
    expect(hook('decisecond')!(7000)).toBe(4800);
    expect(hook('smart')!(30000)).toBe(48000);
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
