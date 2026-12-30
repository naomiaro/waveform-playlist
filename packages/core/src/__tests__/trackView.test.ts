import { describe, expect, it } from 'vitest';
import { changeTrackView, createTrack, isSameTrackView } from '../index';

const audio = { ...createTrack({ name: 'A' }), renderMode: 'spectrogram' as const };

describe('changeTrackView', () => {
  it('sets what the change gives and keeps the rest', () => {
    const next = changeTrackView(audio, { spectrogramConfig: { fftSize: 512 } });
    expect(next).toEqual({ ...audio, spectrogramConfig: { fftSize: 512 } });
    expect(audio.spectrogramConfig).toBeUndefined();
  });

  it('takes a field away with null, and ignores one that is undefined', () => {
    const own = {
      ...audio,
      spectrogramConfig: { fftSize: 512 } as const,
      spectrogramColorMap: 'magma' as const,
    };
    expect(changeTrackView(own, { spectrogramConfig: null, spectrogramColorMap: null })).toEqual(
      audio
    );
    expect(
      changeTrackView(own, {
        renderMode: undefined,
        spectrogramConfig: undefined,
        spectrogramColorMap: undefined,
      })
    ).toBe(own);
  });

  it.each([
    ['the mode it has', audio, { renderMode: 'spectrogram' }],
    ['waveform on a track that says none', createTrack({ name: 'B' }), { renderMode: 'waveform' }],
    ['null for a config it has not', audio, { spectrogramConfig: null }],
    ['an empty config on a track without one', audio, { spectrogramConfig: {} }],
    [
      'a config with equal fields',
      { ...audio, spectrogramConfig: { fftSize: 512, gainDb: 3 } },
      { spectrogramConfig: { gainDb: 3, fftSize: 512, hopSize: undefined } },
    ],
    [
      'an equal list of colours',
      { ...audio, spectrogramColorMap: [[0, 0, 0] as const, [255, 255, 255] as const] },
      { spectrogramColorMap: [[0, 0, 0] as const, [255, 255, 255] as const] },
    ],
  ] as const)('gives the same track for %s', (_what, track, change) => {
    expect(changeTrackView(track, change)).toBe(track);
  });

  it.each([
    ['one field more', { fftSize: 512, gainDb: 3 }],
    ['one field less', {}],
    ['another value', { fftSize: 1024 }],
  ] as const)('a config with %s is a change', (_what, spectrogramConfig) => {
    const own = { ...audio, spectrogramConfig: { fftSize: 512 } as const };
    expect(changeTrackView(own, { spectrogramConfig }).spectrogramConfig).toBe(spectrogramConfig);
  });

  it.each([
    ['another colour', [[0, 0, 0] as const, [255, 0, 255] as const]],
    ['a colour more', [[0, 0, 0] as const, [255, 255, 255] as const, [1, 1, 1] as const]],
    ['an opacity', [[0, 0, 0] as const, [255, 255, 255, 0.5] as const]],
    ['a name', 'magma'],
  ] as const)('a colour map with %s is a change', (_what, spectrogramColorMap) => {
    const own = {
      ...audio,
      spectrogramColorMap: [[0, 0, 0] as const, [255, 255, 255] as const],
    };
    expect(changeTrackView(own, { spectrogramColorMap }).spectrogramColorMap).toBe(
      spectrogramColorMap
    );
  });

  it('a MIDI track has no render mode to change', () => {
    const midi = createTrack({ name: 'M', kind: 'midi' });
    expect(changeTrackView(midi, { renderMode: 'spectrogram' })).toBe(midi);
  });
});

describe('isSameTrackView', () => {
  const own = { spectrogramConfig: { fftSize: 512 }, spectrogramColorMap: 'magma' } as const;

  it.each([
    ['no mode and waveform', {}, { renderMode: 'waveform' }, true],
    ['equal settings', own, { ...own, spectrogramConfig: { fftSize: 512 } }, true],
    ['another mode', {}, { renderMode: 'spectrogram' }, false],
    ['another config', own, { ...own, spectrogramConfig: { fftSize: 256 } }, false],
    ['another colour map', own, { ...own, spectrogramColorMap: 'igray' }, false],
  ] as const)('%s', (_what, a, b, same) => {
    expect(isSameTrackView(a, b)).toBe(same);
  });
});
