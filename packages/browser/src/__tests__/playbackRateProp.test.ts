import { afterEach, describe, expect, it, vi } from 'vitest';
import { playableRate, resetPlaybackRateWarnings } from '../utils/playbackRateProp';

afterEach(() => {
  vi.restoreAllMocks();
  resetPlaybackRateWarnings();
});

describe('playableRate', () => {
  it('names a refused string as a string, not as the speed it holds (#1156)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(playableRate('1.5')).toBe(1);
    expect(warn).toHaveBeenCalledWith(
      '[waveform-playlist] <MediaElementProvider> playbackRate the string "1.5" is invalid — 1 is used'
    );
  });
});
