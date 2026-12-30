import { isMidiClip, timedNotes } from '@waveform-playlist/core';
import type { ClipTrack, MidiClip, MidiNoteData, SongTempo } from '@waveform-playlist/core';
import { synthChannels, synthReleaseSeconds, type MidiClipInfo } from './MidiToneTrack';
import { soundFontPreset, soundFontRingSeconds } from './SoundFontToneTrack';
import type { SoundFontCache } from './SoundFontCache';
import { noteInWindow } from './midiWindow';

/** What a MIDI track is built from: its clips, and its SoundFont voice when it has one. */
export interface MidiTrackParts {
  /** The clips that hold notes, placed relative to `startTime`. */
  clips: MidiClipInfo[];
  /** Start of the first clip with notes, in seconds. */
  startTime: number;
  /** End of the last clip with notes, in seconds. */
  endTime: number;
  /** `null`: the built-in synths play the track. */
  soundFont: {
    soundFontCache: SoundFontCache;
    programNumber: number;
    isPercussion: boolean;
  } | null;
}

type MidiTrack = Pick<ClipTrack, 'id' | 'clips'>;

const clipsWithNotes = (track: MidiTrack): MidiClip[] =>
  track.clips.filter((clip): clip is MidiClip => isMidiClip(clip) && clip.midiNotes.length > 0);

/** The first clip with notes names the instrument of the whole track. */
const instrumentOf = (clip: MidiClip) => ({
  programNumber: clip.midiProgram ?? 0,
  isPercussion: clip.midiChannel === 9,
});

/**
 * How a MIDI track is voiced, for playback (`createToneAdapter`) and for an
 * offline render of it (the WAV export), so the two cannot choose differently:
 * the SoundFont when `soundFontCache` is loaded, else the built-in synths, with
 * a warning when a cache was given. `null` when no clip holds a note. The notes
 * are at their seconds in `tempo`, the song's.
 */
export function midiTrackParts(
  track: MidiTrack,
  tempo: SongTempo,
  soundFontCache: SoundFontCache | undefined
): MidiTrackParts | null {
  const clips = clipsWithNotes(track);
  if (clips.length === 0) return null;

  if (soundFontCache && !soundFontCache.isLoaded) {
    console.warn(
      `[waveform-playlist] SoundFont not loaded for track "${track.id}" — falling back to PolySynth.`
    );
  }
  const startTime = Math.min(...clips.map((clip) => clip.start));
  return {
    clips: clips.map((clip) => ({
      notes: timedNotes(clip, tempo),
      startTime: clip.start - startTime,
      duration: clip.duration,
    })),
    startTime,
    endTime: Math.max(...clips.map((clip) => clip.start + clip.duration)),
    soundFont: soundFontCache?.isLoaded ? { soundFontCache, ...instrumentOf(clips[0]) } : null,
  };
}

/** When a note of a MIDI track is heard, in seconds on the timeline. */
export interface SoundingNote {
  start: number;
  /**
   * When it has faded out: its end plus its voice's release, or the end of a
   * SoundFont sample that rings on after its note (a cymbal).
   */
  end: number;
  /** The channels of its voice. */
  channels: number;
}

/** The notes of a MIDI track that are heard; one the SoundFont has no sample for is not. */
export function soundingNotes(
  track: MidiTrack,
  tempo: SongTempo,
  soundFontCache: SoundFontCache | undefined
): SoundingNote[] {
  const clips = clipsWithNotes(track);
  if (clips.length === 0) return [];
  const instrument = instrumentOf(clips[0]);

  const voiceOf = ({ midi, channel }: MidiNoteData, seconds: number) => {
    if (!soundFontCache?.isLoaded) {
      return {
        seconds: seconds + synthReleaseSeconds(midi, channel),
        channels: synthChannels(midi, channel),
      };
    }
    const { bank, preset } = soundFontPreset(instrument, channel);
    const sample = soundFontCache.getAudioBuffer(midi, bank, preset);
    if (!sample) return null;
    return {
      seconds: soundFontRingSeconds(sample, seconds),
      channels: sample.buffer.numberOfChannels,
    };
  };

  return clips.flatMap((clip) =>
    timedNotes(clip, tempo).flatMap((timed) => {
      const sounding = noteInWindow(timed, clip.duration);
      const voice = sounding && voiceOf(timed.note, sounding.duration);
      if (!voice) return [];
      const start = clip.start + sounding.start;
      return [{ start, end: start + voice.seconds, channels: voice.channels }];
    })
  );
}

/** When the last of the notes has faded out, in seconds on the timeline. 0 with no notes. */
export function midiRingEnd(notes: readonly SoundingNote[]): number {
  return notes.reduce((end, note) => Math.max(end, note.end), 0);
}
