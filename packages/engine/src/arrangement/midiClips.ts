/**
 * MIDI clips on their way into an arrangement, and at another tempo.
 *
 * A MIDI clip follows the tempo in all its times: where its notes begin, its
 * start and its end are beats, and its seconds are worked out from them. The
 * clip's own beats are the one record of where it is.
 */

import {
  beatOfUnits,
  beatUnits,
  clipDurationUnits,
  clipEndUnits,
  clipTimeSeconds,
  clipTimeUnits,
  isLoadingMidiClip,
  isMidiClip,
  midiNotesEndBeat,
  validMidiNotes,
} from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  ClipId,
  LoadingClip,
  LoadingMidiClip,
  MidiClip,
  MidiNoteData,
  NewMidiClip,
  NewTrack,
  SongTempo,
  TrackClip,
} from '@waveform-playlist/core';
import {
  beatUnitsAt,
  timeUnitsAt,
  timesOfSpan,
  type MidiSpan,
} from '../operations/midiClipOperations';

const QUARTER = beatUnits(1);

/** A clip that says another time in seconds than its beats do, which count: which field is not read. */
export interface IgnoredTime {
  readonly clip: TrackClip | LoadingClip;
  readonly field: 'start' | 'duration';
  /** The seconds it said. */
  readonly seconds: number;
  /** The field that counts, and what it says. */
  readonly beatField: 'startBeat' | 'durationBeats';
  readonly beats: number;
}

type HeldClips = ReadonlyMap<ClipId, TrackClip | LoadingClip>;

/** Whether two places are one: beats are compared on the grid. */
export const isSameBeat = (a: number | undefined, b: number | undefined): boolean =>
  a == null || b == null ? a == b : beatUnits(a) === beatUnits(b);

/**
 * Where a clip that comes in is. Beats count before seconds, each field on its
 * own. A clip without a length ends with its last note, a quarter note from
 * its start at least.
 */
function spanOfNew(clip: NewMidiClip, tempo: SongTempo): MidiSpan {
  const { startBeat, durationBeats, offsetBeats, duration } = clip;
  /** Clips that touch in seconds are cut at the same unit. */
  const unitsAt = (timeUnits: number) => beatUnitsAt(tempo, clipTimeSeconds(timeUnits));
  const start = startBeat != null ? beatUnits(startBeat) : unitsAt(clipTimeUnits(clip.start ?? 0));
  const from = startBeat != null ? clipTimeSeconds(timeUnitsAt(tempo, start)) : (clip.start ?? 0);

  const offset = clipTimeUnits(clip.offset ?? 0);
  const begin =
    offsetBeats != null
      ? start - beatUnits(offsetBeats)
      : offset === 0
        ? start
        : unitsAt(clipTimeUnits(from) - offset);
  const notes = Math.min(begin, start);

  const end =
    durationBeats != null
      ? start + beatUnits(durationBeats)
      : duration != null
        ? unitsAt(clipEndUnits({ start: from, duration }))
        : Math.max(notes + beatUnits(midiNotesEndBeat(clip.midiNotes)), start + QUARTER);
  return { notes, start, end: Math.max(end, start + 1) };
}

/** The clip with the times of `span`: the one place that writes a MIDI clip's beats and seconds. */
function clipOnSpan(clip: NewMidiClip, span: MidiSpan, tempo: SongTempo): MidiClip {
  const { notes, end } = span;
  const lastNote = notes + beatUnits(midiNotesEndBeat(clip.midiNotes));
  const sourceEnd = timeUnitsAt(tempo, Math.max(end, lastNote));
  return {
    ...clip,
    ...timesOfSpan(span, tempo),
    sourceDuration: clipTimeSeconds(sourceEnd - timeUnitsAt(tempo, notes)),
  };
}

/**
 * A MIDI clip that is still loading, with its times in a song at this tempo: its
 * beats count, as for one with notes. Without a length it has none until its
 * notes are there. Always a new object, as `MidiClips.at` makes.
 */
export function loadingMidiClipAt(clip: LoadingMidiClip, tempo: SongTempo): LoadingMidiClip {
  const { duration: _duration, durationBeats: _durationBeats, ...open } = clip;
  const hasLength = clip.duration != null || clip.durationBeats != null;
  const span = spanOfNew({ ...clip, midiNotes: [], src: undefined }, tempo);
  const { duration, durationBeats, ...place } = timesOfSpan(span, tempo);
  return { ...open, ...place, ...(hasLength && { duration, durationBeats }) };
}

/** `clip` ending `durationBeats` after its start, at this tempo. */
export const midiClipOfLength = (
  clip: MidiClip,
  durationBeats: number,
  tempo: SongTempo
): MidiClip => midiClipAt({ ...clip, durationBeats: beatOfUnits(beatUnits(durationBeats)) }, tempo);

/** Where a new MIDI clip will be in a song at this tempo, with all its times: what `addTrack` makes of it. */
export const midiClipAt = (clip: NewMidiClip, tempo: SongTempo): MidiClip =>
  clipOnSpan(clip, spanOfNew(clip, tempo), tempo);

export class MidiClips {
  /**
   * The valid notes of each list given: checked once, and the same list every
   * time, by which the halves of a split are told from other clips.
   */
  private readonly _validNotes = new WeakMap<readonly MidiNoteData[], readonly MidiNoteData[]>();
  /** The clips made here: one from before a tempo change has old seconds, which nobody changed. */
  private readonly _own = new WeakSet<NewMidiClip | LoadingMidiClip>();

  /**
   * The clip at another tempo: on its beats. Always a new object: its notes may
   * be at other seconds, and who draws or plays a clip tells a change by the object.
   */
  at(clip: NewMidiClip, tempo: SongTempo): MidiClip {
    return this.own(midiClipAt(clip, tempo));
  }

  /** `at` for a clip that is still loading. */
  loadingAt(clip: LoadingMidiClip, tempo: SongTempo): LoadingMidiClip {
    return this.own(loadingMidiClipAt(clip, tempo));
  }

  /** `clip` is one the arrangement holds. */
  own<T extends MidiClip | LoadingMidiClip>(clip: T): T {
    this._own.add(clip);
    return clip;
  }

  /**
   * A MIDI track on its way in, its clips with all their times. A clip object
   * that is held is kept; every other one is a new object. `ignore` is
   * told the times in seconds that were passed over.
   */
  enter(
    track: NewTrack,
    held: HeldClips,
    tempo: SongTempo,
    ignore?: (time: IgnoredTime) => void
  ): ArrangementTrack {
    const clips = track.clips.map((clip) => {
      const was = held.get(clip.id);
      if (was === clip) return was;
      const isLoading = isLoadingMidiClip(clip);
      if (!isLoading && !isMidiClip(clip)) return clip as TrackClip | LoadingClip;
      const next = isLoading ? this.loadingAt(clip, tempo) : this.enterClip(clip, tempo);
      if (ignore && !this._own.has(clip)) {
        const isMidi = was && (isMidiClip(was) || isLoadingMidiClip(was));
        const source = isMidi ? was : isLoading ? undefined : copiedFrom(clip, held);
        if (source) ignoredTimes(clip, source, next).forEach(ignore);
      }
      return next;
    });
    return { ...track, clips };
  }

  /** A clip that comes in with its notes: those it can hold, and none of an audio clip's fields. */
  enterClip(given: NewMidiClip, tempo: SongTempo): MidiClip {
    // A gain or a fade given from plain JavaScript is not kept: nothing plays it.
    const { gain: _gain, fadeIn: _fadeIn, fadeOut: _fadeOut, ...clip } = given;
    return this.at({ ...clip, midiNotes: this._checked(given.midiNotes) }, tempo);
  }

  private _checked(notes: readonly MidiNoteData[]): readonly MidiNoteData[] {
    const known = this._validNotes.get(notes);
    if (known) return known;
    const valid = validMidiNotes(notes);
    const kept = valid.length === notes.length ? notes : valid;
    this._validNotes.set(notes, kept);
    this._validNotes.set(kept, kept);
    return kept;
  }
}

const hasBeatsOf = (given: NewMidiClip, clip: MidiClip): boolean =>
  isSameBeat(clip.startBeat, given.startBeat) &&
  isSameBeat(clip.durationBeats, given.durationBeats) &&
  isSameBeat(clip.offsetBeats, given.offsetBeats);

/** The held clip that `given`, which has an id of its own, is a copy of with its beats. */
function copiedFrom(given: NewMidiClip, held: HeldClips): MidiClip | undefined {
  for (const clip of held.values()) {
    if (isMidiClip(clip) && clip.midiNotes === given.midiNotes && hasBeatsOf(given, clip)) {
      return clip;
    }
  }
  return undefined;
}

/** The times in seconds that `given` changed alone: its beats are those of the clip that was there. */
function ignoredTimes(
  given: NewMidiClip | LoadingMidiClip,
  was: MidiClip | LoadingMidiClip,
  next: MidiClip | LoadingMidiClip
): IgnoredTime[] {
  const times: IgnoredTime[] = [];
  const { start, startBeat, duration, durationBeats } = given;
  if (
    start != null &&
    startBeat != null &&
    isSameBeat(startBeat, was.startBeat) &&
    clipTimeUnits(start) !== clipTimeUnits(next.start ?? 0)
  ) {
    times.push({
      clip: next,
      field: 'start',
      seconds: start,
      beatField: 'startBeat',
      beats: startBeat,
    });
  }
  if (
    duration != null &&
    durationBeats != null &&
    isSameBeat(durationBeats, was.durationBeats) &&
    clipDurationUnits({ start: next.start ?? 0, duration }) !==
      clipDurationUnits({ start: next.start ?? 0, duration: next.duration ?? 0 })
  ) {
    times.push({
      clip: next,
      field: 'duration',
      seconds: duration,
      beatField: 'durationBeats',
      beats: durationBeats,
    });
  }
  return times;
}
