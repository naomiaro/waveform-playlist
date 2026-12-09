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

  it('refuses text that is not a speed above 0', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(playableRate('0')).toBe(1);
    expect(playableRate('-1')).toBe(1);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
