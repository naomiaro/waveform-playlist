import { afterEach, describe, expect, it, vi } from 'vitest';
import { playableRate, resetPlaybackRateWarnings } from '../utils/playbackRateProp';

afterEach(() => {
  vi.restoreAllMocks();
  resetPlaybackRateWarnings();
});

describe('playableRate', () => {
  it('names a refused string as a string (#1156)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(playableRate('fast')).toBe(1);
    expect(warn).toHaveBeenCalledWith(
      '[waveform-playlist] <MediaElementProvider> playbackRate the string "fast" is invalid — 1 is used'
    );
  });

  it("reads a speed given as text by HTML's float rules, as <daw-player playback-rate> (#1183)", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(playableRate('1.5')).toBe(1.5);
    expect(playableRate('2x')).toBe(2);
    expect(warn).not.toHaveBeenCalled();
  });

  it('passes any finite number on, for the audio element to take or refuse (#1185)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(playableRate('0')).toBe(0);
    expect(playableRate('-1')).toBe(-1);
    expect(playableRate(32)).toBe(32);
    expect(warn).not.toHaveBeenCalled();
  });

  it('refuses what is not a finite number, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(playableRate('Infinity')).toBe(1);
    expect(playableRate(Number.NEGATIVE_INFINITY)).toBe(1);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
