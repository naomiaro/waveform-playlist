import { describe, it, expect, vi } from 'vitest';
import {
  createClipFromSeconds,
  createClipFromTicks,
  createTrack,
  isLoadingClip,
} from '../types/clip';
import type { AudioClip, ArrangementTrack, WaveformDataObject } from '../types/clip';
import { clipDurationUnits, clipTimeUnits } from '../clipTime';

function fakeBuffer(duration: number, sampleRate = 48000): AudioBuffer {
  return {
    duration,
    sampleRate,
    length: Math.round(duration * sampleRate),
    numberOfChannels: 1,
  } as unknown as AudioBuffer;
}

function peaks(duration: number, sampleRate = 44100): WaveformDataObject {
  return { sample_rate: sampleRate, duration } as unknown as WaveformDataObject;
}

describe('createClipFromSeconds', () => {
  it('generates a different id for each call', () => {
    const a = createClipFromSeconds({ start: 0, sourceDuration: 1 });
    const b = createClipFromSeconds({ start: 0, sourceDuration: 1 });
    expect(a.id).toBeTruthy();
    expect(a.id).not.toBe(b.id);
  });

  it('keeps the times it is given, as seconds', () => {
    const clip = createClipFromSeconds({
      start: 1.25,
      duration: 0.1 + 0.2,
      offset: 0.5,
      sourceDuration: 10,
    });
    expect(clip.start).toBe(1.25);
    expect(clip.duration).toBe(0.1 + 0.2);
    expect(clip.offset).toBe(0.5);
    expect(clip.sourceDuration).toBe(10);
  });

  it('holds no sample count and no sample rate', () => {
    const clip = createClipFromSeconds({ start: 1, audioBuffer: fakeBuffer(2) });
    for (const name of [
      'startSample',
      'durationSamples',
      'offsetSamples',
      'sourceDurationSamples',
      'sampleRate',
    ]) {
      expect(name in clip).toBe(false);
    }
  });

  it('defaults: offset 0, gain 1, the whole source', () => {
    const clip = createClipFromSeconds({ start: 0, sourceDuration: 4 });
    expect(clip.offset).toBe(0);
    expect(clip.gain).toBe(1);
    expect(clip.duration).toBe(4);
  });

  it("the source's length is the buffer's duration, before an explicit one and the peaks'", () => {
    const audioBuffer = fakeBuffer(2);
    expect(
      createClipFromSeconds({ start: 0, audioBuffer, sourceDuration: 9, waveformData: peaks(2) })
        .sourceDuration
    ).toBe(2);
    expect(
      createClipFromSeconds({ start: 0, sourceDuration: 9, waveformData: peaks(3) }).sourceDuration
    ).toBe(9);
    expect(createClipFromSeconds({ start: 0, waveformData: peaks(3) }).sourceDuration).toBe(3);
  });

  it('throws when nothing says how long the source is', () => {
    expect(() => createClipFromSeconds({ start: 0, duration: 1 })).toThrow(
      'sourceDuration is required'
    );
  });

  it('warns when peaks and decoded audio are at different rates', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      createClipFromSeconds({
        start: 0,
        name: 'Kick',
        audioBuffer: fakeBuffer(2, 48000),
        waveformData: peaks(2, 44100),
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.lastCall?.[0]).toMatch(/Kick.*44100.*48000/);
      warn.mockClear();
      createClipFromSeconds({
        start: 0,
        audioBuffer: fakeBuffer(2, 44100),
        waveformData: peaks(2, 44100),
      });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('passes through the optional properties', () => {
    const fadeIn = { duration: 0.5, type: 'linear' as const };
    const fadeOut = { duration: 1.0, type: 'sCurve' as const };
    const midiNotes = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
    const clip = createClipFromSeconds({
      start: 0,
      sourceDuration: 1,
      startTick: 960,
      gain: 0.5,
      name: 'Test',
      color: '#ff0000',
      fadeIn,
      fadeOut,
      midiNotes,
      midiChannel: 9,
      midiProgram: 0,
    });
    expect(clip.startTick).toBe(960);
    expect(clip.gain).toBe(0.5);
    expect(clip.name).toBe('Test');
    expect(clip.color).toBe('#ff0000');
    expect(clip.fadeIn).toBe(fadeIn);
    expect(clip.fadeOut).toBe(fadeOut);
    expect(clip.midiNotes).toBe(midiNotes);
    expect(clip.midiChannel).toBe(9);
    expect(clip.midiProgram).toBe(0);
  });

  it('leaves startTick undefined when not provided', () => {
    expect(createClipFromSeconds({ start: 0, sourceDuration: 1 }).startTick).toBeUndefined();
  });

  it('carries src when given, and has no src key otherwise', () => {
    expect(createClipFromSeconds({ start: 0, sourceDuration: 1, src: 'a.mp3' }).src).toBe('a.mp3');
    const blob = new Blob(['x']);
    expect(createClipFromSeconds({ start: 0, sourceDuration: 1, src: blob }).src).toBe(blob);
    expect('src' in createClipFromSeconds({ start: 0, sourceDuration: 1 })).toBe(false);
  });
});

describe('createClipFromTicks', () => {
  it('refuses an old option of 0, which is a value', () => {
    const options = { startTick: 0, bpm: 120, ppqn: 960, sourceDuration: 2, offsetSamples: 0 };
    expect(() => createClipFromTicks(options)).toThrow(TypeError);
  });

  it.each([undefined, null])(
    'an old option that is %s is not given, and is not refused',
    (value) => {
      const options = {
        startTick: 0,
        bpm: 120,
        ppqn: 960,
        sourceDuration: 2,
        durationSamples: value,
      };
      expect(createClipFromTicks(options).duration).toBe(2);
    }
  );

  it.each(['durationSamples', 'offsetSamples', 'sourceDurationSamples'])(
    'refuses the old option %s, which would be left unread',
    (name) => {
      const options = { startTick: 0, bpm: 120, ppqn: 960, sourceDuration: 2, [name]: 48000 };
      expect(() => createClipFromTicks(options)).toThrow(
        new TypeError(
          `createClipFromTicks: ${name} is no longer an option; pass duration, offset and sourceDuration in seconds`
        )
      );
    }
  );

  it('keeps startTick and derives start in seconds from bpm and ppqn', () => {
    // 1920 ticks at 960 ppqn and 120 bpm: two beats, one second.
    const clip = createClipFromTicks({ startTick: 1920, bpm: 120, ppqn: 960, sourceDuration: 4 });
    expect(clip.startTick).toBe(1920);
    expect(clip.start).toBe(1);
    expect(clip.duration).toBe(4);
  });

  it('takes duration, offset and sourceDuration in seconds', () => {
    const clip = createClipFromTicks({
      startTick: 0,
      bpm: 120,
      ppqn: 960,
      duration: 1.5,
      offset: 0.25,
      sourceDuration: 4,
    });
    expect(clip.duration).toBe(1.5);
    expect(clip.offset).toBe(0.25);
    expect(clip.sourceDuration).toBe(4);
  });

  it('uses the ticksToSeconds callback, before bpm and ppqn', () => {
    const clip = createClipFromTicks({
      startTick: 960,
      ticksToSeconds: (tick) => tick / 100,
      bpm: 120,
      ppqn: 960,
      sourceDuration: 1,
    });
    expect(clip.start).toBe(9.6);
  });

  it('needs no sample rate', () => {
    const clip = createClipFromTicks({
      startTick: 960,
      bpm: 120,
      ppqn: 960,
      midiNotes: [],
      sourceDuration: 2,
    });
    expect(clip.start).toBe(0.5);
  });

  it('throws when neither ticksToSeconds nor bpm and ppqn are given', () => {
    expect(() => createClipFromTicks({ startTick: 0, sourceDuration: 1 })).toThrow(
      'either ticksToSeconds callback or both bpm and ppqn are required'
    );
  });

  it('throws when startTick is negative', () => {
    expect(() =>
      createClipFromTicks({ startTick: -1, bpm: 120, ppqn: 960, sourceDuration: 1 })
    ).toThrow('startTick must be non-negative');
  });
});

describe('createTrack', () => {
  it('generates a unique ID', () => {
    const track = createTrack({ name: 'Track 1' });
    expect(track.id).toBeTruthy();
    expect(typeof track.id).toBe('string');
  });

  it('generates different IDs for each call', () => {
    const track1 = createTrack({ name: 'Track 1' });
    const track2 = createTrack({ name: 'Track 2' });
    expect(track1.id).not.toBe(track2.id);
  });

  it('applies default values', () => {
    const track = createTrack({ name: 'Track 1' });
    expect(track.name).toBe('Track 1');
    expect(track.clips).toEqual([]);
    expect(track.muted).toBe(false);
    expect(track.soloed).toBe(false);
    expect(track.volume).toBe(1.0);
    expect(track.pan).toBe(0);
  });

  it('uses explicit values over defaults', () => {
    const clips = [createClipFromSeconds({ start: 0, sourceDuration: 1 })];
    const track = createTrack({
      name: 'Bass',
      clips,
      muted: true,
      soloed: true,
      volume: 0.8,
      pan: -0.5,
      color: '#0000ff',
      height: 200,
    });
    expect(track.name).toBe('Bass');
    expect(track.clips).toBe(clips);
    expect(track.muted).toBe(true);
    expect(track.soloed).toBe(true);
    expect(track.volume).toBe(0.8);
    expect(track.pan).toBe(-0.5);
    expect(track.color).toBe('#0000ff');
    expect(track.height).toBe(200);
  });
});

describe('isLoadingClip: a clip that names a src and has no audio or notes', () => {
  const times = { start: 0, duration: 1, offset: 0, sourceDuration: 1, gain: 1 };

  it('is true for a clip with a src and nothing else', () => {
    expect(isLoadingClip({ id: 'c', src: 'a.mp3' })).toBe(true);
  });

  it('is true for a clip with a src, peaks and no audio: its audio is fetched', () => {
    expect(isLoadingClip({ id: 'c', src: 'a.mp3', ...times, waveformData: peaks(1) })).toBe(true);
  });

  it('is false for a clip with a src and its audio', () => {
    const clip: AudioClip = { id: 'c', src: 'a.mp3', ...times, audioBuffer: fakeBuffer(1) };
    expect(isLoadingClip(clip)).toBe(false);
  });

  it('is false for a MIDI clip that names a src, also with no notes in it', () => {
    expect(isLoadingClip({ id: 'c', src: 'a.mid', ...times, midiNotes: [] })).toBe(false);
  });

  it('is false for a clip with peaks, no audio and no src: a loaded clip without audio', () => {
    expect(isLoadingClip({ id: 'c', ...times, waveformData: peaks(1) })).toBe(false);
  });

  it('a null audioBuffer or src (plain JavaScript) is one not given', () => {
    const noAudio = { id: 'c', src: 'a.mp3', ...times, audioBuffer: null };
    expect(isLoadingClip(noAudio as unknown as AudioClip)).toBe(true);
    const noSrc = { id: 'c', src: null, ...times };
    expect(isLoadingClip(noSrc as unknown as AudioClip)).toBe(false);
  });

  it('a ClipTrack is assignable to ArrangementTrack', () => {
    const t: ArrangementTrack = createTrack({ name: 'x', clips: [] });
    expect(t.clips).toEqual([]);
  });
});

describe('createClipFromSeconds without a duration plays the rest of the source (#1065)', () => {
  it('after an offset, from sourceDuration', () => {
    const clip = createClipFromSeconds({ start: 0, offset: 1.5, sourceDuration: 4 });
    expect(clip.duration).toBe(2.5);
    expect(clip.offset + clip.duration).toBe(clip.sourceDuration);
  });

  it('after an offset, from the buffer and from the peaks', () => {
    expect(
      createClipFromSeconds({ start: 0, offset: 3, audioBuffer: fakeBuffer(10) }).duration
    ).toBe(7);
    expect(createClipFromSeconds({ start: 0, offset: 2, waveformData: peaks(8) }).duration).toBe(6);
  });

  it('the rest is counted on the grid, so the clip ends at the end of its source', () => {
    // 0.3 - 0.1 is 0.19999999999999998 as doubles; on the grid it is 0.2.
    const clip = createClipFromSeconds({ start: 0, offset: 0.1, sourceDuration: 0.3 });
    expect(clip.duration).toBe(0.2);
    expect(clipTimeUnits(clip.offset) + clipDurationUnits(clip)).toBe(clipTimeUnits(0.3));
  });

  it.each([
    ['at', 4],
    ['past', 5],
    ['less than a unit before', 4 - 1e-12],
  ])('an offset %s the end of the source, with no duration, is refused', (_name, offset) => {
    expect(() => createClipFromSeconds({ start: 0, offset, sourceDuration: 4 })).toThrow(
      new RangeError(
        `createClipFromSeconds: offset ${offset} is at or past the end of the source (4 s); ` +
          'give a duration, or an offset inside the source'
      )
    );
  });

  it('createClipFromTicks names itself when it refuses', () => {
    expect(() =>
      createClipFromTicks({ startTick: 0, bpm: 120, ppqn: 960, offset: 5, sourceDuration: 5 })
    ).toThrow(/^createClipFromTicks: offset 5 is at or past the end of the source/);
  });

  describe('a given duration that runs past the source is refused (#1093)', () => {
    it('throws a RangeError naming the factory and the numbers', () => {
      expect(() =>
        createClipFromSeconds({ start: 0, offset: 2, duration: 10, sourceDuration: 10 })
      ).toThrow(
        new RangeError(
          'createClipFromSeconds: the end in the source (offset + duration) is past the end of ' +
            'the source (10 s): offset 2 + duration 10; give a shorter duration, or none to play ' +
            'the rest of the source'
        )
      );
      expect(() =>
        createClipFromSeconds({ start: 0, offset: 5, duration: 1, sourceDuration: 4 })
      ).toThrow(RangeError);
    });

    it('createClipFromTicks names itself', () => {
      expect(() =>
        createClipFromTicks({
          startTick: 0,
          bpm: 120,
          ppqn: 960,
          offset: 1,
          duration: 4,
          sourceDuration: 4,
        })
      ).toThrow(/^createClipFromTicks: the end in the source/);
    });

    it('reads the length from the start to the end on the grid, as the arrangement does', () => {
      const U = 282_240_000;
      // On the margin at start 0; one unit past it at a start between two units.
      const duration = 1 + (U / 44100 + 0.2) / U;
      expect(() => createClipFromSeconds({ start: 0, duration, sourceDuration: 1 })).not.toThrow();
      expect(() => createClipFromSeconds({ start: 0.4 / U, duration, sourceDuration: 1 })).toThrow(
        RangeError
      );
    });

    it('reads the source from an audioBuffer before sourceDuration', () => {
      const audioBuffer = { duration: 3, sampleRate: 48000 } as AudioBuffer;
      expect(() =>
        createClipFromSeconds({ audioBuffer, start: 0, duration: 4, sourceDuration: 10 })
      ).toThrow(/past the end of the source \(3 s\)/);
    });

    it('a duration that ends at the source end, or a sample at 44100 Hz past it, is kept', () => {
      const atEnd = createClipFromSeconds({ start: 0, offset: 2, duration: 8, sourceDuration: 10 });
      expect(atEnd.duration).toBe(8);
      // The source's length less the offset, computed in seconds: rounding
      // stays inside the margin.
      const source = 10.000020833;
      const offset = 2.1;
      expect(
        createClipFromSeconds({
          start: 0.123456789,
          offset,
          duration: source - offset,
          sourceDuration: source,
        }).duration
      ).toBe(source - offset);
      expect(() =>
        createClipFromSeconds({ start: 0, offset: 2, duration: 8 + 1 / 44100, sourceDuration: 10 })
      ).not.toThrow();
      expect(() =>
        createClipFromSeconds({ start: 0, offset: 2, duration: 8 + 2 / 44100, sourceDuration: 10 })
      ).toThrow(RangeError);
    });
  });

  it('a duration that is given is kept', () => {
    const clip = createClipFromSeconds({ start: 0, offset: 3, duration: 1, sourceDuration: 10 });
    expect(clip.duration).toBe(1);
  });

  it('createClipFromTicks too', () => {
    const clip = createClipFromTicks({
      startTick: 0,
      bpm: 120,
      ppqn: 960,
      offset: 1,
      sourceDuration: 5,
    });
    expect(clip.duration).toBe(4);
  });
});

describe('clip times end at 2^22 seconds (#1066)', () => {
  it.each([
    [
      'start',
      { start: 2 ** 22, duration: 1, sourceDuration: 1 },
      'start must be less than 4194304 seconds (2^22, about 48 days), got 4194304',
    ],
    [
      'offset',
      { start: 0, offset: 2 ** 22, duration: 1, sourceDuration: 2 ** 24 },
      'offset must be less than 4194304 seconds (2^22, about 48 days), got 4194304',
    ],
    [
      'end',
      { start: 2 ** 22 - 1, duration: 1, sourceDuration: 1 },
      'the end (start + duration) must be less than 4194304 seconds (2^22, about 48 days), got 4194304',
    ],
    [
      'source end',
      { start: 0, offset: 2 ** 22 - 1, duration: 1, sourceDuration: 2 ** 24 },
      'the end in the source (offset + duration) must be less than 4194304 seconds (2^22, about 48 days), got 4194304',
    ],
    // The end of a default duration: the rest of a source as long as the limit.
    [
      'default end',
      { start: 1, sourceDuration: 2 ** 22 },
      'the end (start + duration) must be less than 4194304 seconds (2^22, about 48 days), got 4194305',
    ],
  ])('refuses a %s at the limit with a RangeError', (_name, options, message) => {
    expect(() => createClipFromSeconds(options)).toThrow(
      new RangeError('createClipFromSeconds: ' + message)
    );
  });

  it('accepts times just below the limit', () => {
    const clip = createClipFromSeconds({
      start: 2 ** 22 - 2,
      offset: 2 ** 22 - 2,
      duration: 1,
      sourceDuration: 2 ** 22,
    });
    expect(clip.start + clip.duration).toBe(2 ** 22 - 1);
  });

  it('createClipFromTicks refuses a tick whose time is at the limit', () => {
    expect(() =>
      createClipFromTicks({ startTick: 2 ** 22, bpm: 60, ppqn: 1, duration: 1, sourceDuration: 1 })
    ).toThrow(
      new RangeError(
        'createClipFromTicks: start must be less than 4194304 seconds (2^22, about 48 days), got 4194304'
      )
    );
  });

  it('leaves a value that is not a number to the arrangement', () => {
    expect(() => createClipFromSeconds({ start: NaN, sourceDuration: 1 })).not.toThrow();
  });
});
