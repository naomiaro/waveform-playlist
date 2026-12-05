/**
 * A clip's source length has one owner (#1096): its buffer when it has one,
 * else its declared `sourceDuration`, else its peaks. The factory, `audioTrack`
 * and the arrangement all read it through `clipSourceDuration`. A MIDI clip's
 * source is its notes, so a MIDI clip takes no buffer.
 */
import { describe, it, expect } from 'vitest';
import { clipSourceDuration } from '../clipTime';
import { createClipFromSeconds, createClipFromTicks } from '../types/clip';
import type { AudioClip, WaveformDataObject } from '../types/clip';
import { audioTrack } from '../audioTrack';

const buffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
const peaks = { duration: 4, sample_rate: 48000 } as WaveformDataObject;

describe('clipSourceDuration', () => {
  it('the buffer, else the declared length, else the peaks', () => {
    expect(
      clipSourceDuration({ audioBuffer: buffer, sourceDuration: 10, waveformData: peaks })
    ).toBe(3);
    expect(clipSourceDuration({ audioBuffer: buffer, sourceDuration: 2 })).toBe(3);
    expect(clipSourceDuration({ sourceDuration: 10, waveformData: peaks })).toBe(10);
    expect(clipSourceDuration({ waveformData: peaks })).toBe(4);
    expect(clipSourceDuration({})).toBeUndefined();
  });

  it('null is not given', () => {
    expect(
      clipSourceDuration({ audioBuffer: null, sourceDuration: null, waveformData: peaks })
    ).toBe(4);
    expect(clipSourceDuration({ audioBuffer: null, sourceDuration: 5 })).toBe(5);
  });
});

describe('the factory reads the source length from its owner', () => {
  it('stores the buffer length over a declared one, longer or shorter', () => {
    expect(
      createClipFromSeconds({ start: 0, audioBuffer: buffer, sourceDuration: 10 }).sourceDuration
    ).toBe(3);
    expect(
      createClipFromSeconds({ start: 0, audioBuffer: buffer, sourceDuration: 2 }).sourceDuration
    ).toBe(3);
  });

  it('audioTrack takes the buffer length over the peaks', () => {
    const track = audioTrack({ audioBuffer: buffer, waveformData: peaks, name: 'A' });
    expect((track.clips[0] as AudioClip).sourceDuration).toBe(3);
  });
});

describe('a MIDI clip takes no audioBuffer', () => {
  const midi = { midiNotes: [], sourceDuration: 4, audioBuffer: buffer };

  it('createClipFromSeconds refuses it', () => {
    expect(() => createClipFromSeconds({ start: 0, ...midi })).toThrow(
      new TypeError(
        'createClipFromSeconds: a MIDI clip takes no audioBuffer; its notes are its source'
      )
    );
  });

  it('createClipFromTicks refuses it', () => {
    expect(() => createClipFromTicks({ startTick: 0, bpm: 120, ppqn: 960, ...midi })).toThrow(
      new TypeError(
        'createClipFromTicks: a MIDI clip takes no audioBuffer; its notes are its source'
      )
    );
  });

  it('a null audioBuffer on a MIDI clip is not given', () => {
    const clip = createClipFromSeconds({
      start: 0,
      ...midi,
      audioBuffer: null as unknown as undefined,
    });
    expect(clip.sourceDuration).toBe(4);
  });
});
