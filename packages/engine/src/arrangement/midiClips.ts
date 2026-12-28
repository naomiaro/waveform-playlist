/**
 * The records of an arrangement's MIDI clips (./midiPlaces.ts), by clip object
 * as `ClipPlaces` keeps what it knows: every state that holds a clip object
 * shares its record. Each clip on a track, or in a state an undo can return
 * to, has one from the moment it comes in.
 */

import {
  clipDurationUnits,
  clipTimeUnits,
  isMidiClip,
  validMidiNotes,
} from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  ClipId,
  LoadingClip,
  MidiClip,
  MidiNoteData,
  NewMidiClip,
  NewTrack,
  TrackClip,
} from '@waveform-playlist/core';
import {
  atOtherTempo,
  countedPlaces,
  placesOf,
  projectMidiClip,
  shareEdges,
  type CountingTempo,
  type MidiPlaces,
} from './midiPlaces';

/** A clip that says another time in seconds than its ticks do, which count: which field is not read. */
export interface IgnoredTime {
  readonly clip: { readonly id: ClipId; readonly midiNotes?: unknown };
  readonly field: 'start' | 'duration';
  /** The seconds it said. */
  readonly seconds: number;
  /** The field that counts, and what it says. */
  readonly tickField: 'startTick' | 'durationTicks';
  readonly ticks: number;
}

type HeldClips = ReadonlyMap<ClipId, TrackClip | LoadingClip>;

export class MidiClipPlaces {
  private readonly _records = new WeakMap<NewMidiClip, MidiPlaces>();
  /**
   * The valid notes of each list given: checked once, and the same list every
   * time, by which the halves of a split are told from other clips.
   */
  private readonly _validNotes = new WeakMap<readonly MidiNoteData[], readonly MidiNoteData[]>();

  /**
   * The clip each one became, up to the first engine: at another tempo, and as the
   * engine counted it. An app can hand back an object from before, which is where
   * the last of them is by now.
   */
  private readonly _countedAs = new WeakMap<NewMidiClip, MidiClip>();

  /** `to` is a copy of `from` with the same times. */
  copy(from: NewMidiClip, to: MidiClip): void {
    const record = this._records.get(from);
    if (record) this._records.set(to, record);
  }

  private _project(clip: NewMidiClip, record: MidiPlaces, at: CountingTempo): MidiClip {
    const next = projectMidiClip(clip, record, at);
    this._records.set(next, record);
    return next;
  }

  /** The clip at another tempo: on its beats, always a new object. */
  retimed(clip: MidiClip, at: CountingTempo): MidiClip {
    const next = this._project(clip, atOtherTempo(clip, this._recordOf(clip, at), at), at);
    if (!at.isCounted) this._countedAs.set(clip, next);
    return next;
  }

  /** Its times are in ticks of no known ppqn, in part at least: another ppqn moves it. */
  isUncounted(clip: MidiClip): boolean {
    const record = this._records.get(clip);
    return !!record && [record.notes, record.start, record.end].some(({ ticks }) => ticks !== 0);
  }

  /** The clip as an engine with another ppqn, or the first one, counts it. */
  counted(clip: MidiClip, at: CountingTempo): MidiClip {
    const next = this._project(clip, countedPlaces(clip, this._recordOf(clip, at), at), at);
    this._countedAs.set(clip, next);
    return next;
  }

  private _recordOf(clip: MidiClip, at: CountingTempo): MidiPlaces {
    return this._records.get(clip) ?? placesOf(clip, at, undefined);
  }

  /**
   * A MIDI track on its way in, its clips with all their times. A clip object
   * that is held is kept; every other one is a new object. `ignore` is
   * told the times in seconds that were passed over.
   */
  enter(
    track: NewTrack,
    held: HeldClips,
    at: CountingTempo,
    ignore?: (time: IgnoredTime) => void
  ): ArrangementTrack {
    const isHeld = (clip: { id: ClipId }) => held.get(clip.id) === clip;
    const entered = track.clips.map((clip) => {
      if (!isMidiClip(clip) || isHeld(clip)) return clip as TrackClip | LoadingClip;
      const was = held.get(clip.id);
      const wasMidi = was && isMidiClip(was) ? was : undefined;
      const next = this._enterClip(clip, wasMidi, at);
      if (ignore && !this._records.has(clip)) {
        const source = wasMidi ?? copiedFrom(clip, held);
        if (source) ignoredTimes(clip, source, next).forEach(ignore);
      }
      return next;
    });
    return { ...track, clips: this._sharingEdges(entered, isHeld, at) };
  }

  private _enterClip(given: NewMidiClip, was: MidiClip | undefined, at: CountingTempo): MidiClip {
    // A gain or a fade given from plain JavaScript is not kept: nothing plays it.
    const { gain: _gain, fadeIn: _fadeIn, fadeOut: _fadeOut, ...clip } = given;
    const checked = { ...clip, midiNotes: this._checked(given.midiNotes) };
    // An object of the arrangement's own, from before a tempo change or an edit: it is where it was.
    const own = this._records.get(this._latestOf(given));
    const record = own
      ? at.isCounted
        ? countedPlaces(checked, own, at)
        : own
      : placesOf(checked, at, was && this._records.get(was), was?.midiNotes !== checked.midiNotes);
    return this._project(checked, record, at);
  }

  /** What `clip` is by now (`_countedAs`). */
  private _latestOf(clip: NewMidiClip): NewMidiClip {
    let latest = clip;
    for (let next = this._countedAs.get(clip); next; next = this._countedAs.get(next))
      latest = next;
    return latest;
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

  /** The clips of a track with the edges they touch at shared (`shareEdges`). */
  private _sharingEdges(
    clips: readonly (TrackClip | LoadingClip)[],
    isHeld: (clip: MidiClip) => boolean,
    at: CountingTempo
  ): readonly (TrackClip | LoadingClip)[] {
    const records = new Map<MidiClip, MidiPlaces>();
    for (const clip of clips) {
      const record = isMidiClip(clip) ? this._records.get(clip) : undefined;
      if (record) records.set(clip as MidiClip, record);
    }
    // The place is on the same tick, so the clip has the times it has.
    for (const [clip, record] of shareEdges(records, isHeld, at.isCounted)) {
      if (record !== records.get(clip)) this._records.set(clip, record);
    }
    return clips;
  }
}

/** The held clip that `given`, which has an id of its own, is a copy of with its ticks. */
function copiedFrom(given: NewMidiClip, held: HeldClips): MidiClip | undefined {
  if (given.startTick == null) return undefined;
  for (const clip of held.values()) {
    if (
      isMidiClip(clip) &&
      clip.midiNotes === given.midiNotes &&
      clip.startTick === given.startTick &&
      clip.durationTicks === given.durationTicks &&
      clip.offsetTicks === given.offsetTicks
    ) {
      return clip;
    }
  }
  return undefined;
}

/** The times in seconds that `given` changed alone: its ticks are those of the clip that was there. */
function ignoredTimes(given: NewMidiClip, was: MidiClip, next: MidiClip): IgnoredTime[] {
  const times: IgnoredTime[] = [];
  const { start, startTick, duration, durationTicks } = given;
  if (
    start != null &&
    startTick != null &&
    startTick === was.startTick &&
    clipTimeUnits(start) !== clipTimeUnits(next.start)
  ) {
    times.push({
      clip: next,
      field: 'start',
      seconds: start,
      tickField: 'startTick',
      ticks: startTick,
    });
  }
  const isSameLength =
    duration == null ||
    clipDurationUnits({ start: next.start, duration }) === clipDurationUnits(next);
  if (durationTicks != null && durationTicks === was.durationTicks && !isSameLength) {
    const seconds = duration as number;
    times.push({
      clip: next,
      field: 'duration',
      seconds,
      tickField: 'durationTicks',
      ticks: durationTicks,
    });
  }
  return times;
}
