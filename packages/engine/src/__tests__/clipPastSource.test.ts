/**
 * A clip plays a part of its source and never runs past its end (#1093): the
 * arrangement refuses a loaded clip whose `offset + duration` passes the
 * length of its source by more than a sample at 44100 Hz, and no edit of a
 * clip it holds makes one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  CLIP_TIME_UNITS_PER_SECOND,
  clipRunsPastSource,
  clipTimeUnits,
  createClipFromSeconds,
  createMidiClip,
  createTrack,
} from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, MidiClip } from '@waveform-playlist/core';
import { createArrangement } from '../index';
import { splitClip } from '../operations/clipOperations';
import { steadyTempo } from './helpers/tempo';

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

  it('reads the source from its owner: the audio, sourceDuration, the peaks (#1096)', () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const fromAudio = { ...pastSource({ offset: 2, audioBuffer }), sourceDuration: undefined };
    expect(() =>
      createArrangement({ tracks: [trackOf([fromAudio as unknown as AudioClip])] })
    ).toThrow(/past the end of the source \(3 s\)/);
    // A declared length longer than the audio is not the source: the audio is.
    expect(() =>
      createArrangement({ tracks: [trackOf([pastSource({ offset: 2, audioBuffer })])] })
    ).toThrow(/past the end of the source \(3 s\)/);

    const waveformData = { duration: 4, sample_rate: 48000 } as AudioClip['waveformData'];
    const fromPeaks = { ...pastSource({ offset: 3, waveformData }), sourceDuration: undefined };
    expect(() =>
      createArrangement({ tracks: [trackOf([fromPeaks as unknown as AudioClip])] })
    ).toThrow(/past the end of the source \(4 s\)/);
  });

  it("a declared length beside a buffer is replaced by the buffer's, longer or shorter", () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const longer = pastSource({ offset: 0, duration: 2, audioBuffer });
    const shorter = { ...pastSource({ offset: 0, duration: 1, audioBuffer }), sourceDuration: 2 };
    for (const clip of [longer, shorter]) {
      const arrangement = createArrangement({ tracks: [trackOf([clip])] });
      expect((arrangement.getTracks()[0].clips[0] as AudioClip).sourceDuration).toBe(3);
    }
  });

  it("the halves of a split carry the buffer's length", () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const arrangement = createArrangement({
      tracks: [trackOf([pastSource({ offset: 0, duration: 3, audioBuffer })])],
    });
    arrangement.splitClip('c', 1);
    const halves = arrangement.getTracks()[0].clips as AudioClip[];
    expect(halves.map((h) => [h.offset, h.duration, h.sourceDuration])).toEqual([
      [0, 1, 3],
      [1, 2, 3],
    ]);
    expect(halves.every((h) => h.audioBuffer === audioBuffer)).toBe(true);
  });

  it('a null sourceDuration beside a buffer', () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const clip = { ...pastSource({ offset: 0, audioBuffer }), sourceDuration: null };
    const arrangement = createArrangement({ tracks: [trackOf([clip as unknown as AudioClip])] });
    expect((arrangement.getTracks()[0].clips[0] as AudioClip).sourceDuration).toBe(3);
  });

  it('without a buffer the declared length is kept', () => {
    const waveformData = { duration: 4, sample_rate: 48000 } as AudioClip['waveformData'];
    const clip = pastSource({ offset: 0, duration: 2, sourceDuration: 3, waveformData });
    const arrangement = createArrangement({ tracks: [trackOf([clip])] });
    expect((arrangement.getTracks()[0].clips[0] as AudioClip).sourceDuration).toBe(3);
  });

  it('peaks of no usable length: the clip stores its end in the source', () => {
    for (const duration of [NaN, Infinity]) {
      const waveformData = { duration, sample_rate: 48000 } as AudioClip['waveformData'];
      const clip = {
        ...pastSource({ offset: 1, duration: 2, waveformData }),
        sourceDuration: undefined,
      };
      const arrangement = createArrangement({ tracks: [trackOf([clip as unknown as AudioClip])] });
      expect((arrangement.getTracks()[0].clips[0] as AudioClip).sourceDuration).toBe(3);
      arrangement.trimClip('c', 'right', 5);
      expect(arrangement.getTracks()[0].clips[0].duration).toBe(2);
      expect(() => arrangement.setTracks(arrangement.getTracks())).not.toThrow();
    }
  });

  it("undo restores the buffer's length", () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const arrangement = createArrangement({
      tracks: [trackOf([pastSource({ offset: 0, duration: 2, audioBuffer })])],
    });
    arrangement.trimClip('c', 'right', -0.5);
    arrangement.undo();
    const clip = arrangement.getTracks()[0].clips[0] as AudioClip;
    expect([clip.duration, clip.sourceDuration]).toEqual([2, 3]);
    expect(() => arrangement.setTracks(arrangement.getTracks())).not.toThrow();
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
      arrangement.splitClip(clips[clips.length - 1].id, at);
    }
    expect(arrangement.getTracks()[0].clips).toHaveLength(4);
    expect(() => arrangement.setTracks(arrangement.getTracks())).not.toThrow();
  });

  it('the splitClip operation on a plain-JS clip with a buffer and no sourceDuration reads the buffer', () => {
    const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
    const plain = { ...pastSource({ offset: 0, audioBuffer }), sourceDuration: undefined };
    const { left, right } = splitClip(plain as unknown as AudioClip, 1, steadyTempo());
    expect([left.sourceDuration, right.sourceDuration]).toEqual([3, 3]);
    expect(right.audioBuffer).toBe(audioBuffer);
  });

  it('a clip with no source length at all gets offset + duration, and is taken', () => {
    const bare = { ...pastSource(), sourceDuration: undefined } as unknown as AudioClip;
    const arrangement = createArrangement({ tracks: [trackOf([bare])] });
    expect((arrangement.getTracks()[0].clips[0] as AudioClip).sourceDuration).toBe(11);
  });

  it('a clip with no source length gets its end in the source counted from the parts (#1064)', () => {
    const U = CLIP_TIME_UNITS_PER_SECOND;
    // 0.3 of a unit past 9 s and past 2 s: the unit of their sum is one past
    // 11 s, the parts (the offset's unit and the length on the grid) are 11 s.
    const offset = 9 + 0.3 / U;
    const duration = 2 + 0.3 / U;
    expect(clipTimeUnits(offset + duration)).toBe(11 * U + 1);
    const bare = { ...pastSource({ offset, duration }), sourceDuration: undefined };
    const arrangement = createArrangement({ tracks: [trackOf([bare as unknown as AudioClip])] });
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

describe('a right trim stops at the end of the audio (#1096)', () => {
  const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;

  it('when the declared length is longer', () => {
    const clip = pastSource({ offset: 0.5, duration: 1, audioBuffer });
    const arrangement = createArrangement({ tracks: [trackOf([clip])] });
    expect(arrangement.constrainTrimDelta('c', 'right', 6)).toBe(1.5);
    arrangement.trimClip('c', 'right', 6);
    const edited = arrangement.getTracks()[0].clips[0] as AudioClip;
    expect([edited.offset + edited.duration, edited.sourceDuration]).toEqual([3, 3]);
  });

  it('when the declared length is shorter', () => {
    const clip = pastSource({ offset: 0.5, duration: 1, sourceDuration: 2, audioBuffer });
    const arrangement = createArrangement({ tracks: [trackOf([clip])] });
    arrangement.trimClip('c', 'right', 6);
    const edited = arrangement.getTracks()[0].clips[0] as AudioClip;
    expect(edited.offset + edited.duration).toBe(3);
  });
});

describe('a MIDI clip takes no audioBuffer (#1096)', () => {
  const audioBuffer = { duration: 3, sampleRate: 48000, length: 144000 } as AudioBuffer;
  const midiTrack = (clips: MidiClip[]): ClipTrack => ({
    ...createTrack({ name: 't', kind: 'midi', clips }),
    id: 't',
  });
  // `fields` may hold what only plain JavaScript can give a MIDI clip.
  const midiClip = (fields: object = {}): MidiClip =>
    ({
      ...createMidiClip({ midiNotes: [], duration: 2 }),
      sourceDuration: 4,
      id: 'c',
      ...fields,
    }) as MidiClip;
  const REFUSAL = new TypeError(
    '[waveform-playlist] Track "t", clip "c": a MIDI clip takes no audioBuffer; its notes are its source'
  );

  it('is refused on every way in', () => {
    const withBuffer = midiClip({ audioBuffer });
    expect(() => createArrangement({ tracks: [midiTrack([withBuffer])] })).toThrow(REFUSAL);
    const arrangement = createArrangement();
    expect(() => arrangement.setTracks([midiTrack([withBuffer])])).toThrow(REFUSAL);
    expect(() => arrangement.addTrack(midiTrack([withBuffer]))).toThrow(REFUSAL);
    arrangement.addTrack(midiTrack([]));
    expect(() => arrangement.updateTrack('t', (t) => ({ ...t, clips: [withBuffer] }))).toThrow(
      REFUSAL
    );
    expect(() => arrangement.addClip('t', withBuffer)).toThrow(REFUSAL);
  });

  it('addClip of a MIDI clip with a buffer changes nothing', () => {
    const arrangement = createArrangement({ tracks: [midiTrack([])] });
    const before = arrangement.getTracks();
    expect(() => arrangement.addClip('t', midiClip({ audioBuffer }))).toThrow(TypeError);
    expect(arrangement.getTracks()).toBe(before);
    expect(arrangement.canUndo).toBe(false);
  });

  it('a null audioBuffer on a MIDI clip is not given', () => {
    const clip = midiClip({ audioBuffer: null as unknown as undefined });
    const arrangement = createArrangement({ tracks: [midiTrack([clip])] });
    // Worked out from its notes and its window, not the 4 it was given.
    expect((arrangement.getTracks()[0].clips[0] as MidiClip).sourceDuration).toBe(2);
  });
});

// The random edits run 40 and 200 seeds of 60 edits: a quarter of a second
// here, and over 5 s (vitest's default limit) in one CI run, for a reason not
// measured (#1138).
describe('no edit makes a clip that runs past its source (#1093)', { timeout: 60_000 }, () => {
  // Random edits try to split clips too short to split, and the engine warns on
  // each (about 1,100 warnings in the two tests), which vitest writes through its
  // reporter (#1138). They are kept out of the output, and each test checks that
  // every one of them is that warning, so no other warning goes unseen.
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    const calls = warn.mock.calls;
    vi.restoreAllMocks();
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(String(call[0])).toMatch(
        /^\[waveform-playlist\/engine\] splitClip: cannot split clip /
      );
    }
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
          arrangement.trimClip(clip.id, 'right', (next() - 0.2) * 30);
        } else if (pick < 0.55) {
          arrangement.trimClip(clip.id, 'left', (next() - 0.8) * 30);
        } else if (pick < 0.8) {
          arrangement.splitClip(clip.id, clip.start + next() * clip.duration);
        } else {
          arrangement.moveClip(clip.id, (next() - 0.5) * 10);
        }
        for (const c of arrangement.getTracks()[0].clips as AudioClip[]) {
          expect(clipRunsPastSource(c, c.sourceDuration), `seed ${seed}, step ${step}`).toBe(false);
        }
      }
      // What the arrangement holds, given to it again, is taken.
      expect(() => arrangement.setTracks(arrangement.getTracks())).not.toThrow();
    }
  });

  it('random edits of clips declared longer than their buffer never run past the buffer (#1096)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const next = random(seed);
      const clips = [0, 1, 2].map((i) => {
        const seconds = 5 + next() * 20;
        const audioBuffer = {
          duration: seconds,
          sampleRate: 48000,
          length: Math.round(seconds * 48000),
        } as AudioBuffer;
        const offset = next() * (seconds - 1);
        return {
          ...createClipFromSeconds({
            start: i * 40 + next() * 3,
            offset,
            duration: seconds - offset,
            audioBuffer,
          }),
          // What #1096's probe gave each clip: a declared length past its audio.
          sourceDuration: seconds + 2,
          id: `c${i}`,
        };
      });
      const arrangement = createArrangement({ tracks: [trackOf(clips)] });
      for (let step = 0; step < 60; step++) {
        const held = arrangement.getTracks()[0].clips as AudioClip[];
        const clip = held[Math.floor(next() * held.length)];
        const pick = next();
        if (pick < 0.3) {
          arrangement.trimClip(clip.id, 'right', (next() - 0.2) * 30);
        } else if (pick < 0.55) {
          arrangement.trimClip(clip.id, 'left', (next() - 0.8) * 30);
        } else if (pick < 0.8) {
          arrangement.splitClip(clip.id, clip.start + next() * clip.duration);
        } else {
          arrangement.moveClip(clip.id, (next() - 0.5) * 10);
        }
        for (const c of arrangement.getTracks()[0].clips as AudioClip[]) {
          expect(clipRunsPastSource(c, c.audioBuffer!.duration), `seed ${seed}, step ${step}`).toBe(
            false
          );
        }
      }
    }
  });
});
