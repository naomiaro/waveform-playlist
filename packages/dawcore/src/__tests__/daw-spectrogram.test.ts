import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';
import '../elements/daw-spectrogram';

describe('<daw-spectrogram>', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('is a custom element', () => {
    const el = document.createElement('daw-spectrogram');
    expect(el).toBeInstanceOf(HTMLElement);
  });

  it('exposes default JS properties', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    expect(el.clipId).toBe('');
    expect(el.trackId).toBe('');
    expect(el.channelIndex).toBe(0);
    expect(el.length).toBe(0);
    expect(el.waveHeight).toBe(DEFAULT_WAVE_HEIGHT);
    expect(el.samplesPerPixel).toBe(1024);
    expect(el.sampleRate).toBe(48000);
  });

  it('rejects invalid samplesPerPixel values', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.samplesPerPixel = 0;
    expect(el.samplesPerPixel).toBe(1024);
    el.samplesPerPixel = -5;
    expect(el.samplesPerPixel).toBe(1024);
    el.samplesPerPixel = NaN;
    expect(el.samplesPerPixel).toBe(1024);
    el.samplesPerPixel = 2048;
    expect(el.samplesPerPixel).toBe(2048);
    warn.mockRestore();
  });

  it("reads text by HTML's float rules, as the editor's samples-per-pixel does (#1183)", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.samplesPerPixel = '512';
    el.sampleRate = '44100px';
    expect(el.samplesPerPixel).toBe(512);
    expect(el.sampleRate).toBe(44100);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('names a refused string as a string in its warnings (#1156)', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.samplesPerPixel = 'wide';
    el.sampleRate = '0';
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      '[dawcore] daw-spectrogram samplesPerPixel the string "wide" is invalid — ignored',
      '[dawcore] daw-spectrogram sampleRate the string "0" is invalid — ignored',
    ]);
    expect(el.samplesPerPixel).toBe(1024);
    expect(el.sampleRate).toBe(48000);
    warn.mockRestore();
  });

  it('rejects invalid sampleRate values', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const el = document.createElement('daw-spectrogram') as any;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    el.sampleRate = 0;
    expect(el.sampleRate).toBe(48000);
    el.sampleRate = 44100;
    expect(el.sampleRate).toBe(44100);
    warn.mockRestore();
  });
});
