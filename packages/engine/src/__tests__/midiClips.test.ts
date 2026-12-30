import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  createClipFromSeconds,
  createMidiClip,
  createTrack,
  isMidiClip,
} from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, MidiClip, TrackClip } from '@waveform-playlist/core';
import { createArrangement } from '../arrangement';
import { splitClip } from '../operations';
import { steadyTempo } from './helpers/tempo';

const NOTES = [
  { midi: 60, name: 'C4', startBeat: 0, durationBeats: 2, velocity: 0.8 },
  { midi: 64, name: 'E4', startBeat: 6, durationBeats: 2, velocity: 0.6 },
];

const midiClip = (id: string, fields: object = {}): MidiClip =>
  ({
    ...createMidiClip({ midiNotes: NOTES, midiChannel: 2, midiProgram: 7, name: id }),
    id,
    ...fields,
  }) as MidiClip;

const midiTrack = (clips: readonly TrackClip[]): ClipTrack => ({
  ...createTrack({ name: 'Keys', kind: 'midi', clips }),
  id: 'M',
});

const AUDIO_FIELDS = ['gain', 'fadeIn', 'fadeOut'];

/** The held clips, each one checked to be a whole MIDI clip with no audio field. */
function heldBy(arrangement: ReturnType<typeof createArrangement>): MidiClip[] {
  return arrangement.getTracks()[0].clips.map((clip) => {
    if (!isMidiClip(clip)) throw new Error(`"${clip.id}" is no MIDI clip`);
    expect(AUDIO_FIELDS.filter((field) => field in clip)).toEqual([]);
    expect([clip.midiNotes, clip.midiChannel, clip.midiProgram]).toEqual([NOTES, 2, 7]);
    return clip;
  });
}

describe('a MIDI clip in the arrangement', () => {
  it('gets no gain, and one given from plain JavaScript is not kept, nor are fades', () => {
    const given = midiClip('b', { start: 10, gain: 0.5, fadeIn: { duration: 1 }, fadeOut: null });
    const arrangement = createArrangement({ tracks: [midiTrack([midiClip('a'), given])] });
    expect(heldBy(arrangement).map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('a gain or a fade no audio clip could have does not refuse it: neither is read', () => {
    const odd = midiClip('a', { gain: -1, fadeIn: { duration: -1 } });
    const arrangement = createArrangement({ tracks: [midiTrack([odd])] });
    expect(heldBy(arrangement)).toHaveLength(1);
  });

  it('stays one through a move, a trim, a split and their undo', () => {
    const arrangement = createArrangement({ tracks: [midiTrack([midiClip('a')])] });
    arrangement.moveClip('a', 1);
    arrangement.trimClip('a', 'left', 1);
    expect(heldBy(arrangement)[0]).toMatchObject({ start: 2, offset: 1, duration: 3 });
    arrangement.splitClip('a', 3);
    expect(heldBy(arrangement).map((c) => [c.start, c.offset, c.duration, c.name])).toEqual([
      [2, 1, 1, 'a (1)'],
      [3, 2, 2, 'a (2)'],
    ]);
    arrangement.undo();
    arrangement.undo();
    arrangement.undo();
    expect(heldBy(arrangement)[0]).toMatchObject({ start: 0, offset: 0, duration: 4, name: 'a' });
  });
});

describe('splitClip', () => {
  it('gives halves of the kind of the clip', () => {
    const whole = midiClip('m', { start: 0, duration: 2, offset: 0 });
    const audio = splitClip(
      createClipFromSeconds({ start: 0, duration: 2, sourceDuration: 2 }),
      1,
      steadyTempo()
    );
    const midi = splitClip(whole, 1, steadyTempo());
    expectTypeOf(audio.left).toEqualTypeOf<AudioClip>();
    expectTypeOf(midi.right).toEqualTypeOf<MidiClip>();
    expectTypeOf(splitClip(whole as TrackClip, 1, steadyTempo()).left).toEqualTypeOf<TrackClip>();
    expect([audio.left, audio.right].some(isMidiClip)).toBe(false);
    expect([midi.left, midi.right].every(isMidiClip)).toBe(true);
  });
});
