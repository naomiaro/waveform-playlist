/**
 * A clip plays a part of its source and never runs past its end (#1093): the
 * arrangement refuses a loaded clip whose `offset + duration` passes the
 * length of its source by more than a sample at 44100 Hz, and no edit of a
 * clip it holds makes one.
 */
import { describe, it, expect } from 'vitest';
import { clipRunsPastSource, createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { createArrangement } from '../index';
import { splitClip } from '../operations/clipOperations';

const trackOf = (clips: AudioClip[], id = 't'): ClipTrack => ({
  ...createTrack({ name: id, clips }),
  id,
});

/** A clip of 2 s from a source of 10 s, its offset moved past what the factory allows. */
function pastSource(fields: Partial<AudioClip> = {}): AudioClip {
  return {
    ...createClipFromSeconds({ start: 0, duration: 2, sourceDuration: 10 }),
    id: 'c',
    offset: 9,
    ...fields,
  };
}

const MESSAGE =
  '[waveform-playlist] Track "t", clip "c": the end in the source (offset + duration) is past ' +
  'the end of the source (10 s): offset 9 + duration 2';

describe('the arrangement refuses a clip that runs past its source (#1093)', () => {
  it('on every way in, with nothing changed', () => {
    expect(() => createArrangement({ tracks: [trackOf([pastSource()])] })).toThrow(
      new RangeError(MESSAGE)
    );
    const arrangement = createArrangement();
    expect(() => arrangement.setTracks([trackOf([pastSource()])])).toThrow(RangeError);
    expect(() => arrangement.addTrack(trackOf([pastSource()]))).toThrow(RangeError);
    expect(arrangement.getTracks()).toEqual([]);

    arrangement.addTrack(trackOf([]));
    expect(() => arrangement.addClip('t', pastSource())).toThrow(RangeError);
    expect(() => arrangement.updateTrack('t', (t) => ({ ...t, clips: [pastSource()] }))).toThrow(
      RangeError
    );
    expect(arrangement.getTracks()[0].clips).toEqual([]);
  });

  it('reads the source as the arrangement will hold it: sourceDuration, the audio, the peaks', () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const fromAudio = { ...pastSource({ offset: 2, audioBuffer }), sourceDuration: undefined };
    expect(() =>
      createArrangement({ tracks: [trackOf([fromAudio as unknown as AudioClip])] })
    ).toThrow(/past the end of the source \(3 s\)/);

    const waveformData = { duration: 4, sample_rate: 48000 } as AudioClip['waveformData'];
    const fromPeaks = { ...pastSource({ offset: 3, waveformData }), sourceDuration: undefined };
    expect(() =>
      createArrangement({ tracks: [trackOf([fromPeaks as unknown as AudioClip])] })
    ).toThrow(/past the end of the source \(4 s\)/);
  });

  it('a given sourceDuration is the length judged, as the arrangement keeps it over the audio', () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const arrangement = createArrangement({
      tracks: [trackOf([pastSource({ offset: 2, audioBuffer })])],
    });
    expect((arrangement.getTracks()[0].clips[0] as AudioClip).sourceDuration).toBe(10);
  });

  it('a clip given a sourceDuration longer than its buffer can be split, as before', () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const arrangement = createArrangement({
      tracks: [trackOf([pastSource({ offset: 2, audioBuffer })])],
    });
    arrangement.splitClip('t', 'c', 1);
    const halves = arrangement.getTracks()[0].clips as AudioClip[];
    expect(halves.map((h) => [h.offset, h.duration, h.sourceDuration])).toEqual([
      [2, 1, 10],
      [3, 1, 10],
    ]);
    expect(halves.every((h) => h.audioBuffer === audioBuffer)).toBe(true);
  });

  it('at a start between two units, the length is read as an edit reads it, so a split passes', () => {
    const U = 282_240_000;
    const MARGIN = U / 44100;
    const start = 0.4 / U;
    const sourceDuration = 1;
    // Its length on the grid (start to end) is one unit more than its duration's unit.
    const over = {
      ...pastSource({ start, offset: 0, sourceDuration }),
      duration: 1 + (MARGIN + 0.2) / U,
    };
    expect(() => createArrangement({ tracks: [trackOf([over])] })).toThrow(RangeError);
    const atMargin = { ...over, duration: 1 + (MARGIN - 1 + 0.2) / U };
    const arrangement = createArrangement({ tracks: [trackOf([atMargin])] });
    for (const at of [0.25, 0.5, 0.75]) {
      const { clips } = arrangement.getTracks()[0];
      arrangement.splitClip('t', clips[clips.length - 1].id, at);
    }
    expect(arrangement.getTracks()[0].clips).toHaveLength(4);
    expect(() => arrangement.setTracks(arrangement.getTracks())).not.toThrow();
  });

  it('the splitClip operation on a plain-JS clip with a buffer and no sourceDuration reads the buffer', () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const plain = { ...pastSource({ offset: 0, audioBuffer }), sourceDuration: undefined };
    const { left, right } = splitClip(plain as unknown as AudioClip, 1);
    expect([left.sourceDuration, right.sourceDuration]).toEqual([3, 3]);
    expect(right.audioBuffer).toBe(audioBuffer);
  });

  it('a clip with no source length at all gets offset + duration, and is taken', () => {
    const bare = { ...pastSource(), sourceDuration: undefined } as unknown as AudioClip;
    const arrangement = createArrangement({ tracks: [trackOf([bare])] });
    expect((arrangement.getTracks()[0].clips[0] as AudioClip).sourceDuration).toBe(11);
  });

  it('a clip that ends at the source end, or within a sample at 44100 Hz past it, is taken', () => {
    expect(() =>
      createArrangement({ tracks: [trackOf([pastSource({ offset: 8 })])] })
    ).not.toThrow();
    expect(() =>
      createArrangement({ tracks: [trackOf([pastSource({ offset: 8 + 1 / 44100 })])] })
    ).not.toThrow();
    expect(() =>
      createArrangement({ tracks: [trackOf([pastSource({ offset: 8 + 2 / 44100 })])] })
    ).toThrow(RangeError);
  });
});

describe('right trims of clips backed by audio', () => {
  const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;

  it('limits an extension to the end of the buffer when the declared source is longer', () => {
    const clip = pastSource({ offset: 0.5, duration: 1, audioBuffer });
    const arrangement = createArrangement({ tracks: [trackOf([clip])] });

    arrangement.trimClip('t', 'c', 'right', 6);

    const edited = arrangement.getTracks()[0].clips[0] as AudioClip;
    expect(edited.offset + edited.duration).toBe(3);
    expect(edited.sourceDuration).toBe(10);
  });

  it('keeps a shorter declared source bound even when the buffer extends farther', () => {
    const clip = pastSource({ offset: 0.5, duration: 1, sourceDuration: 2, audioBuffer });
    const arrangement = createArrangement({ tracks: [trackOf([clip])] });

    arrangement.trimClip('t', 'c', 'right', 6);

    const edited = arrangement.getTracks()[0].clips[0] as AudioClip;
    expect(edited.offset + edited.duration).toBe(2);
  });

  it('allows an existing overhang to shrink without letting it grow', () => {
    const clip = pastSource({ offset: 2, duration: 2, audioBuffer });
    const arrangement = createArrangement({ tracks: [trackOf([clip])] });

    arrangement.trimClip('t', 'c', 'right', 1);
    expect((arrangement.getTracks()[0].clips[0] as AudioClip).duration).toBe(2);
    arrangement.trimClip('t', 'c', 'right', -0.5);
    expect((arrangement.getTracks()[0].clips[0] as AudioClip).duration).toBe(1.5);
  });
});

describe('no edit makes a clip that runs past its source (#1093)', () => {
  it('uses the MIDI source length even if the clip also carries an audio buffer', () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const clip = pastSource({ offset: 0, audioBuffer, midiNotes: [] });
    const track = { ...createTrack({ name: 'MIDI', kind: 'midi', clips: [clip] }), id: 't' };
    const arrangement = createArrangement({ tracks: [track] });

    expect(arrangement.constrainTrimDelta('t', 'c', 'right', 5)).toBe(5);
    arrangement.trimClip('t', 'c', 'right', 5);
    expect(arrangement.getTracks()[0].clips[0].duration).toBe(7);
  });

  // A small seeded generator (mulberry32), so a failure names the same steps on every run.
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it('random trims, splits and moves of clips that end at their source end', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const next = random(seed);
      // Starts and lengths that are not on the grid, and durations an app
      // computes in seconds as the source's length less the offset.
      const clips = [0, 1, 2].map((i) => {
        const sourceDuration = 5 + next() * 20 + 1 / 48000;
        const offset = next() * (sourceDuration - 1);
        return {
          ...createClipFromSeconds({
            start: i * 40 + next() * 3 + 0.5 / 282_240_000,
            offset,
            duration: sourceDuration - offset,
            sourceDuration,
          }),
          id: `c${i}`,
        };
      });
      const arrangement = createArrangement({ tracks: [trackOf(clips)] });
      for (let step = 0; step < 60; step++) {
        const held = arrangement.getTracks()[0].clips as AudioClip[];
        const clip = held[Math.floor(next() * held.length)];
        const pick = next();
        if (pick < 0.3) {
          arrangement.trimClip('t', clip.id, 'right', (next() - 0.2) * 30);
        } else if (pick < 0.55) {
          arrangement.trimClip('t', clip.id, 'left', (next() - 0.8) * 30);
        } else if (pick < 0.8) {
          arrangement.splitClip('t', clip.id, clip.start + next() * clip.duration);
        } else {
          arrangement.moveClip('t', clip.id, (next() - 0.5) * 10);
        }
        for (const c of arrangement.getTracks()[0].clips as AudioClip[]) {
          expect(clipRunsPastSource(c, c.sourceDuration), `seed ${seed}, step ${step}`).toBe(false);
        }
      }
      // What the arrangement holds, given to it again, is taken.
      expect(() => arrangement.setTracks(arrangement.getTracks())).not.toThrow();
    }
  });
});
