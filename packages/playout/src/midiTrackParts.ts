import type { ClipTrack } from '@waveform-playlist/core';
import { synthReleaseSeconds, type MidiClipInfo } from './MidiToneTrack';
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

const clipsWithNotes = (track: MidiTrack) =>
  track.clips.filter((clip) => clip.midiNotes != null && clip.midiNotes.length > 0);

/** The first clip with notes names the instrument of the whole track. */
const instrumentOf = (clip: ClipTrack['clips'][number]) => ({
  programNumber: clip.midiProgram ?? 0,
  isPercussion: clip.midiChannel === 9,
});

/**
 * How a MIDI track is voiced, for playback (`createToneAdapter`) and for an
 * offline render of it (the WAV export), so the two cannot choose differently:
 * the SoundFont when `soundFontCache` is loaded, else the built-in synths, with
 * a warning when a cache was given. `null` when no clip holds a note.
 */
export function midiTrackParts(
  track: MidiTrack,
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
      notes: clip.midiNotes!,
      startTime: clip.start - startTime,
      duration: clip.duration,
      offset: clip.offset,
    })),
    startTime,
    endTime: Math.max(...clips.map((clip) => clip.start + clip.duration)),
    soundFont: soundFontCache?.isLoaded ? { soundFontCache, ...instrumentOf(clips[0]) } : null,
  };
}

/**
 * When the last note of a MIDI track has faded out, in seconds on the
 * timeline: each note's end plus its voice's release, or the end of a
 * SoundFont sample that rings on after its note (a cymbal). 0 with no notes.
 */
export function midiRingEnd(track: MidiTrack, soundFontCache: SoundFontCache | undefined): number {
  const clips = clipsWithNotes(track);
  if (clips.length === 0) return 0;
  const instrument = instrumentOf(clips[0]);

  let end = 0;
  for (const clip of clips) {
    for (const note of clip.midiNotes!) {
      const sounding = noteInWindow(note, clip);
      if (!sounding) continue;
      let seconds = sounding.duration;
      if (soundFontCache?.isLoaded) {
        const { bank, preset } = soundFontPreset(instrument, note.channel);
        const sample = soundFontCache.getAudioBuffer(note.midi, bank, preset);
        // A note the SoundFont has no sample for is silent.
        seconds = sample ? soundFontRingSeconds(sample, seconds) : 0;
      } else {
        seconds += synthReleaseSeconds(note.midi, note.channel);
      }
      end = Math.max(end, clip.start + sounding.start + seconds);
    }
  }
  return end;
}
