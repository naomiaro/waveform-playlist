import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  createClipFromSeconds,
  createClipFromTicks,
  createMidiClip,
  createTrack,
  isMidiClip,
  validMidiNotes,
} from '../index';
import type {
  AudioClip,
  LoadingClip,
  MidiClip,
  MidiNoteData,
  NewMidiClip,
  TrackClip,
} from '../index';

const note = (
  startBeat: number,
  durationBeats: number,
  more: Partial<MidiNoteData> = {}
): MidiNoteData => ({
  midi: 60,
  name: 'C4',
  startBeat,
  durationBeats,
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
    // @ts-expect-error an audio clip's length is seconds
    const withTicks: AudioClip = { ...times, gain: 1, durationTicks: 960 };
    expect([mixed, withGain, withFade, withChannel, withTicks]).toHaveLength(5);
  });

  it('midiNotes tells them apart', () => {
    const times = { id: 'c', start: 0, duration: 1, offset: 0, sourceDuration: 1 };
    const clip = { ...times, midiNotes: [note(0, 1)] } as TrackClip;
    if (clip.midiNotes != null) expectTypeOf(clip).toEqualTypeOf<MidiClip>();
    else expectTypeOf(clip).toEqualTypeOf<AudioClip>();
    expect(isMidiClip(clip)).toBe(true);
  });

  it('isMidiClip is false for an audio clip and a loading clip', () => {
    const loading: LoadingClip = { id: 'l', src: 'a.mp3' };
    expect(isMidiClip(loading)).toBe(false);
    expect(isMidiClip(createClipFromSeconds({ start: 0, sourceDuration: 1 }))).toBe(false);
    // An empty list is a MIDI clip; null from plain JavaScript is not.
    const times = { id: 'c', start: 0, duration: 1, offset: 0, sourceDuration: 1 };
    expect(isMidiClip({ ...times, midiNotes: [] })).toBe(true);
    expect(isMidiClip({ id: 'l', src: 'a.mp3', midiNotes: null } as unknown as LoadingClip)).toBe(
      false
    );
  });

  it('a track takes both kinds of clip as its type', () => {
    const track = createTrack({
      name: 't',
      kind: 'midi',
      clips: [
        {
          ...createMidiClip({ midiNotes: [] }),
          start: 0,
          duration: 1,
          offset: 0,
          sourceDuration: 1,
        },
      ],
    });
    expectTypeOf(track.clips).toEqualTypeOf<readonly TrackClip[]>();
  });
});

describe('createMidiClip', () => {
  it('takes the notes, and leaves the times that are not given to the arrangement', () => {
    const notes = [note(0, 1), note(2, 1.5)];
    const clip = createMidiClip({
      midiNotes: notes,
      name: 'Bass',
      midiChannel: 3,
      midiProgram: 33,
    });
    expectTypeOf(clip).toEqualTypeOf<NewMidiClip>();
    expect(clip).toMatchObject({ name: 'Bass', midiChannel: 3, midiProgram: 33 });
    expect(clip.midiNotes).toEqual(notes);
    for (const field of ['start', 'duration', 'offset', 'startTick', 'durationTicks'] as const) {
      expect(clip[field]).toBeUndefined();
    }
    expect('gain' in clip || 'sourceDuration' in clip).toBe(false);
  });

  it('keeps the times that are given, in seconds and in ticks', () => {
    const seconds = { start: 2, duration: 3, offset: 0.5 };
    const ticks = { startTick: 480, durationTicks: 1920, offsetTicks: 240 };
    expect(createMidiClip({ midiNotes: [], ...seconds })).toMatchObject(seconds);
    // A startTick needs no start: the arrangement knows the tempo.
    expect(createMidiClip({ midiNotes: [], ...ticks })).toMatchObject(ticks);
    // null, from plain JavaScript, is not given.
    const nulls = { start: null, duration: null, offset: null, startTick: null };
    const clip = createMidiClip({ midiNotes: [], ...nulls } as never);
    expect([clip.start, clip.duration, clip.offset, clip.startTick]).toEqual(
      Array(4).fill(undefined)
    );
  });

  it.each([
    ['startTick', -1],
    ['startTick', 0.5],
    ['offsetTicks', NaN],
    ['durationTicks', 0],
    ['durationTicks', 1.5],
    ['durationTicks', 2 ** 53],
    ['durationTicks', '960'],
  ])('refuses %s of %o', (field, value) => {
    const options = { midiNotes: [], [field]: value } as never;
    expect(() => createMidiClip(options)).toThrow(RangeError);
    expect(() => createMidiClip(options)).toThrow(new RegExp(`createMidiClip: ${field} must be`));
  });

  it('keeps a color', () => {
    expect(createMidiClip({ midiNotes: [], color: '#123456' }).color).toBe('#123456');
  });

  it('copies the notes and leaves out one it cannot play', () => {
    const notes = [note(0, 1), note(NaN, 1)];
    const clip = createMidiClip({ midiNotes: notes });
    expect(clip.midiNotes).toEqual([notes[0]]);
    expect(warn).toHaveBeenCalledTimes(1);
    const good = [note(0, 1)];
    expect(createMidiClip({ midiNotes: good }).midiNotes).not.toBe(good);
  });

  it('refuses a time at the limit', () => {
    expect(() => createMidiClip({ midiNotes: [], start: 2 ** 22 })).toThrow(/createMidiClip: /);
  });

  it('refuses what a MIDI clip does not have, from plain JavaScript', () => {
    const make = (options: object) => () =>
      createMidiClip({ midiNotes: [], ...options } as Parameters<typeof createMidiClip>[0]);
    expect(make({ midiNotes: undefined })).toThrow(/createMidiClip: midiNotes is required/);
    expect(make({ audioBuffer: {} })).toThrow(/createMidiClip: a MIDI clip takes no audioBuffer/);
    expect(make({ sourceDuration: 4 })).toThrow(/createMidiClip: .*give duration/);
    // null is not given.
    expect(make({ audioBuffer: null, sourceDuration: null })().midiNotes).toEqual([]);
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
    ['startBeat', { startBeat: -1 }],
    ['startBeat', { startBeat: NaN }],
    ['startBeat', { startBeat: '0' as unknown as number }],
    ['durationBeats', { durationBeats: 0 }],
    ['durationBeats', { durationBeats: Infinity }],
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

  it('refuses what is no array of notes, and leaves out a note that is null', () => {
    const given = (notes: unknown) => () => validMidiNotes(notes as MidiNoteData[]);
    expect(given({ 0: note(0, 1) })).toThrow(/midiNotes must be an array of notes, got/);
    expect(given('notes')).toThrow(/midiNotes must be an array of notes, got .*notes/);
    expect(given([null, note(0, 1), undefined])()).toEqual([note(0, 1)]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('MIDI note 0 is left out'));
  });

  it('keeps the edges: midi 0 and 127, velocity 0 and 1', () => {
    const notes = [note(0, 1, { midi: 0, velocity: 0 }), note(0, 1, { midi: 127, velocity: 1 })];
    expect(validMidiNotes(notes)).toEqual(notes);
    expect(warn).not.toHaveBeenCalled();
  });

  it('says once for the list that notes are in beats, not in seconds', () => {
    const old = { midi: 60, name: 'C4', time: 0, duration: 1, velocity: 0.8 };
    expect(validMidiNotes([old, old, old] as never)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    const text = String(warn.mock.calls[0][0]);
    for (const word of ['3 MIDI notes', 'time', 'duration', 'startBeat', 'durationBeats']) {
      expect(text).toContain(word);
    }
    // One in beats beside them stays.
    expect(validMidiNotes([old, note(0, 1)] as never)).toEqual([note(0, 1)]);
  });
});
