import { tempoOf, type MidiNoteData, type TimedNote } from '@waveform-playlist/core';

/** 120 bpm throughout: a second is two beats. */
export const STEADY = tempoOf({ tempos: [], meters: [] }, 192);

interface NoteInSeconds extends Omit<MidiNoteData, 'startBeat' | 'durationBeats'> {
  /** From where the notes of the clip begin. */
  time: number;
  duration: number;
}

/** A note of a clip, given by its seconds at 120 bpm. */
export const inBeats = ({ time, duration, ...note }: NoteInSeconds): MidiNoteData => ({
  ...note,
  startBeat: time * 2,
  durationBeats: duration * 2,
});

/** The note as a track is built with it, in a clip that begins `offset` seconds into its notes. */
export const timed = (note: NoteInSeconds, offset = 0): TimedNote => ({
  note: inBeats(note),
  start: note.time - offset,
  duration: note.duration,
});
