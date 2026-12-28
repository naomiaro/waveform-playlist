import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  createClipFromSeconds,
  createClipFromTicks,
  createMidiClip,
  createTrack,
  isMidiClip,
  midiSourceSeconds,
  validMidiNotes,
} from '../index';
import type { AudioClip, LoadingClip, MidiClip, MidiNoteData, TrackClip } from '../index';

const note = (time: number, duration: number, more: Partial<MidiNoteData> = {}): MidiNoteData => ({
  midi: 60,
  name: 'C4',
  time,
  duration,
  velocity: 0.8,
  ...more,
});

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the two kinds of clip as types', () => {
  it('a clip with fields of both kinds does not compile', () => {
    const times = { id: 'c', start: 0, duration: 1, offset: 0, sourceDuration: 1 };
    // @ts-expect-error a MIDI clip has no audioBuffer
    const mixed: TrackClip = { ...times, gain: 1, midiNotes: [], audioBuffer: {} as AudioBuffer };
    // @ts-expect-error a MIDI clip has no gain
    const withGain: MidiClip = { ...times, midiNotes: [], gain: 1 };
    // @ts-expect-error a MIDI clip has no fades
    const withFade: MidiClip = { ...times, midiNotes: [], fadeIn: { duration: 1 } };
    // @ts-expect-error an audio clip has no MIDI channel
    const withChannel: AudioClip = { ...times, gain: 1, midiChannel: 1 };
    expect([mixed, withGain, withFade, withChannel]).toHaveLength(4);
  });

  it('midiNotes tells them apart', () => {
    const clip = createMidiClip({ midiNotes: [note(0, 1)] }) as TrackClip;
    if (clip.midiNotes != null) expectTypeOf(clip).toEqualTypeOf<MidiClip>();
    else expectTypeOf(clip).toEqualTypeOf<AudioClip>();
    expect(isMidiClip(clip)).toBe(true);
  });

  it('isMidiClip is false for an audio clip and a loading clip', () => {
    const loading: LoadingClip = { id: 'l', src: 'a.mp3' };
    expect(isMidiClip(loading)).toBe(false);
    expect(isMidiClip(createClipFromSeconds({ start: 0, sourceDuration: 1 }))).toBe(false);
    // An empty list is a MIDI clip; null from plain JavaScript is not.
    expect(isMidiClip(createMidiClip({ midiNotes: [] }))).toBe(true);
    expect(isMidiClip({ id: 'l', src: 'a.mp3', midiNotes: null } as unknown as LoadingClip)).toBe(
      false
    );
  });

  it('a track takes both kinds of clip as its type', () => {
    const track = createTrack({
      name: 't',
      kind: 'midi',
      clips: [createMidiClip({ midiNotes: [] })],
    });
    expectTypeOf(track.clips).toEqualTypeOf<readonly TrackClip[]>();
  });
});

describe('createMidiClip', () => {
  it('starts at 0 and is as long as its notes', () => {
    const notes = [note(0, 1), note(2, 1.5)];
    const clip = createMidiClip({
      midiNotes: notes,
      name: 'Bass',
      midiChannel: 3,
      midiProgram: 33,
    });
    expect(clip).toMatchObject({
      start: 0,
      offset: 0,
      duration: 3.5,
      sourceDuration: 3.5,
      name: 'Bass',
      midiChannel: 3,
      midiProgram: 33,
    });
    expect(clip.midiNotes).toEqual(notes);
    expect('gain' in clip).toBe(false);
  });

  it('plays the rest of the notes after its offset', () => {
    const clip = createMidiClip({ midiNotes: [note(0, 4)], start: 2, offset: 1 });
    expect(clip).toMatchObject({ start: 2, offset: 1, duration: 3, sourceDuration: 4 });
  });

  it('is 1 s long with no notes', () => {
    expect(createMidiClip({ midiNotes: [] })).toMatchObject({ duration: 1, sourceDuration: 1 });
  });

  it('has a source that covers a window longer, or shorter, than its notes', () => {
    const notes = [note(0, 4)];
    expect(createMidiClip({ midiNotes: notes, duration: 6 }).sourceDuration).toBe(6);
    expect(createMidiClip({ midiNotes: notes, duration: 2 }).sourceDuration).toBe(4);
  });

  it('keeps a startTick', () => {
    expect(createMidiClip({ midiNotes: [], start: 0.5, startTick: 480 }).startTick).toBe(480);
  });

  it('refuses a startTick without its place in seconds', () => {
    // @ts-expect-error startTick needs start
    expect(() => createMidiClip({ midiNotes: [], startTick: 480 })).toThrow(
      /createMidiClip: startTick needs start/
    );
    const atZero = createMidiClip({ midiNotes: [], start: 0, startTick: 0 });
    expect(atZero).toMatchObject({ start: 0, startTick: 0 });
    // null, from plain JavaScript, is not given.
    const nulls = { midiNotes: [], start: null, startTick: null };
    const clip = createMidiClip(nulls as unknown as Parameters<typeof createMidiClip>[0]);
    expect(clip).toMatchObject({ start: 0, startTick: undefined });
  });

  it('keeps a color', () => {
    expect(createMidiClip({ midiNotes: [], color: '#123456' }).color).toBe('#123456');
  });

  it('copies the notes and leaves out one it cannot play', () => {
    const notes = [note(0, 1), note(NaN, 1)];
    const clip = createMidiClip({ midiNotes: notes });
    expect(clip.midiNotes).toEqual([notes[0]]);
    expect(clip.sourceDuration).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    const good = [note(0, 1)];
    expect(createMidiClip({ midiNotes: good }).midiNotes).not.toBe(good);
  });

  it('refuses an offset past its notes and a time at the limit', () => {
    expect(() => createMidiClip({ midiNotes: [note(0, 2)], offset: 2 })).toThrow(
      /createMidiClip: offset 2 is at or past the end/
    );
    expect(() => createMidiClip({ midiNotes: [], start: 2 ** 22 })).toThrow(/createMidiClip: /);
  });

  it('refuses what a MIDI clip does not have, from plain JavaScript', () => {
    const make = (options: object) => () =>
      createMidiClip({ midiNotes: [], ...options } as Parameters<typeof createMidiClip>[0]);
    expect(make({ midiNotes: undefined })).toThrow(/createMidiClip: midiNotes is required/);
    expect(make({ audioBuffer: {} })).toThrow(/createMidiClip: a MIDI clip takes no audioBuffer/);
    expect(make({ sourceDuration: 4 })).toThrow(/createMidiClip: .*give duration/);
    // null is not given.
    const nulls = { start: null, offset: null, duration: null };
    expect(make({ ...nulls, audioBuffer: null, sourceDuration: null })()).toMatchObject({
      start: 0,
      offset: 0,
      duration: 1,
    });
  });
});

describe('the audio factories take no notes', () => {
  it('refuses midiNotes and names createMidiClip', () => {
    const given = { start: 0, sourceDuration: 1, midiNotes: [] };
    expect(() => createClipFromSeconds(given as never)).toThrow(
      /createClipFromSeconds: .*createMidiClip/
    );
    expect(() =>
      createClipFromTicks({ ...given, startTick: 0, bpm: 120, ppqn: 960 } as never)
    ).toThrow(/createClipFromTicks: .*createMidiClip/);
  });

  it('takes midiNotes: null as not given', () => {
    const given = { start: 0, sourceDuration: 1, midiNotes: null };
    expect(isMidiClip(createClipFromSeconds(given as never))).toBe(false);
  });
});

describe('validMidiNotes', () => {
  it.each([
    ['time', { time: -1 }],
    ['time', { time: Infinity }],
    ['duration', { duration: 0 }],
    ['duration', { duration: NaN }],
    ['midi', { midi: 60.5 }],
    ['midi', { midi: 128 }],
    ['midi', { midi: -1 }],
    ['velocity', { velocity: 1.1 }],
    ['velocity', { velocity: -0.1 }],
    ['velocity', { velocity: NaN }],
  ])('drops a note with a bad %s and says so (%o)', (field, more) => {
    expect(validMidiNotes([note(0, 1), note(0, 1, more)])).toEqual([note(0, 1)]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(field));
  });

  it('keeps the edges: midi 0 and 127, velocity 0 and 1', () => {
    const notes = [note(0, 1, { midi: 0, velocity: 0 }), note(0, 1, { midi: 127, velocity: 1 })];
    expect(validMidiNotes(notes)).toEqual(notes);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('midiSourceSeconds', () => {
  it('covers the notes, the window and at least 1 s', () => {
    expect(midiSourceSeconds([], null)).toBe(1);
    expect(midiSourceSeconds([note(1, 2)], null)).toBe(3);
    expect(midiSourceSeconds([note(1, 2)], { start: 0, offset: 2, duration: 3 })).toBe(5);
    expect(midiSourceSeconds([note(1, 2)], { start: 0, offset: 0, duration: 0.5 })).toBe(3);
  });
});
