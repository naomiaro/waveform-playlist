import type { ClipSource, MidiNoteData } from '@waveform-playlist/core';

/** One track of a MIDI file that has notes. */
export interface MidiSourceTrack {
  /** For the messages that list the tracks of a file. */
  readonly name: string;
  /** In quarter notes from the beginning of the file. */
  readonly notes: readonly MidiNoteData[];
  /** 0-indexed. 9 = percussion. */
  readonly channel: number;
  readonly programNumber: number;
}

/** A MIDI file as the clips of an arrangement read it: `LoadingMidiClip.midiTrack` counts these tracks. */
export interface MidiSource {
  readonly tracks: readonly MidiSourceTrack[];
}

/**
 * How a MIDI file becomes notes: `loadMidiSource` of `@dawcore/midi`, or one of
 * your own. The engine has no MIDI parser.
 */
export type LoadMidiSource = (
  src: ClipSource,
  context: {
    signal: AbortSignal;
    /** The arrangement's `sourceStallTimeout`, in milliseconds. The arrangement does not enforce it. */
    stallTimeout?: number;
  }
) => Promise<MidiSource>;
