import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usableWaveformData, warnClipsWithNothingToDraw } from '../givenPeaks';
import type { AudioClip, ClipTrack, TrackClip, WaveformDataObject } from '../types';

const peaks = (change: object = {}) =>
  ({
    sample_rate: 44100,
    scale: 256,
    duration: 2,
    channels: 1,
    ...change,
  }) as unknown as WaveformDataObject;

describe('usableWaveformData', () => {
  it("is the clip's own waveformData, the same object", () => {
    const waveformData = peaks();
    expect(usableWaveformData({ waveformData })).toBe(waveformData);
    expect(usableWaveformData({ waveformData: peaks({ duration: 0 }) })).toBeDefined();
  });

  it('is undefined for none, null included', () => {
    expect(usableWaveformData({})).toBeUndefined();
    expect(usableWaveformData({ waveformData: null } as never)).toBeUndefined();
  });

  it.each([0, -1, NaN, Infinity, undefined, null, '256'])(
    'is undefined when the scale or the sample rate is %s',
    (bad) => {
      expect(usableWaveformData({ waveformData: peaks({ scale: bad }) })).toBeUndefined();
      expect(usableWaveformData({ waveformData: peaks({ sample_rate: bad }) })).toBeUndefined();
    }
  );

  it.each([-1, NaN, Infinity, undefined])('is undefined when the duration is %s', (bad) => {
    expect(usableWaveformData({ waveformData: peaks({ duration: bad }) })).toBeUndefined();
  });
});

describe('warnClipsWithNothingToDraw', () => {
  const audioBuffer = { sampleRate: 48000 } as AudioBuffer;
  const clip = (id: string, change: Partial<AudioClip> | { midiNotes: unknown } = {}) =>
    ({ id, start: 0, duration: 1, offset: 0, sourceDuration: 1, ...change }) as TrackClip;
  const track = (...clips: TrackClip[]) => ({ clips }) as Pick<ClipTrack, 'clips'>;
  const text = (id: string) =>
    `[waveform-playlist] Clip "${id}" has no audio data or waveform data: it is drawn blank`;
  const told = () => vi.mocked(console.warn).mock.calls.map(([message]) => message);

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('tells of the clips with no audio, no usable peaks and no notes, on every track', () => {
    const ids = warnClipsWithNothingToDraw([
      track(clip('none'), clip('audio', { audioBuffer }), clip('peaks', { waveformData: peaks() })),
      track(clip('midi', { midiNotes: [] }), clip('broken', { waveformData: peaks({ scale: 0 }) })),
      // Plain JavaScript: null notes are none.
      track(clip('nulls', { midiNotes: null, audioBuffer: null } as never)),
    ]);
    expect(told()).toEqual([text('none'), text('broken'), text('nulls')]);
    expect([...ids]).toEqual(['none', 'broken', 'nulls']);
  });

  it('tells of a clip once while it has nothing, and again after it had something', () => {
    const first = warnClipsWithNothingToDraw([track(clip('a'))]);
    const edited = warnClipsWithNothingToDraw([track(clip('a', { start: 1 }), clip('b'))], first);
    expect(told()).toEqual([text('a'), text('b')]);
    expect([...first]).toEqual(['a']);

    const loaded = warnClipsWithNothingToDraw(
      [track(clip('a', { audioBuffer }), clip('b'))],
      edited
    );
    warnClipsWithNothingToDraw([track(clip('a'), clip('b'))], loaded);
    expect(told()).toEqual([text('a'), text('b'), text('a')]);
  });

  describe('in production', () => {
    /** A track that says when its clips are read. */
    const unread = {
      get clips(): never {
        throw new Error('the clips were read');
      },
    };
    const before = new Set(['before']);

    it('writes nothing, looks at no clip and returns what it was given', () => {
      vi.stubEnv('NODE_ENV', 'production');
      expect(warnClipsWithNothingToDraw([unread], before)).toBe(before);
      expect([...warnClipsWithNothingToDraw([unread])]).toEqual([]);
      expect(console.warn).not.toHaveBeenCalled();
    });

    it('nor on a page with no process', () => {
      vi.stubGlobal('process', undefined);
      try {
        expect(warnClipsWithNothingToDraw([unread], before)).toBe(before);
      } finally {
        vi.unstubAllGlobals();
      }
      expect(console.warn).not.toHaveBeenCalled();
    });
  });
});
