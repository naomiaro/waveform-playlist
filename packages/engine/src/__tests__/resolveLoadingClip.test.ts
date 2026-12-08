/**
 * A loading clip and its decoded audio become an AudioClip (#812, part 4).
 * The conversion rules are those of the first design (ported from the
 * provider-side resolveTracks); what is new is that a clip that cannot be
 * made is reported with a reason instead of being left out.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { LoadingClip, WaveformDataObject } from '@waveform-playlist/core';
import {
  CLIP_TIME_UNITS_PER_SECOND,
  clipDurationUnits,
  clipEndUnits,
  clipTimeSeconds,
  clipTimeUnits,
  isLoadingClip,
} from '@waveform-playlist/core';
import { fitArrivedClip, resolveLoadingClip } from '../arrangement/resolveLoadingClip';

const fakeBuffer = (sampleRate: number, length: number): AudioBuffer =>
  ({ sampleRate, length, duration: length / sampleRate, numberOfChannels: 1 }) as AudioBuffer;

const wd = (sample_rate: number, duration: number): WaveformDataObject =>
  ({ sample_rate, duration, scale: 256, length: 10, bits: 8, channels: 1 }) as WaveformDataObject;

/** Ten seconds at 44.1 kHz. */
const TEN_SECONDS = () => fakeBuffer(44100, 441000);

const clipOf = (result: ReturnType<typeof resolveLoadingClip>) => {
  if (!('clip' in result))
    throw new Error('not made: ' + ('unusable' in result ? result.unusable : result.removed));
  return result.clip;
};
const reasonOf = (result: ReturnType<typeof resolveLoadingClip>) => {
  if (!('unusable' in result)) throw new Error('a clip was made');
  return result.unusable;
};

afterEach(() => vi.restoreAllMocks());
const warnSpy = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

describe('resolveLoadingClip: a clip that can be made', () => {
  it('keeps the seconds as given, takes the source length from the buffer, keeps the id and carries the display fields', () => {
    const buffer = TEN_SECONDS();
    const w = wd(44100, 10);
    const fade = { duration: 0.1 } as never;
    const loading: LoadingClip = {
      id: 'c1',
      src: 'a.mp3',
      start: 1.5,
      offset: 0.5,
      duration: 2,
      name: 'Kick',
      gain: 0.5,
      fadeIn: fade,
      fadeOut: fade,
      color: '#f00',
      waveformData: w,
    };
    const clip = clipOf(resolveLoadingClip(loading, buffer));
    expect(clip).toMatchObject({
      id: 'c1',
      start: 1.5,
      offset: 0.5,
      duration: 2,
      sourceDuration: 10,
      src: 'a.mp3',
      name: 'Kick',
      gain: 0.5,
      fadeIn: fade,
      fadeOut: fade,
      color: '#f00',
      waveformData: w,
    });
    expect(clip.audioBuffer).toBe(buffer);
    expect(isLoadingClip(clip)).toBe(false);
  });

  it('defaults: start 0, offset 0, the duration is the rest of the buffer from the offset', () => {
    expect(clipOf(resolveLoadingClip({ id: 'c', src: 'a' }, TEN_SECONDS()))).toMatchObject({
      start: 0,
      offset: 0,
      duration: 10,
    });
    expect(
      clipOf(resolveLoadingClip({ id: 'c', src: 'a', offset: 1 }, TEN_SECONDS())).duration
    ).toBe(9);
  });

  it('a duration of null (plain JavaScript, JSON) is a duration that was not given', () => {
    const loading = { id: 'c', src: 'a', offset: 1, duration: null } as unknown as LoadingClip;
    expect(clipOf(resolveLoadingClip(loading, TEN_SECONDS())).duration).toBe(9);
  });

  it('cuts a duration past the end, with one warning naming the clip', () => {
    const warn = warnSpy();
    const loading: LoadingClip = { id: 'long-one', src: 'a', offset: 5, duration: 20 };
    const clip = clipOf(resolveLoadingClip(loading, TEN_SECONDS()));
    expect(clip.duration).toBe(5);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toBe(
      '[waveform-playlist] clip "long-one": duration runs past the end of the audio and was cut to it'
    );
  });

  it('warns once per loading-clip object, however often it is resolved', () => {
    const warn = warnSpy();
    const loading: LoadingClip = { id: 'c', src: 'a', offset: 5, duration: 20 };
    resolveLoadingClip(loading, TEN_SECONDS());
    resolveLoadingClip(loading, TEN_SECONDS());
    expect(warn).toHaveBeenCalledTimes(1);
    // Another object with the same fields is another clip.
    resolveLoadingClip({ ...loading }, TEN_SECONDS());
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('cuts a duration within one sample of the end silently', () => {
    const warn = warnSpy();
    // 441001 samples: one past the end
    const loading: LoadingClip = { id: 'c', src: 'a', duration: 441001 / 44100 };
    expect(clipOf(resolveLoadingClip(loading, TEN_SECONDS())).duration).toBe(10);
    expect(warn).not.toHaveBeenCalled();
  });

  it("reads the clip's end in the source from its parts, as the edits do (#1064)", () => {
    const U = CLIP_TIME_UNITS_PER_SECOND;
    // 0.3 of a unit past 10 s from a start 0.4 of a unit in: the duration's
    // own unit is the end of the buffer, the length on the grid one unit
    // more, so the clip is cut to the buffer's 10 s.
    const loading: LoadingClip = { id: 'c', src: 'a', start: 0.4 / U, duration: 10 + 0.3 / U };
    expect(clipTimeUnits(loading.duration as number)).toBe(10 * U);
    expect(clipDurationUnits({ start: 0.4 / U, duration: 10 + 0.3 / U })).toBe(10 * U + 1);
    expect(clipOf(resolveLoadingClip(loading, TEN_SECONDS())).duration).toBe(10);
  });

  it('counts the one sample a duration must reach on the length on the grid (#1064)', () => {
    const U = CLIP_TIME_UNITS_PER_SECOND;
    // At 48000 Hz a sample is 5,880 units. 2,939.7 units of duration are
    // 2,940 as a unit by themselves (half a sample, rounded up to one); from
    // a start 0.6 of a unit in, the length on the grid is 2,939, under half a
    // sample: the clip plays no sample of its source.
    const loading: LoadingClip = { id: 'c', src: 'a', start: 0.6 / U, duration: 2939.7 / U };
    expect(clipTimeUnits(loading.duration as number)).toBe(2940);
    expect(clipDurationUnits({ start: 0.6 / U, duration: 2939.7 / U })).toBe(2939);
    expect(reasonOf(resolveLoadingClip(loading, fakeBuffer(48000, 48000)))).toBe(
      'clip "c": duration is shorter than one sample'
    );
  });

  it('does not write to the loading clip', () => {
    const loading: LoadingClip = Object.freeze({ id: 'c', src: 'a', start: 1, duration: 2 });
    expect(clipOf(resolveLoadingClip(loading, TEN_SECONDS())).start).toBe(1);
  });
});

describe('resolveLoadingClip: a clip that cannot be made', () => {
  it.each([
    [
      'a zero duration',
      { duration: 0 },
      'duration must be a positive, finite number of seconds, got 0',
    ],
    [
      'a negative duration',
      { duration: -1 },
      'duration must be a positive, finite number of seconds, got -1',
    ],
    [
      'a NaN duration',
      { duration: NaN },
      'duration must be a positive, finite number of seconds, got NaN',
    ],
    [
      'an infinite duration',
      { duration: Infinity },
      'duration must be a positive, finite number of seconds, got Infinity',
    ],
    ['a duration under one sample', { duration: 1e-9 }, 'duration is shorter than one sample'],
    ['a negative start', { start: -1 }, 'start must be a finite number of seconds >= 0, got -1'],
    ['a NaN start', { start: NaN }, 'start must be a finite number of seconds >= 0, got NaN'],
    ['a negative offset', { offset: -1 }, 'offset must be a finite number of seconds >= 0, got -1'],
    [
      'a start at 2^22 s',
      { start: 2 ** 22 },
      'start must be less than 4194304 seconds (2^22, about 48 days), got 4194304',
    ],
    [
      'a start far past 2^22 s',
      { start: 1e300 },
      'start must be less than 4194304 seconds (2^22, about 48 days), got 1e+300',
    ],
    [
      'an offset at 2^22 s',
      { offset: 2 ** 22 },
      'offset must be less than 4194304 seconds (2^22, about 48 days), got 4194304',
    ],
  ])(
    '%s: unusable, with the reason and the clip named, and no warning',
    (_name, fields, reason) => {
      const warn = warnSpy();
      const loading: LoadingClip = { id: 'bad', src: 'a', ...fields };
      expect(reasonOf(resolveLoadingClip(loading, TEN_SECONDS()))).toBe(`clip "bad": ${reason}`);
      expect(warn).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['zero length', { length: 0, sampleRate: 44100 }],
    ['NaN length', { length: NaN, sampleRate: 44100 }],
    ['zero rate', { length: 100, sampleRate: 0 }],
    ['NaN rate', { length: 100, sampleRate: NaN }],
    ['infinite rate', { length: 100, sampleRate: Infinity }],
  ])('a buffer with %s: unusable, the buffer is empty', (_name, b) => {
    const result = resolveLoadingClip({ id: 'eb', src: 'a' }, fakeBuffer(b.sampleRate, b.length));
    expect(reasonOf(result)).toBe(
      'clip "eb": the decoded buffer is empty or has no usable sample rate'
    );
  });

  it('never throws: input from plain JavaScript that is not what the types say is unusable', () => {
    // No buffer at all (plain JavaScript): nothing to read a rate from.
    const result = resolveLoadingClip({ id: 'c', src: 'a' }, undefined as unknown as AudioBuffer);
    expect(reasonOf(result)).toBe(
      'clip "c": the decoded buffer is empty or has no usable sample rate'
    );
    // Whatever is thrown while the clip is made becomes the reason.
    const throwing = {
      id: 'c',
      src: 'a',
      get start(): number {
        throw new Error('boom');
      },
    } as LoadingClip;
    expect(reasonOf(resolveLoadingClip(throwing, TEN_SECONDS()))).toBe('clip "c": boom');
    // Fields that are not numbers at all.
    const odd = { id: 'c', src: 'a', start: 'soon' } as unknown as LoadingClip;
    expect(reasonOf(resolveLoadingClip(odd, TEN_SECONDS()))).toBe(
      'clip "c": start must be a finite number of seconds >= 0, got the string "soon"'
    );
  });
});

describe('resolveLoadingClip: nothing of the audio is left (#859)', () => {
  it.each([
    ['an offset past the end', { offset: 11 }],
    ['an offset at the end', { offset: 10 }],
    // The end of the audio is told before the duration is: nothing is left,
    // not a duration under one sample.
    ['an offset at the end, with a duration under one sample', { offset: 10, duration: 1e-9 }],
  ])('%s: the clip is to be removed, with the reason', (_label, fields) => {
    const loading = { id: 'c', src: 'a', ...fields } as LoadingClip;
    expect(resolveLoadingClip(loading, TEN_SECONDS())).toEqual({
      removed: 'clip "c": its offset is at or past the end of its audio',
    });
  });
});

describe('an arrived clip cut at its neighbour ends exactly there (#913)', () => {
  const U = CLIP_TIME_UNITS_PER_SECOND;
  const arrived = (start: number) => {
    const loading: LoadingClip = { id: 'L', src: 'x', start };
    return { loading, clip: clipOf(resolveLoadingClip(loading, fakeBuffer(48000, 96000))) };
  };

  it('a start between two grid units: the cut clip does not reach one unit into the neighbour', () => {
    const warn = warnSpy();
    const { loading, clip } = arrived(98.5 / U);
    const next = { id: 'n', start: clipTimeSeconds(clipTimeUnits(clip.start) + U), duration: 1 };
    const cut = clipOf(fitArrivedClip(loading, clip, [next]));
    expect(clipEndUnits(cut)).toBe(clipTimeUnits(next.start));
    warn.mockRestore();
  });

  it('a neighbour one unit after a start on a half unit: the cut clip is one unit long', () => {
    const warn = warnSpy();
    const { loading, clip } = arrived(0.5 / U);
    const next = { id: 'n', start: clipTimeSeconds(clipTimeUnits(clip.start) + 1), duration: 1 };
    const cut = clipOf(fitArrivedClip(loading, clip, [next]));
    expect(clipDurationUnits(cut)).toBe(1);
    expect(clipEndUnits(cut)).toBe(clipTimeUnits(next.start));
    warn.mockRestore();
  });

  it('an end at or past 2^22 s is not usable, as for a loaded clip (#1066)', () => {
    const result = resolveLoadingClip({ id: 'L', src: 'x', start: 2 ** 22 - 5 }, TEN_SECONDS());
    expect(reasonOf(result)).toBe(
      'clip "L": the end (start + duration) must be less than 4194304 seconds (2^22, about ' +
        '48 days), got 4194309'
    );
  });

  it('an end in the source at or past 2^22 s, after the rest of a long source, is not usable (#1066)', () => {
    // A source longer than the limit (a very low rate keeps the fake small).
    const long = fakeBuffer(1, 2 ** 22 + 100);
    const result = resolveLoadingClip({ id: 'L', src: 'x', start: 0, offset: 2 ** 22 - 5 }, long);
    expect(reasonOf(result)).toBe(
      'clip "L": the end in the source (offset + duration) must be less than 4194304 seconds ' +
        '(2^22, about 48 days), got 4194404'
    );
  });

  it('an end just below 2^22 s is made (#1066)', () => {
    const made = clipOf(
      resolveLoadingClip({ id: 'L', src: 'x', start: 2 ** 22 - 11 }, TEN_SECONDS())
    );
    expect(made.start + made.duration).toBe(2 ** 22 - 1);
  });
});
