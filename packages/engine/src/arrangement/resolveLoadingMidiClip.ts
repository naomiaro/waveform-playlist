/**
 * A loading MIDI clip and its parsed file become a MIDI clip: the notes of one
 * track of the file, at the beats the loading clip has. Never throws, for a file
 * that passed `assertMidiSource`: a clip that cannot be made stays, and its source shows failed with the reason.
 */

import { beatOfUnits, beatUnits, sourceLabel } from '@waveform-playlist/core';
import type {
  ClipId,
  ClipSource,
  LoadingMidiClip,
  MidiClip,
  NewMidiClip,
} from '@waveform-playlist/core';
import type { MidiSource } from './loadMidiSource';

/** An app's own `loadMidiSource` can give anything: what is no file fails the source, with the reason. */
export function assertMidiSource(file: unknown, src: ClipSource): asserts file is MidiSource {
  const tracks: unknown = (file as Partial<MidiSource> | null | undefined)?.tracks;
  if (Array.isArray(tracks) && tracks.every((track) => Array.isArray(track?.notes))) return;
  throw new TypeError(
    `loadMidiSource gave no MIDI file for ${sourceLabel(src)}: it must resolve to ` +
      '{ tracks: [{ name, notes, channel, programNumber }] }'
  );
}

const listOf = ({ tracks }: MidiSource): string =>
  tracks.map(({ name }, i) => `${i} "${name}"`).join(', ');

const describeTracks = (src: ClipSource, file: MidiSource): string =>
  `${sourceLabel(src)} has ${file.tracks.length} ` +
  `${file.tracks.length === 1 ? 'track' : 'tracks'} with notes: ${listOf(file)}`;

export type NotesOfClip = { clip: NewMidiClip } | { unusable: string };

export function notesOfLoadingClip(loading: LoadingMidiClip, file: MidiSource): NotesOfClip {
  const { kind: _kind, src, midiTrack, ...rest } = loading;
  const label = `clip "${loading.id}"`;
  if (file.tracks.length === 0) return { unusable: `${label}: ${sourceLabel(src)} has no notes` };
  const track = file.tracks[midiTrack ?? 0];
  if (!track) {
    return {
      unusable: `${label}: there is no MIDI track ${midiTrack}. ${describeTracks(src, file)}`,
    };
  }
  return {
    clip: {
      ...rest,
      midiNotes: track.notes,
      midiChannel: loading.midiChannel ?? track.channel,
      midiProgram: loading.midiProgram ?? track.programNumber,
    } as NewMidiClip,
  };
}

/** What to say of a clip that names no track of a file with several, or null. */
export function unnamedTrackWarning(loading: LoadingMidiClip, file: MidiSource): string | null {
  if (loading.midiTrack != null || file.tracks.length < 2) return null;
  return (
    `[waveform-playlist] clip "${loading.id}" plays the first track of its file: ` +
    `${describeTracks(loading.src, file)}. Choose one with the clip's midiTrack ` +
    '(midi-track in HTML), or add them all with loadMidiTracks() (<daw-midi-file> in HTML)'
  );
}

/** Where the notes of `clip` run into the next clip, that is where it ends; else null. */
export function beatsUntilNext(
  clip: MidiClip,
  others: readonly { readonly id: ClipId; readonly startBeat?: number }[]
): { durationBeats: number; next: ClipId } | null {
  const start = beatUnits(clip.startBeat ?? 0);
  let room = beatUnits(clip.durationBeats ?? 0);
  let next: ClipId | null = null;
  for (const other of others) {
    if (other.id === clip.id || other.startBeat == null) continue;
    const gap = beatUnits(other.startBeat) - start;
    if (gap > 0 && gap < room) {
      room = gap;
      next = other.id;
    }
  }
  return next === null ? null : { durationBeats: beatOfUnits(room), next };
}
