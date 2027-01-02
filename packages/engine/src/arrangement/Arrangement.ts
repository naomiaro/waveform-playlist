/**
 * Arrangement — the tracks, their undo history and an open transaction.
 *
 * Immutable: a change replaces the tracks array and only the track and
 * clip objects that changed, and nothing is ever written into an object
 * that `getTracks()` has returned. Tracks are copied on their way in
 * (`setTracks`, `addTrack`, `updateTrack`), so the caller's objects are
 * never the arrangement's; what `getTracks()` returns is NOT a copy and
 * must not be written to (it is frozen outside production builds). A snapshot of the undo history is
 * therefore a reference to an earlier array, and two states share every
 * track that is the same in both (#812).
 *
 * The mixer values (volume, mute, solo, pan) are a part of their own, a Map
 * by track id (`getMixer()`, ./mixer.ts). A setter replaces the Map and one
 * entry and no track object. The current Map holds an entry for each current
 * track; a saved state (an undo or redo step, a transaction's base) holds the
 * tracks AND the Map from its moment, so undo, redo and abort bring back the
 * mix as well (#843).
 *
 * It knows nothing of adapters or playback. The engine subscribes with
 * `onChange` and makes the adapter call for each change it is told about.
 *
 * A change is announced after the state has changed, to every listener, in
 * the order the changes were made: a change made from inside a listener is
 * delivered after the one being handled has reached everyone.
 */

import type {
  ArrangementTrack,
  TrackClip,
  ClipSource,
  DecidedPanLaw,
  LoadingClip,
  MusicalTime,
  NewMidiClip,
  NewTrack,
  SongTempo,
  Timebase,
  ValueSource,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';
import {
  MIN_CLIP_DURATION_SECONDS,
  beatOfUnits,
  beatUnits,
  clipTimeLimitMessage,
  clipDurationUnits,
  clipSourceDuration,
  clipSourceEndUnits,
  clipTimeOverLimit,
  clipTimeSeconds,
  clipTimeUnits,
  DEFAULT_STALL_TIMEOUT,
  assertTimeLimit,
  isDecidedPanLaw,
  isLoadingClip,
  clipKind,
  isLoadingMidiClip,
  isMidiClip,
  loadingClipSpan,
  timebaseOf,
  trackKind,
  shownValue,
  warnOfOldTicks,
} from '@waveform-playlist/core';
import {
  ARRANGEMENT_ATTACH_DECODE,
  ARRANGEMENT_ATTACH_TIME_BASE,
  ARRANGEMENT_FAILURES,
  ARRANGEMENT_PLAYBACK,
  type ArrangementFailure,
  type ArrangementFailurePoint,
  type ArrangementPlayback,
  type ArrangementPlaybackPoint,
} from './attach';
import { playingRefusal, trackLossRefusal, type TrackLoss } from './takeRefusal';
import { tempoRefusal } from './tempoRefusal';
import { playbackLatencySeconds, type PlaybackLatency } from './takeSkip';
import { Takes, type RecordingTake } from './takes';
import type { ArrangementTimeBase, GetDecodeContext } from './attach';
import { clipBounds, constrainTrim, moveClip, splitClip, trackOfClip, trimClip } from './clipEdits';
import type { ClipEditTime } from './clipEdits';
import { describeEdit } from './describeEdit';
import { freezeTracksInDevelopment } from './devFreeze';
import { defaultLoadSource } from './loadSource';
import type { LoadSource } from './loadSource';
import type { LoadMidiSource } from './loadMidiSource';
import { ArrangementSources } from './sources';
import type { ArrangementSourcesValue } from './sources';
import {
  EMPTY_HISTORY,
  beginBase,
  dropRepeats,
  mapHistoryStates,
  mapHistoryTracks,
  purgeClip,
  purgeClipObjects,
  stateWithoutClip,
  withCurrentTracks,
  purgeTrack,
  pushStep,
  redoStep,
  sameStateByContent,
  stateWithDecidedPanLaws,
  stateWithClip,
  withoutTimes,
  type TimeChange,
  stateWithMixerValues,
  stateWithTrack,
  undoStep,
  withLawFree,
  withStateTracks,
  writeThrough,
} from './history';
import type { History, SavedState, TransactionBase } from './history';
import {
  EMPTY_MIXER,
  carryMixerEntry,
  mixerChanges,
  mixerOf,
  seedMixer,
  setMixerValues,
  withoutEntry,
} from './mixer';
import type { Mixer, TrackMixerValues } from './mixer';
import { MidiClips, isSameBeat, loadingMidiClipAt, type IgnoredTime } from './midiClips';
import { ClipPlaces, isOnSameBeat, isSameStart } from './places';
import { checkedMusicalTime } from '../checkedMusicalTime';
import {
  NOTHING_SET,
  isSame,
  withListsOf,
  isSameTempo,
  placedTempo,
  playsSame,
  songTempoOf,
  tempoMove,
  type PlacedTempo,
} from '../musicalTime';
import { beatUnitsAt } from '../operations/midiClipOperations';
import { clipMapper, movesOf, noMappedClips, withClips, type PlaceChange } from './clipMapper';
import {
  assertClipsOfTrackKind,
  assertFiniteNumber,
  assertInteger,
  assertRequestedRemovalsGone,
  assertRemovedClipIdList,
  assertUniqueClipIds,
  assertClipIdsNotHeldElsewhere,
  assertNoAddedOverlap,
  assertNoOverlappingClips,
  assertUniqueTrackIds,
  assertValidLoadingClipNumbers,
  assertValidLoadedClipNumbers,
  assertValidPan,
  assertValidTrackNumbers,
  assertValidVolume,
  duplicateTrackId,
  findAddedClipOverlap,
} from './validate';
import type {
  AddClipOptions,
  AddTrackOptions,
  Arrangement,
  ArrangementChangeInfo,
  ArrangementEdit,
  ArrangementRemovedClip,
  ArrangementUpdateTrackOptions,
  ClipBounds,
  MixerChangeOptions,
  RemoveClipOptions,
  SetMusicalTimeOptions,
  RemoveTrackOptions,
} from './types';

const DEFAULT_UNDO_LIMIT = 100;
/** No track is let off its pan law: steps compared as they are. */
const NO_LAW_FREE: ReadonlySet<string> = new Set();

/**
 * Whether a saved state's track can take an added clip (#994, D5): the clips
 * match its kind and it adds no overlap to those of `before`, the track
 * without it (the checks of `addClip`).
 */
function clipFits(track: ArrangementTrack, before: ArrangementTrack): boolean {
  try {
    assertClipsOfTrackKind(track);
  } catch {
    return false;
  }
  return findAddedClipOverlap(track.clips, before.clips) === null;
}

/** Tempos that are set and not announced yet. `to`: where they put the clips, for what an engine holds in seconds. */
interface TimeSet {
  readonly to: PlacedTempo | null;
  /** An undo step holds it, or the open transaction's will. */
  readonly isStep: boolean;
}

/** What changed, for a subscriber that has to act on it (the engine's adapter sync). */
export type ArrangementChange =
  /** `previous`: the tracks that were replaced. */
  | { type: 'set'; previous: readonly ArrangementTrack[] }
  | { type: 'add'; trackId: TrackId }
  | { type: 'remove'; trackId: TrackId }
  /**
   * `previous`: the track object that was replaced (for a listener that sends
   * only what differs). `newTrackId`: the id the track has now, when it was
   * given another one.
   */
  | { type: 'update'; trackId: TrackId; previous: ArrangementTrack; newTrackId?: TrackId }
  | { type: 'reorder' }
  /**
   * An undo, a redo or an abort that changed the tracks (and maybe the mix):
   * `previous` and `previousMixer` are the tracks and the mix from before.
   */
  | { type: 'restore'; previous: readonly ArrangementTrack[]; previousMixer: Mixer }
  /** An undo, a redo or an abort that changed the mix only. */
  | { type: 'restoreMix'; previousMixer: Mixer }
  /** Audio arrived: loading clips of the current tracks became loaded clips. */
  | { type: 'load'; previous: readonly ArrangementTrack[] }
  | { type: 'mixer'; trackId: TrackId; values: Partial<TrackMixerValues> }
  /**
   * A take was added, removed or changed its phase. `muteChanged`: its track
   * began or ceased to be recorded onto (`recordingTrackIds` is another Set).
   */
  | { type: 'recording'; trackId: TrackId; muteChanged: boolean }
  /** With `previous`, an undo, a redo or an abort that set the tempos back along with the rest. */
  | { type: 'recompute'; previous?: readonly ArrangementTrack[]; previousMixer?: Mixer }
  | { type: 'history' };

export type { ArrangementTimeBase };

export interface ArrangementOptions {
  /** Maximum number of undo steps (default 100). */
  undoLimit?: number;
  /** Left out: no engine is attached yet (see `attachEngine`). */
  timeBase?: ArrangementTimeBase;
  /** The first tracks. Not an undo step. */
  tracks?: readonly NewTrack[];
  /** The first tempos and time signatures. Default: none set. */
  musicalTime?: MusicalTime;
  /** How a clip's source becomes an AudioBuffer. Default: fetch (or read) and decode. */
  loadSource?: LoadSource;
  loadMidiSource?: LoadMidiSource;
  /** The total time one load may take, in milliseconds. Default: no limit. */
  sourceTimeout?: number;
  /** How long a load may go without receiving data, in milliseconds. Default: 30 seconds. */
  sourceStallTimeout?: number;
}

/** The versions the arrangement had right after a change. */
export interface ArrangementVersions {
  tracksVersion: number;
  mixerVersion: number;
  /**
   * Set when, inside this change, clips of OTHER tracks became loaded clips
   * (a clip that came in carried the audio of a source they were waiting
   * for): the tracks from before that switch, so that a listener can tell
   * which tracks gained a clip besides the one the change names.
   */
  switched?: readonly ArrangementTrack[];
}

type ChangeListener = (
  change: ArrangementChange,
  at: ArrangementVersions,
  removedTrackIds: readonly TrackId[]
) => void;

/**
 * The source length, in seconds, the arrangement stores on a clip it takes:
 * from its one owner, as the clip factory reads it (core's
 * `clipSourceDuration`: the buffer's duration, else the declared
 * `sourceDuration`, else the waveform data's; #1096), else, for a clip with
 * none of them or peaks of no usable length (#985), up to the clip's end in
 * the source, counted from the parts as the edits count it
 * (`clipSourceEndUnits`, #1064).
 */
function sourceLengthOf(clip: TrackClip): number {
  const length = clipSourceDuration(clip);
  return length !== undefined && Number.isFinite(length)
    ? length
    : clipTimeSeconds(clipSourceEndUnits(clip));
}

/**
 * Where `addTrack` puts a track among `length` tracks: `index` cut to a whole
 * number and held between 0 and `length`; the end when it is left out. Throws
 * before anything changes for an index that is not a finite number (#848).
 */
function insertIndex(index: number | undefined, length: number): number {
  if (index === undefined) return length;
  if (typeof index !== 'number' || !Number.isFinite(index)) {
    throw new TypeError(
      `[waveform-playlist] addTrack: index must be a finite number, got ${shownValue(index)}`
    );
  }
  return Math.max(0, Math.min(Math.trunc(index), length));
}

/**
 * A clip's start worked out from its beat, stored as every edit stores it: the
 * start on the grid, with the clip's length on the grid, so the clip keeps its
 * length and its end in the source (#1093). The start as the beat's double,
 * with `duration` kept, can change the length on the grid by a unit, and a
 * clip that ends on the source-end margin would then run past it.
 */
function startFromBeat(
  clip: TrackClip,
  startBeat: number,
  { beatToSeconds }: SongTempo
): { start: number; duration: number } {
  return {
    start: clipTimeSeconds(clipTimeUnits(beatToSeconds(startBeat))),
    duration: clipTimeSeconds(clipDurationUnits(clip)),
  };
}

/** The times of a clip with its start on `beat`. The length of a loading clip counts as 0 while it is not known; one that is known fits its source (`loadingClipSpan`). */
function timesOnBeat(
  clip: TrackClip | LoadingClip,
  beat: number,
  tempo: SongTempo
): { start: number; duration: number; offset: number } {
  if (!isLoadingClip(clip)) {
    return { ...startFromBeat(clip, beat, tempo), offset: clip.offset };
  }
  const start = clipTimeSeconds(clipTimeUnits(tempo.beatToSeconds(beat)));
  const span = loadingClipSpan(clip);
  if (!span || span.end === null) return { start, duration: 0, offset: 0 };
  return { start, duration: span.end - span.start, offset: 0 };
}

/** The loaded clips on each unit of the beat grid: a song's worth of new clips is not compared with every held one. */
function clipsByBeat(
  clips: readonly (TrackClip | LoadingClip)[]
): ReadonlyMap<number, readonly TrackClip[]> {
  const byBeat = new Map<number, TrackClip[]>();
  for (const clip of clips) {
    if (isLoadingClip(clip) || clip.startBeat == null) continue;
    const units = beatUnits(clip.startBeat);
    const there = byBeat.get(units);
    if (there) there.push(clip);
    else byBeat.set(units, [clip]);
  }
  return byBeat;
}

/** Whether a new clip has the content of a held one on its beat: a copy that kept the beat. */
const isCopyOf = (clip: TrackClip, held: TrackClip): boolean =>
  held.audioBuffer === clip.audioBuffer &&
  held.waveformData === clip.waveformData &&
  held.offset === clip.offset &&
  held.duration === clip.duration;

// The `try` at the site is for a page with no `process` (./devFreeze.ts).
declare const process: { env: { NODE_ENV?: string } };

const topOf = (steps: readonly SavedState[]): SavedState | undefined => steps[steps.length - 1];

/** The tempos the song has once the step is made. */
const goalOf = ({ from, to }: TimeChange, caller: 'undo' | 'redo') =>
  caller === 'undo' ? from : to;

const TEMPO_EDIT = { kind: 'tempoChange', count: 1 } as const;

export class ArrangementImpl implements Arrangement {
  private _tracks: readonly ArrangementTrack[] = [];
  private _tracksVersion = 0;
  private _mixerVersion = 0;
  private _mixer: Mixer = EMPTY_MIXER;
  /** The takes, and the tracks they record onto: outside the history and every saved state (#843). */
  private readonly _takes = new Takes(
    (trackId, muteChanged) => {
      // Only a current track's projection changes (the cache follows mixerVersion).
      if (muteChanged && this._mixer.has(trackId)) this._mixerVersion++;
      this._emit({ type: 'recording', trackId, muteChanged });
    },
    () => this._latencyNow()
  );
  /** Where the clips were placed, for what a clip does not say itself. */
  private readonly _places = new ClipPlaces();
  private readonly _midi = new MidiClips();
  /** What the audio of the engine that left went by. */
  private _lastAudioTimebase: Timebase = 'seconds';
  /** The clips and fields `_warnOfIgnoredTimes` has named. */
  private readonly _warnedOfTime = new Set<string>();
  /** How many times a tempo moved clips: whether an edit was made at the tempo of now. */
  private _tempoMoves = 0;
  /** How many changes were announced: whether there was one since. */
  private _announced = 0;
  private _history: History = EMPTY_HISTORY;
  private _transaction: TransactionBase | null = null;
  /**
   * The gesture of the top undo step, while a change of that gesture may
   * still join it: its id, and the history from before its step was pushed
   * (put back when the gesture returns to where it began, with the redo
   * states and any step the undo limit evicted). Set when a gesture change
   * pushes the step, cleared by anything else that touches the history
   * (#843). `before` is kept in step with the history: the time base, the
   * switch to loaded clips and `undoable: false` reach it too.
   */
  private _gesture: { readonly id: string; readonly before: History } | null = null;
  private _sourceHoldsChanged = false;
  /** Whether the last pass removed a clip with nothing of its audio left (#859). */
  private _purgedInPass = false;
  private _timeBase: ArrangementTimeBase | null;
  private _isTelling = false;
  private _time: MusicalTime = NOTHING_SET;
  /** The tempo the clips were last put on their beats at. */
  private _placedAt: PlacedTempo = placedTempo(NOTHING_SET);
  private _subscribers: Set<(change: ArrangementChangeInfo) => void> = new Set();
  private _listeners: Set<ChangeListener> = new Set();
  private _pending: Array<{
    change: ArrangementChange;
    at: ArrangementVersions;
    removed: readonly ArrangementRemovedClip[];
    removedTrackIds: readonly TrackId[];
    edit: ArrangementEdit | undefined;
  }> = [];
  /** The clips passes removed from the current tracks since the last announcement (#859). */
  private _removedNow: ArrangementRemovedClip[] = [];
  private _delivering = false;
  private readonly _sources: ArrangementSources;
  readonly undoLimit: number;

  constructor(passed: ArrangementOptions = {}) {
    // null options are options not given (#1074), as in every loader.
    const options = passed ?? {};
    // null is "not given", as for every optional number.
    const timeout = options.sourceTimeout ?? Infinity;
    const stallTimeout = options.sourceStallTimeout ?? DEFAULT_STALL_TIMEOUT;
    assertTimeLimit(timeout, 'sourceTimeout');
    assertTimeLimit(stallTimeout, 'sourceStallTimeout');
    this.undoLimit = options.undoLimit ?? DEFAULT_UNDO_LIMIT;
    this._timeBase = options.timeBase ?? null;
    this._sources = new ArrangementSources(
      { audio: options.loadSource ?? defaultLoadSource, midi: options.loadMidiSource ?? null },
      () => this._onSourceSettled(),
      { timeout, stallTimeout },
      this._midi
    );
    if (this._timeBase) this._sources.setEngineAttached(true);
    if (options.musicalTime != null) this.setMusicalTime(options.musicalTime);
    if (options.tracks) this.setTracks(options.tracks);
  }

  // ---------------------------------------------------------------------------
  // Read
  // ---------------------------------------------------------------------------

  /** The tracks. The same array until something changes; never written to. */
  getTracks(): readonly ArrangementTrack[] {
    return this._tracks;
  }

  /**
   * The current mixer values by track id. The same Map until a value
   * changes, a track with a new id enters or entries are dropped; never
   * written to. A track's own mixer fields in `getTracks()`
   * are the values it entered with, not these.
   */
  getMixer(): Mixer {
    return this._mixer;
  }

  /**
   * Where each source the clips name is: pending, loaded or failed. The same
   * object until a status changes.
   */
  get sources(): ValueSource<ArrangementSourcesValue> {
    return this._sources.value;
  }

  /** See `Arrangement.canPlay`. */
  get canPlay(): boolean {
    return this._sources.value.getSnapshot().canPlay;
  }

  /** See `Arrangement.holdFirstReady`. */
  holdFirstReady(): () => void {
    return this._sources.holdFirstReady();
  }

  /** Start a source whose LOAD failed again. See `Arrangement.retry`. */
  retry(src: ClipSource): void {
    this._sources.retry(src);
  }

  /** The attach point of `attachDecodeContext()` (./attach.ts): a context to decode with. */
  [ARRANGEMENT_ATTACH_DECODE](getContext: GetDecodeContext): () => void {
    return this._sources.attachDecodeContext(getContext);
  }

  /** The attach point an engine uses (./attach.ts): `attachEngine`. */
  [ARRANGEMENT_ATTACH_TIME_BASE](timeBase: ArrangementTimeBase): () => void {
    return this.attachEngine(timeBase);
  }

  /** The editors that play the arrangement; the engine's own playback is in the time base. */
  private _playbacks: readonly ArrangementPlayback[] = [];

  /** The editors that announce what fails (./attach.ts): `announceFailure`. */
  private _failureListeners: ReadonlySet<(failure: ArrangementFailure) => void> = new Set();

  readonly [ARRANGEMENT_FAILURES]: ArrangementFailurePoint = {
    report: (failure) => this._failureListeners.forEach((listener) => listener(failure)),
    attach: (listener) => {
      this._failureListeners = new Set([...this._failureListeners, listener]);
      return () => {
        this._failureListeners = new Set(
          [...this._failureListeners].filter((held) => held !== listener)
        );
      };
    },
  };

  /** The attach point an editor uses (./attach.ts): `attachPlayback`, `takePosition`. */
  readonly [ARRANGEMENT_PLAYBACK]: ArrangementPlaybackPoint = {
    attach: (playback) => {
      this._playbacks = [...this._playbacks, playback];
      return () => {
        this._playbacks = this._playbacks.filter((held) => held !== playback);
        this._playStateChanged();
      };
    },
    changed: () => this._playStateChanged(),
    isPlaying: () => this._players().some((playback) => playback.isPlaying()),
    position: () => {
      const position = this._players()[0]?.position() ?? 0;
      this._takes.place(position);
      return position;
    },
    sampleRate: () => this._players()[0]?.sampleRate?.() ?? null,
    samplesPerPixel: () => this._players()[0]?.samplesPerPixel?.() ?? null,
    skip: (of) => {
      const ofTake = this._takes.skipOf(of);
      if (ofTake !== null || typeof of !== 'string') return ofTake ?? 0;
      const now = this._latencyNow();
      return now ? playbackLatencySeconds(now) : 0;
    },
  };

  /** A step that sets another tempo can be made at rest only. */
  private _playStateChanged(): void {
    const { undo, redo } = this._history;
    if (topOf(undo)?.time || topOf(redo)?.time) this._emit({ type: 'history' });
  }

  private _latencyNow(): PlaybackLatency | null {
    return this._timeBase?.playback?.latency?.() ?? null;
  }

  /** An editor before its engine: its cursor also stands while it has no engine. */
  private _players(): readonly ArrangementPlayback[] {
    const own = this._timeBase?.playback;
    return own ? [...this._playbacks, own] : this._playbacks;
  }

  /** Counts structural changes. */
  get tracksVersion(): number {
    return this._tracksVersion;
  }

  /** Counts mixer changes. */
  get mixerVersion(): number {
    return this._mixerVersion;
  }

  /** Be told after every change. See `Arrangement.subscribe`. */
  subscribe(listener: (change: ArrangementChangeInfo) => void): () => void {
    // Each call gets its own entry, so one function subscribed twice is told twice.
    const entry = (change: ArrangementChangeInfo) => listener(change);
    this._subscribers.add(entry);
    return () => {
      this._subscribers.delete(entry);
    };
  }

  /**
   * Internal, for the engine: be told WHAT changed, before the subscribers
   * are. A listener here that throws fails the change's caller (an adapter
   * that fails must fail the call that caused it). A `'load'` has no caller
   * (audio arrived by itself): the engine catches its adapter's error for
   * that change. It tells its own listeners of every adapter error
   * (`adaptererror`).
   */
  onChange(listener: ChangeListener): () => void {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  /**
   * Internal, for the engine: what plays the arrangement, for as long as the
   * engine lives. It is told the tempos, and may throw: then it is not attached.
   * Nothing the arrangement holds changes. Returns the function that detaches.
   *
   * `detach(true)` is for an engine that could not be built: the one before it
   * is there again.
   */
  attachEngine(timeBase: ArrangementTimeBase): (isUndone?: boolean) => void {
    const previous = this._timeBase;
    if (previous) {
      console.warn(
        '[waveform-playlist] An arrangement plays through one engine at a time: a second ' +
          'engine was built on an arrangement whose first engine has not been disposed. ' +
          'Dispose the first engine before building another.'
      );
    }
    this._tell(timeBase, this._time);
    this._timeBase = timeBase;
    this._sources.setEngineAttached(true);
    return (isUndone = false) => {
      if (this._timeBase !== timeBase) return;
      if (!isUndone) this._lastAudioTimebase = this._audioTimebase;
      this._timeBase = isUndone ? previous : null;
      this._sources.setEngineAttached(this._timeBase !== null);
    };
  }

  // ---------------------------------------------------------------------------
  // Undo/Redo
  // ---------------------------------------------------------------------------

  get canUndo(): boolean {
    return this._canStep(topOf(this._history.undo), 'undo');
  }

  get inTransaction(): boolean {
    return this._transaction !== null;
  }

  get canRedo(): boolean {
    return this._canStep(topOf(this._history.redo), 'redo');
  }

  /** Another tempo needs the song at rest: until then its step is not to be made. */
  private _canStep(step: SavedState | undefined, caller: 'undo' | 'redo'): boolean {
    return step !== undefined && this._stepRefusal(step, caller) === null;
  }

  /** Why the tempos an undo or a redo of `step` brings back cannot be set now. */
  private _stepRefusal(step: SavedState, caller: 'undo' | 'redo'): Error | null {
    if (!step.time) return null;
    const time = goalOf(step.time, caller);
    return this._timeRefusal(time, caller) ?? this._overLimitAt(time, caller, step.tracks);
  }

  undo(): void {
    this._abortOpenTransaction('undo');
    const time = this._stepTime(topOf(this._history.undo), 'undo');
    if (time === 'refused') return;
    this._dropGesture();
    const undone = this._currentState();
    const step = undoStep(this._history, undone);
    // A gesture always has its undo step, so there is a step whenever one was dropped.
    if (!step) return;
    this._history = step.history;
    const edit = this._editFrom(step.state, 'undone', undone, step.state);
    // A step that equals the current state still moved the history.
    if (!this._restoreState(step.state, edit, time)) this._emit({ type: 'history' }, edit);
  }

  redo(): void {
    this._abortOpenTransaction('redo');
    const time = this._stepTime(topOf(this._history.redo), 'redo');
    if (time === 'refused') return;
    this._dropGesture();
    const before = this._currentState();
    const step = redoStep(this._history, before);
    if (!step) {
      // A gesture's first change cleared the redo steps; the ones it kept are let go now.
      if (this._sourceHoldsChanged) this._resyncSourcesQuietly();
      return;
    }
    this._history = step.history;
    const edit = this._editFrom(before, 'redone', step.state, step.state);
    if (!this._restoreState(step.state, edit, time)) this._emit({ type: 'history' }, edit);
  }

  clearHistory(): void {
    const hadHistory = this._history.undo.length + this._history.redo.length > 0;
    this._history = EMPTY_HISTORY;
    this._gesture = null;
    if (hadHistory) this._emit({ type: 'history' });
  }

  beginTransaction(): void {
    if (this._transaction) {
      console.warn(
        '[waveform-playlist/engine] beginTransaction: already in a transaction, ' +
          'previous snapshot will be overwritten'
      );
    }
    const replaced = this._transaction !== null;
    this._transaction = beginBase(this._currentState());
    this._dropGesture();
    // A replaced base or ended gesture can be the last state naming a source.
    if (replaced || this._sourceHoldsChanged) this._resyncSourcesQuietly();
  }

  commitTransaction(): void {
    const transaction = this._transaction;
    if (!transaction) {
      console.warn('[waveform-playlist/engine] commitTransaction: no active transaction to commit');
      return;
    }
    this._transaction = null;
    this._gesture = null;
    // Only push undo entry if mutations actually occurred during the transaction.
    // Without this, no-op drags (e.g., against a boundary) create phantom undo entries.
    // ... and only if the tracks and the mix are not back where the transaction began.
    const { state, moved, lawFree = NO_LAW_FREE } = transaction;
    const isStateChanged = !sameStateByContent(state, this._currentState(), lawFree);
    const { time: set } = transaction;
    const time = set && playsSame(set.to, this._time) && !isSame(set.from, set.to) ? set : null;
    const isHeard = time !== null && !playsSame(time.from, this._time);
    if (!transaction.changed || !(isStateChanged || isHeard)) return;
    // Two steps (maintainer, 2026-12-28): the tempo, which can be taken back only at rest,
    // and what was done to the tracks, which can be taken back while they play.
    if (isHeard) this._pushStep({ ...state, time });
    if (isStateChanged) {
      this._pushStep({
        ...state,
        ...(moved === undefined ? {} : { moved }),
        // A list that plays as none does is no step of its own, and still goes.
        ...(time === null || isHeard ? {} : { time }),
      });
    }
    this._emit(
      { type: 'history' },
      this._editFrom(state, 'made', this._currentState(), { moved, time })
    );
  }

  abortTransaction(): void {
    const transaction = this._transaction;
    if (!transaction) {
      console.warn('[waveform-playlist/engine] abortTransaction: no active transaction to abort');
      return;
    }
    this._abortOpenTransaction('abortTransaction');
  }

  // ---------------------------------------------------------------------------
  // Track Management
  // ---------------------------------------------------------------------------

  // A track holds audio clips or MIDI clips, never both (#756); track ids are
  // unique, and so are clip ids, across all tracks (#1034); its clips do not
  // overlap (#859); its mixer numbers and its loaded clips' numbers are ones
  // that can be played (#985). The three methods that take a track, and addClip, check
  // it before they change anything, so a throw leaves the tracks, the undo
  // history, the mixer and every subscriber untouched.
  setTracks(given: readonly NewTrack[]): void {
    given.forEach(assertClipsOfTrackKind);
    assertUniqueTrackIds(given);
    given.forEach(assertUniqueClipIds);
    const { tracks, ignored } = this._placeTracks(given);
    tracks.forEach((track, i) => assertClipIdsNotHeldElsewhere(track, tracks.slice(0, i)));
    tracks.forEach(assertNoOverlappingClips);
    const kept = new Set(tracks.map((track) => track.id));
    for (const { id } of this._tracks) if (!kept.has(id)) this._assertNoTakeOn(id);
    // Everything before is replaced, an open transaction included.
    this._transaction = null;
    this._history = EMPTY_HISTORY;
    this._gesture = null;
    // An id that is in the tracks being replaced keeps its mix (the current
    // Map holds the current tracks only); a new id is seeded, and the entry of
    // an id that is not in the new tracks is dropped.
    const ingested = tracks.map((track) => this._ingest(track));
    this._warnOfIgnoredTimes(ignored);
    for (const track of ingested) {
      const before = this._tracks.find((t) => t.id === track.id);
      if (before) this._places.copyTrack(before, track);
    }
    const previous = this._tracks;
    this._tracks = ingested;
    this._mixer = mixerOf(this._mixer, this._tracks);
    this._tracksVersion++;
    this._emit({ type: 'set', previous });
  }

  /**
   * Add a track. Not an undo step unless `{ undoable: true }` (#994): content
   * the page or the app puts in is written into every saved state too, so no
   * undo, redo or abort takes it out.
   */
  addTrack(given: NewTrack, options?: AddTrackOptions): void {
    const index = insertIndex(options?.index, this._tracks.length);
    assertClipsOfTrackKind(given);
    assertUniqueClipIds(given);
    const {
      tracks: [track],
      ignored,
    } = this._placeTracks([given]);
    assertNoOverlappingClips(track);
    if (this._tracks.some((t) => t.id === track.id)) throw duplicateTrackId(track.id);
    assertClipIdsNotHeldElsewhere(track, this._tracks);
    this._warnOfIgnoredTimes(ignored);
    const undoable = options?.undoable === true;
    let from: SavedState | null = null;
    if (undoable) from = this._pushUndoSnapshot();
    // D4: an older track of this id goes from every saved state first.
    else if (this._heldStates().some((tracks) => tracks.some((t) => t.id === track.id))) {
      this._purgeSavedTrack(track.id);
    }
    if (!undoable) this._purgeSavedClipIds(track.clips);
    const enriched = this._ingest(track);
    const before = this._tracks.slice(0, index).map((t) => t.id);
    const was = this._currentState();
    this._tracks = [...this._tracks.slice(0, index), enriched, ...this._tracks.slice(index)];
    this._mixer = seedMixer(this._mixer, [enriched]);
    if (!undoable) {
      // A saved state that shared the current array or Map gets the new one.
      const current = {
        tracks: [was.tracks, this._tracks] as const,
        mixer: [was.mixer, this._mixer] as const,
      };
      this._writeIntoSavedStates(stateWithTrack(enriched, before, current));
    }
    this._tracksVersion++;
    this._emit({ type: 'add', trackId: track.id }, this._editFrom(from));
  }

  /**
   * Add a clip at the end of a track's clips. Not an undo step unless
   * `{ undoable: true }` (#994): it is written into every saved state that
   * holds the track and where it fits (D5).
   */
  addClip(
    trackId: TrackId,
    given: TrackClip | LoadingClip | NewMidiClip,
    options?: AddClipOptions
  ): void {
    // Numbers are refused for an id no track has too, as the mixer setters do.
    if (isLoadingClip(given)) assertValidLoadingClipNumbers(trackId, given);
    else assertValidLoadedClipNumbers(trackId, given);
    const current = this._tracks.find((t) => t.id === trackId);
    if (!current) return;
    const asked = { ...current, clips: [...current.clips, given] };
    assertClipsOfTrackKind(asked);
    const {
      tracks: [next],
      ignored,
    } = this._placeTracks([asked]);
    const clip = next.clips[next.clips.length - 1];
    assertUniqueClipIds(next);
    assertNoAddedOverlap(next, current);
    assertClipIdsNotHeldElsewhere(
      next,
      this._tracks.filter((t) => t.id !== trackId)
    );
    this._warnOfIgnoredTimes(ignored);
    if (options?.undoable === true) {
      this.updateTrack(trackId, next);
      return;
    }
    // D4: an older clip of this id, on any track, goes from every saved state first.
    this._purgeSavedClipIds([clip]);
    // The purge may have given the current track an equal, older object.
    const now = this._tracks.find((t) => t.id === trackId) ?? current;
    const enriched = this._ingest({ ...now, clips: [...now.clips, clip] }, new Set(now.clips));
    const added = enriched.clips[enriched.clips.length - 1];
    const was = this._tracks;
    this._tracks = this._tracks.map((t) => (t.id === trackId ? enriched : t));
    // A saved state that held the same track (or array) gets the current one.
    this._writeIntoSavedStates(
      stateWithClip(trackId, added, clipFits, {
        track: [now, enriched],
        tracks: [was, this._tracks],
      })
    );
    this._tracksVersion++;
    this._emit({ type: 'update', trackId, previous: current });
  }

  /**
   * Remove a track: an undo step. With `undoable: false` there is no step,
   * and the track is also taken out of every undo and redo state, so that no
   * undo or redo brings it back (a dropped file that could not be decoded).
   * Throws, changing nothing, while a take is on the track.
   */
  removeTrack(trackId: TrackId, options?: RemoveTrackOptions): void {
    this._assertNoTakeOn(trackId);
    if (options?.undoable === false) {
      this._removeTrackEverywhere(trackId);
      return;
    }
    if (!this._tracks.some((t) => t.id === trackId)) return;
    const from = this._pushUndoSnapshot();
    this._tracks = this._tracks.filter((t) => t.id !== trackId);
    // The saved state from before keeps the entry; the current Map holds
    // the current tracks only. Dropping is not a mixer change.
    this._mixer = withoutEntry(this._mixer, trackId);
    this._tracksVersion++;
    this._emit({ type: 'remove', trackId }, this._editFrom(from));
  }

  /**
   * Remove a clip from a track: an undo step. With `undoable: false` there is
   * no step, and the clip is also taken out of every undo and redo state, so
   * that no undo or redo brings it back (#848: a clip element the page removed
   * while its track was detached).
   */
  removeClip(clipId: ClipId, options?: RemoveClipOptions): void {
    if (options?.undoable === false) {
      this._removeClipEverywhere(clipId);
      return;
    }
    const current = trackOfClip(this._tracks, clipId);
    if (!current) return;
    this.updateTrack(current.id, (t) => ({
      ...t,
      clips: t.clips.filter((c) => c.id !== clipId),
    }));
  }

  /**
   * Move a track to a new position in the track order. Purely organizational —
   * track order is not audible. `toIndex` is an integer: anything else throws
   * a `TypeError` before anything changes, also for an id no track has. An
   * integer outside the order is the first or the last place.
   */
  reorderTrack(trackId: TrackId, toIndex: number): void {
    assertInteger(toIndex, 'reorderTrack: toIndex');
    const fromIndex = this._tracks.findIndex((t) => t.id === trackId);
    if (fromIndex === -1) return;
    const clamped = Math.max(0, Math.min(toIndex, this._tracks.length - 1));
    if (clamped === fromIndex) return;
    const from = this._pushUndoSnapshot(trackId);
    const track = this._tracks[fromIndex];
    const without = this._tracks.filter((t) => t.id !== trackId);
    this._tracks = [...without.slice(0, clamped), track, ...without.slice(clamped)];
    this._tracksVersion++;
    this._emit(
      { type: 'reorder' },
      this._editFrom(from, 'made', this._currentState(), { moved: trackId })
    );
  }

  /**
   * Replace a track, with a track or with a function of the current one. The
   * mixer fields of the new track are not read: the mix is in `getMixer()`.
   * An id no track has changes nothing (a track object is still checked and
   * may throw; a function is not called for it; `options.removedClips` is
   * still checked and may throw).
   *
   * The track is copied on its way in, and so is each clip, except a clip
   * object this track already holds (one taken from `getTracks()`): that
   * one is kept as it is, so states go on sharing it and a listener can see
   * that it did not change.
   *
   * `options.removedClips` names clips the update removed that the change
   * lists in `removedClips` (#1067), with the track's id (its new id, for a
   * track given one).
   */
  updateTrack(
    trackId: TrackId,
    next: NewTrack | ((track: ArrangementTrack) => NewTrack),
    options?: ArrangementUpdateTrackOptions
  ): void {
    // The list is checked first, so that a bad one throws in every form.
    const removedIds = options?.removedClips ?? [];
    assertRemovedClipIdList(removedIds);
    const current = this._tracks.find((t) => t.id === trackId);
    const byFunction = typeof next === 'function';
    // A call that changes nothing (a function given an id no track has, or
    // one that returns the track it was given) still refuses an id a track
    // holds (#1119): the rule does not depend on the form of the call.
    if (byFunction && !current) {
      assertRequestedRemovalsGone(this._tracks, removedIds);
      return;
    }
    const given = byFunction ? next(current as ArrangementTrack) : next;
    if (byFunction && given === current) {
      assertRequestedRemovalsGone(this._tracks, removedIds);
      return;
    }

    assertClipsOfTrackKind(given);
    assertUniqueClipIds(given);
    const {
      tracks: [track],
      ignored,
    } = this._placeTracks([given]);
    // Only an overlap the update adds: a tempo change can have made clips
    // the track holds overlap (#1343).
    if (current) assertNoAddedOverlap(track, current);
    else assertNoOverlappingClips(track);
    assertRequestedRemovalsGone(
      [track, ...this._tracks.filter((t) => t.id !== trackId)],
      removedIds
    );
    if (track.id !== trackId && this._tracks.some((t) => t.id === track.id)) {
      throw duplicateTrackId(track.id);
    }
    assertClipIdsNotHeldElsewhere(
      track,
      this._tracks.filter((t) => t.id !== trackId)
    );
    if (!current) return;
    if (track.id !== trackId) this._assertNoTakeOn(trackId, 'new id');
    this._warnOfIgnoredTimes(ignored);
    const from = this._pushUndoSnapshot();
    // A clip object this track already holds is kept, in either form.
    const enriched = this._ingest(track, new Set(current.clips));
    this._places.copyTrack(current, enriched);
    this._tracks = this._tracks.map((t) => (t.id === trackId ? enriched : t));
    // A track that is given a new id takes its mix with it, and the old id's
    // entry goes (the saved state from before keeps it).
    this._mixer = seedMixer(carryMixerEntry(this._mixer, trackId, enriched.id), [enriched]);
    for (const clipId of removedIds) {
      this._removedNow.push(Object.freeze({ trackId: enriched.id, clipId, cause: 'requested' }));
    }
    this._tracksVersion++;
    const renamed = enriched.id !== trackId && { newTrackId: enriched.id };
    this._emit({ type: 'update', trackId, previous: current, ...renamed }, this._editFrom(from));
  }

  // ---------------------------------------------------------------------------
  // Clips (the edits themselves are pure functions in ./clipEdits)
  // ---------------------------------------------------------------------------

  /** Get a clip's full bounds for trim constraint computation. Returns null if not found. */
  getClipBounds(clipId: ClipId): ClipBounds | null {
    return clipBounds(this._tracks, clipId);
  }

  /** Constrain a trim delta using the collision/bounds logic.
   *  Uses the clip's current state and neighboring clips for constraints. */
  constrainTrimDelta(clipId: ClipId, boundary: 'left' | 'right', delta: number): number {
    return constrainTrim(this._tracks, clipId, boundary, delta, this._clipTime);
  }

  /** Move a clip by `delta` seconds. Returns the constrained delta actually applied (0 if no-op). */
  moveClip(clipId: ClipId, delta: number): number {
    assertFiniteNumber(delta, 'moveClip: delta', 'a finite number');
    const trackId = trackOfClip(this._tracks, clipId)?.id;
    const moved = moveClip(this._tracks, clipId, delta, this._clipTime);
    if (!moved || trackId === undefined) return 0;
    this._replaceTrack(trackId, moved.tracks);
    return moved.delta;
  }

  splitClip(clipId: ClipId, at: number): void {
    assertFiniteNumber(at, 'splitClip: at', 'a finite number');
    const trackId = trackOfClip(this._tracks, clipId)?.id;
    const next = splitClip(this._tracks, clipId, at, this._clipTime);
    if (!next || trackId === undefined) return;
    // The right half has a generated id: refused, changing nothing, should a
    // clip of this track or another already have it (#1034).
    const split = next.find((t) => t.id === trackId);
    if (split) {
      assertUniqueClipIds(split);
      assertClipIdsNotHeldElsewhere(
        split,
        next.filter((t) => t.id !== trackId)
      );
    }
    this._replaceTrack(trackId, next);
  }

  trimClip(clipId: ClipId, boundary: 'left' | 'right', delta: number): void {
    assertFiniteNumber(delta, 'trimClip: delta', 'a finite number');
    const trackId = trackOfClip(this._tracks, clipId)?.id;
    const next = trimClip(this._tracks, clipId, boundary, delta, this._clipTime);
    if (next && trackId !== undefined) this._replaceTrack(trackId, next);
  }

  // ---------------------------------------------------------------------------
  // Mixer values
  // ---------------------------------------------------------------------------
  //
  // Each replaces the Map and one entry, bumps mixerVersion and announces
  // the change. NOT structural changes: no track object is replaced,
  // tracksVersion stays (#501). Each call is an undo step; inside an open
  // transaction it is part of it, like any other change. Calls with one
  // `gesture` id, one after another, are one step; `undoable: false` is no
  // step and is written into every saved state (#843). A value that does
  // not change, or an id that is not in the current tracks, does nothing.

  setTrackVolume(trackId: TrackId, volume: number, options?: MixerChangeOptions): void {
    assertValidVolume(volume, 'setTrackVolume');
    this._setMixerValues(trackId, { volume }, options);
  }

  setTrackMute(trackId: TrackId, muted: boolean, options?: MixerChangeOptions): void {
    this._setMixerValues(trackId, { muted }, options);
  }

  setTrackSolo(trackId: TrackId, soloed: boolean, options?: MixerChangeOptions): void {
    this._setMixerValues(trackId, { soloed }, options);
  }

  setTrackPan(trackId: TrackId, pan: number, options?: MixerChangeOptions): void {
    assertValidPan(pan, 'setTrackPan');
    this._setMixerValues(trackId, { pan }, options);
  }

  /**
   * Set a track's pan law (#684): a mixer value like the four above. It
   * takes a decided law; anything else, `'auto'` included, throws before
   * anything changes (a decided track does not go back to `'auto'`). May be
   * called before the track holds audio: the law is then decided, and the
   * first audio does not change it. A MIDI track has no law to set.
   */
  setTrackPanLaw(trackId: TrackId, panLaw: DecidedPanLaw, options?: MixerChangeOptions): void {
    if (!isDecidedPanLaw(panLaw)) {
      throw new TypeError(
        `setTrackPanLaw: panLaw must be 'mono' or 'stereo', got ${shownValue(panLaw)}`
      );
    }
    const track = this._tracks.find((t) => t.id === trackId);
    if (!track || trackKind(track) === 'midi') return;
    this._setMixerValues(trackId, { panLaw }, options);
  }

  // ---------------------------------------------------------------------------
  // Takes, and the recording mute (the track a take is recording onto)
  // ---------------------------------------------------------------------------
  //
  // The track a take is recording onto plays muted: the engine's projection
  // and the adapter get `muted: stored || recording`, and the stored mute in
  // `getMixer()` is not touched. The set is outside the history: the take's
  // mute is no undo step, and undo, redo, abort, `setTracks` and
  // `clearHistory` leave it alone (#843).

  /** The takes that are running. The same array until one starts or ends. */
  get takes(): readonly RecordingTake[] {
    return this._takes.running;
  }

  /** Hold a take until the returned function is called. Throws while the arrangement plays. */
  addTake(take: RecordingTake): () => void {
    if (this[ARRANGEMENT_PLAYBACK].isPlaying()) throw playingRefusal();
    return this._takes.add(take);
  }

  /**
   * For the engine, as its playback begins: the latency the app has given by
   * then is the takes'. The browser's figure is not read yet.
   */
  beginTakeSkip(): void {
    this._takes.beginSkip();
  }

  /** For the engine, before its playback stops or moves: what the takes skip of it. */
  readTakeSkip(): void {
    this._takes.readSkip();
  }

  /** The ids of the tracks a take is on, from its start until it is removed. The same Set until it changes; never written to. */
  get takeTrackIds(): ReadonlySet<TrackId> {
    return this._takes.heldTrackIds;
  }

  /**
   * The track of a take stays (maintainer, 2026-12-24). For every call that
   * takes a track out, before it changes anything; undo, redo and an abort
   * may take it, and the capture reports the loss.
   */
  private _assertNoTakeOn(trackId: TrackId, loss: TrackLoss = 'removal'): void {
    const refusal = trackLossRefusal(this, trackId, loss);
    if (refusal) throw refusal;
  }

  /** The ids of the tracks a take is recording onto. The same Set until it changes; never written to. */
  get recordingTrackIds(): ReadonlySet<TrackId> {
    return this._takes.trackIds;
  }

  // ---------------------------------------------------------------------------
  // Tempo
  // ---------------------------------------------------------------------------

  /** See `Arrangement.musicalTime`. */
  get musicalTime(): MusicalTime {
    return this._time;
  }

  /** Internal, for the engine: how `musicalTime` converts. */
  get tempo(): SongTempo {
    return songTempoOf(this);
  }

  /**
   * See `Arrangement.setMusicalTime`. `caller` names the call in an error. The
   * engine that plays tells its adapter before anything here changes: one that
   * throws stops the change. `isEngineBuilt` is false for the tempo an engine
   * starts with: it may be built because Play was pressed, and nothing plays yet.
   */
  setMusicalTime(
    asked: MusicalTime,
    options: SetMusicalTimeOptions = {},
    caller = 'setMusicalTime',
    isEngineBuilt = true
  ): void {
    this._assertNotTelling(caller);
    const checked = checkedMusicalTime(asked);
    if (isSame(checked, this._time)) return;
    const time = withListsOf(checked, this._time);
    const refusal = isEngineBuilt ? this._timeRefusal(time, caller) : null;
    if (refusal !== null) throw refusal;
    const by = options.undoable === true ? 'step' : 'app';
    const change = this._setTime(time, caller, by);
    const isOwnStep = change?.isStep === true && !this._transaction;
    const edit = isOwnStep ? Object.freeze({ ...TEMPO_EDIT, step: 'made' as const }) : undefined;
    if (change) this._announceTime(change, { type: 'recompute' }, edit);
  }

  /** Why the tempos cannot become those of `time` now; time signatures always can. */
  private _timeRefusal(time: MusicalTime, caller: string): Error | null {
    return isSameTempo(time, this._time) ? null : tempoRefusal(this, caller);
  }

  /**
   * Sets the tempos and puts the clips of every state where they are at them,
   * and tells nobody but the adapter, which can throw before anything changes.
   * Returns what `_announceTime` needs once the rest of the change is made, or
   * null when nothing is heard or moved. `tracks`: the ones that are there from
   * then on, whose clips have to stay within the limit.
   */
  private _setTime(
    time: MusicalTime,
    caller: string,
    by: 'app' | 'step' | 'history',
    tracks: readonly ArrangementTrack[] = this._tracks
  ): TimeSet | null {
    const isTempoChange = !isSameTempo(time, this._time);
    const overLimit = this._overLimitAt(time, caller, tracks);
    if (overLimit !== null) throw overLimit;
    const isHeard = !playsSame(time, this._time);
    const isStep = by === 'step' && (isHeard || !!this._transaction);
    this._tell(this._timeBase, time, caller);
    if (isStep) this._recordTimeChange({ from: this._time, to: time });
    this._time = time;
    if (isTempoChange) this._recomputeTimes();
    if (by === 'app') this._forgetSetTimes(isHeard);
    return isHeard ? { to: isTempoChange ? placedTempo(time) : null, isStep } : null;
  }

  /** The one announcement of a change that set the tempos: all of it is made. */
  private _announceTime({ to }: TimeSet, change: ArrangementChange, edit?: ArrangementEdit): void {
    try {
      if (to) this._followTempo(to, this._timeBase);
    } finally {
      this._emit(change, edit);
    }
  }

  /** The error of a tempo that would put a clip of `tracks` past the limit of clip times. */
  private _overLimitAt(
    time: MusicalTime,
    caller: string,
    tracks: readonly ArrangementTrack[]
  ): RangeError | null {
    if (isSameTempo(time, this._time)) return null;
    const problem = this.startOverLimitWith(songTempoOf({ musicalTime: time }), tracks);
    return problem === null ? null : new RangeError(`[waveform-playlist] ${caller}: ${problem}`);
  }

  /** The undo step of tempos about to be set, or their part of the open transaction's. */
  private _recordTimeChange(change: TimeChange): void {
    if (!this._transaction) {
      this._pushStep({ ...this._currentState(), time: change });
      return;
    }
    const was = this._transaction.time;
    // Others that were set in between are not the transaction's to take back.
    const from = was && playsSame(was.to, this._time) ? was.from : change.from;
    this._transaction = { ...this._transaction, changed: true, time: { from, to: change.to } };
  }

  /**
   * Others are there now, set as no step: no undo or redo brings back those of the
   * steps. Ones that play the same (`isHeard` is false) leave the steps that are heard,
   * and the ones the last step replaced take back that step alone: the steps before
   * it lead to them.
   */
  private _forgetSetTimes(isHeard: boolean): void {
    const open = this._transaction?.time;
    const times = [
      ...this._history.undo.flatMap(({ time }) => time ?? []),
      ...(open ? [open] : []),
    ];
    const last = times[times.length - 1];
    const stay = new Set(last && playsSame(last.from, this._time) ? times.slice(0, -1) : []);
    const history = withoutTimes(
      this._history,
      (time) => (isHeard && !stay.has(time)) || playsSame(time.from, time.to)
    );
    if (history === this._history) return;
    // The state next to the newest step is the one an open transaction began at.
    this._history = dropRepeats(history, this._transaction?.state ?? this._currentState());
    this._dropGesture();
    this._resyncSourcesQuietly();
  }

  /**
   * An undo or a redo of `step`, before its tracks come back: the tempos from
   * the other side of its edit.
   * `'refused'`, with a warning: they cannot be set now, and the step is not made.
   */
  private _stepTime(
    step: SavedState | undefined,
    caller: 'undo' | 'redo'
  ): TimeSet | null | 'refused' {
    if (!step?.time) return null;
    const refusal = this._stepRefusal(step, caller);
    if (refusal !== null) {
      console.warn(refusal.message);
      return 'refused';
    }
    return this._setTime(goalOf(step.time, caller), caller, 'history', step.tracks);
  }

  /**
   * Internal, for an engine that is being built, before it attaches: why the
   * `bpm` it is given is not set. A play that only waits is no reason: it may be
   * what the engine is built for.
   */
  startTempoRefusal(): string | null {
    if (this._timeBase?.playback?.isPlaying()) return 'the engine before it still plays';
    if (this._takes.heldTrackIds.size > 0) return 'a take is being recorded or saved';
    return null;
  }

  /** The clips are where `to` puts them: what an engine and the editors hold in seconds follows. */
  private _followTempo(to: PlacedTempo, engine: ArrangementTimeBase | null): void {
    const moved = tempoMove(this._placedAt, to);
    this._placedAt = to;
    if (!moved) return;
    try {
      engine?.followTempo?.(moved);
    } finally {
      for (const playback of this._playbacks) playback.followTempo?.(moved);
    }
  }

  /** An engine passes the time on, and may throw: nothing here has changed yet. */
  private _tell(timeBase: ArrangementTimeBase | null, time: MusicalTime, caller?: string): void {
    this._isTelling = true;
    try {
      timeBase?.tellTime?.(time, caller);
    } finally {
      this._isTelling = false;
    }
  }

  /** A change made from inside an adapter's `setMusicalTime` would be lost under the one it is told. */
  private _assertNotTelling(caller: string): void {
    if (!this._isTelling) return;
    throw new Error(
      `[waveform-playlist] ${caller}: the adapter is being told the tempos and time signatures. ` +
        'Set others once its setMusicalTime() has returned'
    );
  }

  /**
   * The first clip that `tempo` would put at or past the limit of clip times:
   * the reason a tempo change is refused, or null when there is none.
   */
  startOverLimitWith(
    tempo: SongTempo,
    tracks: readonly ArrangementTrack[] = this._tracks
  ): string | null {
    for (const track of tracks) {
      if (timebaseOf(track, this._audioTimebase) === 'seconds') continue;
      for (const clip of track.clips) {
        const times = this._timesAt(tempo, clip);
        if (times === null) continue;
        const which = clipTimeOverLimit(times);
        if (which !== null) {
          return `Track "${track.id}", clip "${clip.id}": ${clipTimeLimitMessage(which, times)}`;
        }
      }
    }
    return null;
  }

  /** The times of a clip in beats at another tempo; null for one that has no beat. */
  private _timesAt(
    tempo: SongTempo,
    clip: TrackClip | LoadingClip
  ): { start: number; duration: number; offset: number } | null {
    if (isMidiClip(clip)) return this._midi.at(clip, tempo);
    if (isLoadingMidiClip(clip)) {
      const { start = 0, duration = 0, offset = 0 } = loadingMidiClipAt(clip, tempo);
      return { start, duration, offset };
    }
    const beat = this._places.beatOf(clip);
    return beat === undefined ? null : timesOnBeat(clip, beat, tempo);
  }

  /**
   * After a tempo change: a MIDI clip gets all its times from its beats, an
   * audio clip in beats its `start` from its beat, one in seconds its beat from
   * its `start`, one that is still loading included. An audio clip that moves
   * gets its length on the grid (`startFromBeat`): `duration` can change by less
   * than a grid unit. In every state the arrangement holds: a tempo change
   * is no undo step, so what an undo, a redo or an abort goes back to is at the
   * tempo of now.
   */
  private _recomputeTimes(): void {
    const moves = noMappedClips();
    const change: PlaceChange = (clip, timebase) => {
      if (isMidiClip(clip)) return this._midi.at(clip, this.tempo);
      if (isLoadingMidiClip(clip)) return this._midi.loadingAt(clip, this.tempo);
      const beat = this._places.beatOf(clip);
      if (beat === undefined) return clip;
      return timebase === 'beats' ? this._onBeat(clip, beat) : this._onNearestBeat(clip, beat);
    };
    const derive = clipMapper(change, this._audioTimebase, moves);
    this._tracks = derive(this._tracks);
    this._mapStoredTracks(derive);
    this._tempoChanged(movesOf(moves));
    this._tracksVersion++;
  }

  /** A clip in seconds that had `beat` at the tempo before: where it is, with the beat that is there now. */
  private _onNearestBeat(clip: TrackClip | LoadingClip, beat: number): TrackClip | LoadingClip {
    const nearest = this._beatAt(clip.start ?? 0);
    if (isSameBeat(nearest, beat)) return clip;
    if (!isLoadingClip(clip)) return { ...clip, startBeat: nearest };
    // A copy: a state where its track is in beats has the old one.
    const next = { ...clip };
    this._places.set(next, nearest);
    return next;
  }

  /** What audio tracks without a `timebase` go by: the engine says it, else the editor that waits for one, else the last engine did. */
  private get _audioTimebase(): Timebase {
    const [editor] = this._playbacks.flatMap((playback) => playback.audioTimebase?.() ?? []);
    return this._timeBase?.audioTimebase?.() ?? editor ?? this._lastAudioTimebase;
  }

  /** A clip with the times of its beat; the same clip when it is there. */
  private _onBeat(clip: TrackClip | LoadingClip, beat: number): TrackClip | LoadingClip {
    const times = timesOnBeat(clip, beat, this.tempo);
    // The same grid time is the same start: a start an edit stored is a
    // grid value, which is seldom the double the beat gives.
    if (clipTimeUnits(times.start) === clipTimeUnits(clip.start ?? 0)) return clip;
    // No clip is stored past the limit of clip times. `setMusicalTime` refuses
    // the tempo for a current clip (`startOverLimitWith`); one in the history
    // keeps its start.
    if (clipTimeOverLimit(times) !== null) return clip;
    if (!isLoadingClip(clip)) return { ...clip, start: times.start, duration: times.duration };
    const next = { ...clip, start: times.start };
    this._places.set(next, beat);
    return next;
  }

  /** Change the tracks of every state the arrangement can return to. */
  private _mapStoredTracks(
    change: (tracks: readonly ArrangementTrack[]) => readonly ArrangementTrack[]
  ): void {
    this._history = mapHistoryTracks(this._history, change);
    this._gesture = this._gesture && {
      ...this._gesture,
      before: mapHistoryTracks(this._gesture.before, change),
    };
    this._transaction = this._transaction && {
      ...this._transaction,
      state: withStateTracks(this._transaction.state, change(this._transaction.state.tracks)),
    };
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * The tracks after an edit of one track: an undo step, the new array, the
   * announcement.
   */
  private _replaceTrack(trackId: TrackId, asked: readonly ArrangementTrack[]): void {
    // The edit found the track, so it is there.
    const previous = this._tracks.find((t) => t.id === trackId) as ArrangementTrack;
    const tracks = asked.map((t) => (t.id === trackId ? this._editedTrack(t, previous) : t));
    const from = this._pushUndoSnapshot();
    this._tracks = tracks;
    const edited = tracks.find((t) => t.id === trackId);
    if (edited) this._places.copyTrack(previous, edited);
    this._tracksVersion++;
    this._emit({ type: 'update', trackId, previous }, this._editFrom(from));
  }

  /** A MIDI track after an edit, with all the times of the clips the edit made; any other track as it is. */
  private _editedTrack(track: ArrangementTrack, previous: ArrangementTrack): ArrangementTrack {
    if (trackKind(track) !== 'midi') return track;
    return this._midi.enter(track, new Map(previous.clips.map((c) => [c.id, c])), this.tempo);
  }

  /** How the clip edits convert time. */
  private get _clipTime(): ClipEditTime {
    return {
      beatAt: (seconds) => this._beatAt(seconds),
      minDuration: MIN_CLIP_DURATION_SECONDS,
      tempo: this.tempo,
    };
  }

  /** The beat of a time in seconds, on the beat grid. No clip time is past the limit of beats at 1000 bpm. */
  private _beatAt(seconds: number): number {
    return beatOfUnits(beatUnitsAt(this.tempo, seconds));
  }

  /**
   * Tracks on their way in, each clip where its track's timebase puts it, for
   * the rules that compare clips. `ignored` are the changed times in seconds that are
   * passed over (`_warnOfIgnoredTimes`). Throws for a number that cannot be
   * played, given or worked out here.
   */
  private _placeTracks(given: readonly NewTrack[]): {
    tracks: readonly ArrangementTrack[];
    ignored: readonly IgnoredTime[];
  } {
    given.forEach(assertValidTrackNumbers);
    given.forEach(({ clips }) => clips.forEach((clip) => warnOfOldTicks(clip, 'clip')));
    const held = this._tracks.flatMap((track) => track.clips);
    const byId = new Map(held.map((clip) => [clip.id, clip]));
    const byBeat = clipsByBeat(held);
    const ignored: IgnoredTime[] = [];
    const tracks = given.map((asked) => {
      if (trackKind(asked) === 'midi') {
        const entered = this._midi.enter(asked, byId, this.tempo, (time) => ignored.push(time));
        assertValidTrackNumbers(entered);
        return entered;
      }
      // Its clips are of its kind (`assertClipsOfTrackKind`).
      const track = asked as ArrangementTrack;
      const isInSeconds = timebaseOf(track, this._audioTimebase) === 'seconds';
      const placed = withClips(track, (clip) => {
        if (isLoadingClip(clip) || clip.startBeat == null) return clip;
        const was = byId.get(clip.id);
        if (isInSeconds) return this._placeBySeconds(clip);
        const next = this._placeByBeat(clip, was);
        if (next !== clip) {
          const isStartChanged = was
            ? isOnSameBeat(was, clip)
            : byBeat.get(beatUnits(clip.startBeat))?.some((h) => isCopyOf(clip, h));
          if (isStartChanged) {
            const { start, startBeat } = clip;
            ignored.push({
              clip,
              field: 'start',
              seconds: start,
              beatField: 'startBeat',
              beats: startBeat,
            });
          }
        }
        return next;
      });
      if (placed !== track) assertValidTrackNumbers(placed);
      return placed;
    });
    return { tracks, ignored };
  }

  private _placeBySeconds(clip: TrackClip): TrackClip {
    const startBeat = this._beatAt(clip.start);
    return isSameBeat(startBeat, clip.startBeat) ? clip : { ...clip, startBeat };
  }

  private _placeByBeat(clip: TrackClip, was: TrackClip | LoadingClip | undefined): TrackClip {
    if (was && isOnSameBeat(was, clip)) {
      return isSameStart(was, clip) ? clip : { ...clip, start: was.start ?? 0 };
    }
    // A start that is already at its beat is kept: it can lie between two units.
    if (isSameBeat(this._beatAt(clip.start), clip.startBeat)) return clip;
    return { ...clip, ...startFromBeat(clip, clip.startBeat!, this.tempo) };
  }

  /** In development, once for each clip: a `start` changed alone does nothing on a track in beats, nor does a MIDI clip's `duration`. */
  private _warnOfIgnoredTimes(times: readonly IgnoredTime[]): void {
    try {
      if (process.env.NODE_ENV !== 'production') {
        for (const { clip, field, seconds, beatField, beats } of times) {
          const key = JSON.stringify([clip.id, field]);
          if (this._warnedOfTime.has(key)) continue;
          this._warnedOfTime.add(key);
          const does = field === 'start' ? 'places it' : 'is its length';
          console.warn(
            `[waveform-playlist] Clip "${clip.id}": its track is in beats, so its ${beatField} ${beats} ` +
              `${does} and the ${field} of ${seconds} s is ignored. Set ${beatField}, or leave it out to ` +
              (field === 'start' ? 'place the clip by its start' : 'give the length in seconds') +
              (clipKind(clip) === 'midi' ? '' : ". Or set the track's timebase to 'seconds'") +
              '. A clip object from before a tempo change has an old start'
          );
        }
      }
    } catch {
      // No process: production.
    }
  }

  /**
   * A copy of a track on its way in, with a `startBeat` on every clip. The track
   * and each clip are copied, so the arrangement holds no object its caller can still write to; a clip in
   * `held` is one the arrangement already holds and is kept as it is.
   */
  private _ingest(
    track: ArrangementTrack,
    held?: ReadonlySet<TrackClip | LoadingClip>
  ): ArrangementTrack {
    const ingest = (clip: TrackClip | LoadingClip) =>
      isLoadingClip(clip) ? this._ingestLoading(clip) : this._ingestLoaded(clip);
    return { ...track, clips: track.clips.map((clip) => (held?.has(clip) ? clip : ingest(clip))) };
  }

  /** A copy of a loaded clip with the fields a clip may lack. */
  private _ingestLoaded(clip: TrackClip): TrackClip {
    if (isMidiClip(clip)) return this._midi.own({ ...clip });
    // The source length is always the one its owner gives (the buffer, else
    // the declared length, else the peaks, else the part it plays), so
    // the stored sourceDuration never disagrees with the audio (#1096).
    // The window of an audio clip is seconds: beats for it, from plain JavaScript, are not kept.
    const { durationBeats: _durationBeats, offsetBeats: _offsetBeats, ...audio } = clip;
    return {
      ...audio,
      sourceDuration: sourceLengthOf(clip),
      startBeat: clip.startBeat ?? this._beatAt(clip.start),
      // Required by AudioClip, but a clip built without the clip factory may
      // lack it (undefined or null): it gets 1 (#985).
      gain: clip.gain ?? 1,
      // A fade that is null (plain JavaScript, JSON) is no fade.
      ...(clip.fadeIn === null ? { fadeIn: undefined } : {}),
      ...(clip.fadeOut === null ? { fadeOut: undefined } : {}),
    };
  }

  /** A copy of a loading clip, on its beat (`_places`). */
  private _ingestLoading(given: LoadingClip): LoadingClip {
    const clip = { ...given };
    // A MIDI clip has its beat as a field (`MidiClips.enter`).
    if (isLoadingMidiClip(clip)) return this._midi.own(clip);
    const start = loadingClipSpan(clip)?.start;
    if (start !== undefined) this._places.set(clip, this._beatAt(start));
    return clip;
  }

  private _setMixerValues(
    trackId: TrackId,
    values: Partial<TrackMixerValues>,
    options: MixerChangeOptions = {}
  ): void {
    if (!this._tracks.some((t) => t.id === trackId)) return;
    const next = setMixerValues(this._mixer, trackId, values);
    if (next === this._mixer) return;
    const isStep = options.undoable !== false && !this._transaction;
    const from = isStep ? this._currentState() : null;
    if (options.undoable === false) {
      this._writeMixerThrough(trackId, values, next);
    } else {
      this._recordMixerChange(options.gesture);
      this._mixer = next;
      this._dropReturnedGestureStep();
    }
    this._mixerVersion++;
    this._emit({ type: 'mixer', trackId, values }, this._editFrom(from));
  }

  /**
   * The undo step of a mixer change about to be made: part of an open
   * transaction, the top step when it was pushed by the same gesture and
   * nothing has touched the history since, or else a new step (which becomes
   * that gesture's).
   */
  private _recordMixerChange(gesture: string | undefined): void {
    if (this._transaction) {
      this._markTransactionChanged();
      return;
    }
    if (gesture !== undefined && this._gesture?.id === gesture) return;
    const before = this._history;
    this._pushStep(this._currentState());
    // An undo limit of 0 keeps no step for the gesture to join.
    if (gesture !== undefined && this._history.undo.length > 0)
      this._gesture = { id: gesture, before };
  }

  /**
   * A gesture that came back to the state its step holds leaves no step, and
   * the history is the one it found: the redo states its first change
   * cleared come back (as with a transaction that changes nothing).
   */
  private _dropReturnedGestureStep(): void {
    const gesture = this._gesture;
    if (!gesture) return;
    const { undo } = this._history;
    if (!sameStateByContent(undo[undo.length - 1], this._currentState(), NO_LAW_FREE)) return;
    // A removal on arrival (#859) can leave a saved track equal to the
    // current one in another object: compare by content first.
    const current = this._currentState();
    this._history = dropRepeats(withCurrentTracks(gesture.before, current), current);
    this._dropGesture();
  }

  /**
   * `undoable: false`: the value in the current mix and in every saved state
   * that has an entry for the track, so that no undo, redo or abort brings
   * the old one back. A step that no longer differs from the state next to
   * it goes; when that was the step a gesture joins and no equal step is
   * left on top, the gesture's next change pushes a new one.
   */
  private _writeMixerThrough(
    trackId: TrackId,
    values: Partial<TrackMixerValues>,
    next: Mixer
  ): void {
    this._mixer = next;
    this._writeIntoSavedStates(stateWithMixerValues(trackId, values));
  }

  /**
   * Write with `write` into every saved state (each undo and redo step, an
   * open transaction's base, which is not marked changed, and an open
   * gesture's `before`), then drop the steps that no longer differ from the
   * state next to them. The current state is the caller's to set, before.
   */
  private _writeIntoSavedStates(write: (state: SavedState) => SavedState): void {
    const { undo } = this._history;
    const top = undo.length > 0 ? write(undo[undo.length - 1]) : undefined;
    // A step the write drops holds its neighbour's track objects: no source leaves with it.
    const written = writeThrough(this._history, this._transaction, this._currentState(), write);
    this._history = written.history;
    this._transaction = written.base;
    if (this._gesture) {
      // The top may be another object that equals the gesture's step: a step
      // below it that the write made equal to it (`dropRepeats` keeps the
      // older of two equal steps). It holds where the gesture began, so the
      // gesture goes on joining it.
      const newTop = this._history.undo[this._history.undo.length - 1];
      if (
        newTop !== undefined &&
        top !== undefined &&
        sameStateByContent(newTop, top, NO_LAW_FREE)
      ) {
        this._gesture = { ...this._gesture, before: mapHistoryStates(this._gesture.before, write) };
      } else {
        this._dropGesture();
      }
    }
  }

  /** The tracks and the mix as they are now: what an undo step or a transaction's base saves. */
  private _currentState(): SavedState {
    return { tracks: this._tracks, mixer: this._mixer, tempoMoves: this._tempoMoves };
  }

  /** The tempo changed: each of `clips` is a clip before and after it. */
  private _tempoChanged(
    clips: ReadonlyArray<readonly [TrackClip | LoadingClip, TrackClip | LoadingClip]>
  ): void {
    this._places.tempoChanged(clips);
    if (clips.some(([was, is]) => was.start !== is.start)) this._tempoMoves++;
  }

  /** Every tracks array the arrangement can still return to, and the current one (for the sources). */
  private _heldStates(): ReadonlyArray<readonly ArrangementTrack[]> {
    return [
      this._tracks,
      ...this._history.undo.map((state) => state.tracks),
      ...this._history.redo.map((state) => state.tracks),
      ...(this._gesture ? this._gesture.before.undo.map((state) => state.tracks) : []),
      ...(this._gesture ? this._gesture.before.redo.map((state) => state.tracks) : []),
      ...(this._transaction ? [this._transaction.state.tracks] : []),
    ];
  }

  /** `removeTrack` with `undoable: false`: out of the current tracks and out of every stored state. */
  private _removeTrackEverywhere(trackId: TrackId): void {
    const wasThere = this._tracks.some((t) => t.id === trackId);
    // An abort goes back to the base: the track must not be in it either.
    const base = this._transaction?.state ?? null;
    const purged = purgeTrack(this._history, this._currentState(), trackId, base);
    const historyChanged = purged.history !== this._history;
    // The history an open gesture would put back (a redo step its push cleared).
    const gestureHeld =
      this._gesture !== null &&
      [...this._gesture.before.undo, ...this._gesture.before.redo].some((state) =>
        state.tracks.some((t) => t.id === trackId)
      );
    // An id nothing holds changes nothing, and an open gesture goes on.
    if (!wasThere && !historyChanged && purged.base === base && !gestureHeld) return;
    this._history = purged.history;
    this._gesture = null;
    if (this._transaction && purged.base) {
      this._transaction = { ...this._transaction, state: purged.base };
    }
    this._tracks = purged.current.tracks;
    this._mixer = purged.current.mixer;
    if (wasThere) {
      this._tracksVersion++;
      this._emit({ type: 'remove', trackId });
    } else if (historyChanged) {
      this._emit({ type: 'history' });
    } else {
      // Only an open transaction's base, or an open gesture's saved history, held it.
      this._resyncSourcesQuietly();
    }
  }

  /**
   * D4 of #994: a track of this id out of every saved state, before a track
   * that is not an undo step takes the id. The current tracks do not hold it
   * (the add checked); a step that no longer changes anything goes. Nothing
   * is announced: the add that follows is.
   */
  private _purgeSavedTrack(trackId: TrackId): void {
    const base = this._transaction?.state ?? null;
    const purged = purgeTrack(this._history, this._currentState(), trackId, base);
    this._history = purged.history;
    if (this._transaction && purged.base) {
      this._transaction = { ...this._transaction, state: purged.base };
    }
    this._dropGesture();
  }

  /**
   * D4 (#994, across tracks #1034): a clip id that an add which is not an
   * undo step brings goes from every track in every saved state first, so
   * that no undo or redo brings an older clip of that id back or puts one
   * clip id on two tracks. Nothing is announced: the add that follows is.
   */
  private _purgeSavedClipIds(clips: readonly { id: ClipId }[]): void {
    const held = this._heldStates();
    for (const { id } of clips) {
      if (!held.some((tracks) => tracks.some((t) => t.clips.some((c) => c.id === id)))) continue;
      const base = this._transaction?.state ?? null;
      const purged = purgeClip(this._history, this._currentState(), id, base);
      this._history = purged.history;
      if (this._transaction && purged.base) {
        this._transaction = withLawFree(
          { ...this._transaction, state: purged.base },
          purged.lawFree
        );
      }
      this._tracks = purged.current.tracks;
      this._dropGesture();
    }
  }

  /**
   * `removeClip` with `undoable: false`: out of the current tracks and out of
   * every stored state, on every track that holds its id there (#1233: a clip
   * moved to another track is the same clip). An id no state holds changes
   * nothing.
   */
  private _removeClipEverywhere(clipId: ClipId): void {
    const holdsClip = (t: ArrangementTrack) => t.clips.some((c) => c.id === clipId);
    // The track that holds it now, if any.
    const previous = this._tracks.find(holdsClip);
    const base = this._transaction?.state ?? null;
    const purged = purgeClip(this._history, this._currentState(), clipId, base);
    const historyChanged = purged.history !== this._history;
    const baseChanged = purged.base !== base;
    // The history an open gesture would put back (a redo step its push cleared).
    const gestureHeld =
      this._gesture !== null &&
      [...this._gesture.before.undo, ...this._gesture.before.redo].some((state) =>
        state.tracks.some(holdsClip)
      );
    this._history = purged.history;
    if (this._transaction && purged.base) {
      this._transaction = withLawFree({ ...this._transaction, state: purged.base }, purged.lawFree);
    }
    // Also when the current state did not hold the clip: the purge may have
    // given a current track an equal, older object, which the steps compare by.
    this._tracks = purged.current.tracks;
    if (previous) {
      this._gesture = null;
      this._tracksVersion++;
      this._emit({ type: 'update', trackId: previous.id, previous });
    } else if (historyChanged) {
      this._gesture = null;
      this._emit({ type: 'history' });
    } else if (baseChanged || gestureHeld) {
      // Only an open transaction's base, or an open gesture's saved history, held it.
      if (gestureHeld) this._gesture = null;
      this._resyncSourcesQuietly();
    }
  }

  /**
   * The state before a change: an undo step, which it returns, or the mark that
   * an open transaction changed (null). `moved`: the track a reorder moves.
   */
  private _pushUndoSnapshot(moved?: TrackId): SavedState | null {
    if (this._transaction) {
      this._markTransactionChanged();
      if (moved !== undefined) this._transaction = { ...this._transaction, moved };
      return null;
    }
    const state = this._currentState();
    this._pushStep(moved === undefined ? state : { ...state, moved });
    return state;
  }

  /** What a step from `before` to `after` is told as; nothing without a step or a difference. */
  private _editFrom(
    before: SavedState | null,
    step: ArrangementEdit['step'] = 'made',
    after: SavedState = this._currentState(),
    { moved, time }: { moved?: TrackId; time?: TimeChange | null } = {}
  ): ArrangementEdit | undefined {
    const edit = (before && describeEdit(before, after, moved)) ?? (time ? TEMPO_EDIT : null);
    return edit ? Object.freeze({ ...edit, step }) : undefined;
  }

  /** An open transaction has changed something. */
  private _markTransactionChanged(): void {
    if (this._transaction && !this._transaction.changed) {
      this._transaction = { ...this._transaction, changed: true };
    }
  }

  /**
   * End a gesture, marking the sources to be declared again at the end of the
   * change: the history it kept (`before`) can be the last to name a source.
   * The other places that clear `_gesture` are inside a transaction (which
   * has no gesture) or are followed in the same call by a declare: a change
   * that is not mix-only, or `_resyncSourcesQuietly`.
   */
  private _dropGesture(): void {
    if (!this._gesture) return;
    this._gesture = null;
    this._sourceHoldsChanged = true;
  }

  /** Add an undo step. No gesture joins it (a gesture change that pushes sets its id after). */
  private _pushStep(state: SavedState): void {
    const previous = this._history;
    this._history = pushStep(previous, state, this.undoLimit);
    const evictedUndo =
      previous.undo.length > 0 && this._history.undo.length <= previous.undo.length;
    if (previous.redo.length > 0 || evictedUndo) {
      this._sourceHoldsChanged = true;
    }
    this._dropGesture();
  }

  /**
   * Make a saved state the current one (an undo, a redo, an abort) and
   * announce it: `'restore'` when the tracks array is another one (with the
   * mix from before, which may differ too), `'restoreMix'` when only mixer
   * values differ. `mixerVersion` counts it when a track that is in both
   * states has other values; an entry that comes or goes with its track is
   * not a mixer change. `time`: the tempos were set back with it, and the one
   * announcement is `'recompute'`. Returns false when nothing differed and
   * nothing was announced.
   */
  private _restoreState(
    state: SavedState,
    edit?: ArrangementEdit,
    time: TimeSet | null = null
  ): boolean {
    const previous = this._tracks;
    const previousMixer = this._mixer;
    const tracksChanged = state.tracks !== previous;
    const mixChanged = mixerChanges(previousMixer, state.mixer).length > 0;
    this._tracks = state.tracks;
    this._mixer = state.mixer;
    if (mixChanged) this._mixerVersion++;
    if (tracksChanged) this._tracksVersion++;
    if (time) {
      this._announceTime(time, { type: 'recompute', previous, previousMixer }, edit);
    } else if (tracksChanged) {
      this._emit({ type: 'restore', previous, previousMixer }, edit);
    } else if (mixChanged) {
      this._emit({ type: 'restoreMix', previousMixer }, edit);
    }
    return time !== null || tracksChanged || mixChanged;
  }

  /** Ends an open transaction, restoring the state it began from if it changed anything. */
  private _abortOpenTransaction(caller: string): void {
    if (!this._transaction) return;
    const time = this._abortTime(this._transaction.time, caller);
    // Its tracks are at the tempo of now.
    const transaction = this._transaction;
    if (!transaction) return;
    this._transaction = null;
    this._gesture = null;
    // Only restore if mutations occurred — avoids full adapter rebuild on click
    if (transaction.changed) {
      this._restoreState(transaction.state, undefined, time);
    }
  }

  /** The tempos from before a transaction. Its tracks go back also when these cannot be set now. */
  private _abortTime(change: TimeChange | undefined, caller: string): TimeSet | null {
    if (!change || !playsSame(change.to, this._time)) return null;
    const time = change.from;
    try {
      const refusal = this._timeRefusal(time, caller);
      if (refusal !== null) throw refusal;
      const { tracks } = this._transaction?.state ?? this._currentState();
      return this._setTime(time, caller, 'history', tracks);
    } catch (error) {
      console.warn((error as Error).message);
      return null;
    }
  }

  /** Declare the sources every state names, and switch the clips whose audio is there. */
  private _syncSources(): readonly ArrangementTrack[] | null {
    this._sources.declare(this._heldStates());
    const switched = this._switchLoaded();
    // The pass removed a clip with nothing of its audio left (#859): it may
    // have been the last to name its source.
    if (this._purgedInPass) this._sources.declare(this._heldStates());
    this._sourceHoldsChanged = false;
    return switched;
  }

  /** The stored states changed with nothing to announce: the sources they name may have. */
  private _resyncSourcesQuietly(): void {
    this._syncSources();
    this._sources.finishPass();
  }

  /**
   * Replace every loading clip whose source is loaded with its loaded clip,
   * in the current tracks and in every state the arrangement can return to.
   * The same loading-clip object becomes the same loaded clip everywhere, and
   * states go on sharing the tracks they shared. Not an undo step. Returns
   * the current tracks from before, or null when they did not change.
   */
  private _switchLoaded(): readonly ArrangementTrack[] | null {
    const pass = this._sources.beginPass(this._places, this.tempo);
    const previous = this._tracks;
    this._tracks = pass.current(previous);
    this._mapStoredTracks(pass.stored);
    // A clip with nothing of its audio left is taken out of every state
    // (maintainer, #859), as `removeClip(…, { undoable: false })` takes one:
    // a step that only added it no longer differs, and is dropped.
    const removals = pass.removals();
    this._purgedInPass = removals.size > 0;
    for (const [trackId, clips] of removals) this._purgeClipObjects(trackId, clips);
    this._decidePanLaws();
    return this._tracks === previous ? null : previous;
  }

  /** These clip objects of a track out of every state, with no undo step and nothing announced. */
  private _purgeClipObjects(trackId: TrackId, clips: ReadonlySet<object>): void {
    const base = this._transaction?.state ?? null;
    const top = this._history.undo[this._history.undo.length - 1];
    const purged = purgeClipObjects(this._history, this._currentState(), trackId, clips, base);
    if (purged.history !== this._history && this._gesture) {
      // As in `_writeMixerThrough` (#909): the gesture goes on while the step
      // on top is the one it joined, as the purge left it (`dropRepeats`
      // keeps the older of two equal steps); its `before` is purged too.
      const newTop = purged.history.undo[purged.history.undo.length - 1];
      if (
        !(
          top !== undefined &&
          newTop !== undefined &&
          sameStateByContent(newTop, purged.strip(top), NO_LAW_FREE)
        )
      ) {
        this._gesture = null;
      }
    }
    if (this._gesture) {
      // The history the gesture puts back when it returns to where it began
      // can hold the clip too (a redo step its push cleared): strip it there.
      // This walk makes objects of its own; `_dropReturnedGestureStep` then
      // compares the saved tracks with the current ones by content
      // (`withCurrentTracks`), so a step that does nothing is dropped.
      const { before } = this._gesture;
      const strip = stateWithoutClip(before, this._currentState(), trackId, (c) => clips.has(c));
      this._gesture = { ...this._gesture, before: mapHistoryStates(before, strip) };
    }
    this._history = purged.history;
    if (this._transaction && purged.base) {
      this._transaction = withLawFree({ ...this._transaction, state: purged.base }, purged.lawFree);
    }
    // The current tracks change only when they held a removed clip: an equal
    // earlier object put in their place would announce a change nobody sees.
    const track = this._tracks.find((t) => t.id === trackId);
    const gone = track ? track.clips.filter((c) => clips.has(c)) : [];
    if (gone.length > 0) {
      this._tracks = purged.current.tracks;
      for (const clip of gone) {
        this._removedNow.push(Object.freeze({ trackId, clipId: clip.id, cause: 'noAudioLeft' }));
      }
    }
  }

  /**
   * First audio decides a track's pan law (#684): in the current state and
   * in every state the arrangement can return to, a track whose law is
   * `'auto'` and that holds decoded audio gets the law of that audio, each
   * state from its own tracks. Part of the change that brought the audio:
   * not an undo step. `mixerVersion` counts it when the current mix changed.
   *
   * A saved step that no longer differs from the state next to it is
   * dropped, as `_writeMixerThrough` does (a law set on a track whose only
   * clip was loading, and the clip turns out to have that law): its undo, or
   * its redo, would do nothing. A gesture whose own step went has no step to
   * join, and its next change pushes a new one; a gesture whose step is still
   * the top one goes on.
   */
  private _decidePanLaws(): void {
    const decide = stateWithDecidedPanLaws();
    const current = this._currentState();
    const decided = decide(current);
    if (decided !== current) {
      this._mixer = decided.mixer;
      this._mixerVersion++;
    }
    const changedIn = (before: History, after: History): boolean =>
      after.undo.some((state, i) => state !== before.undo[i]) ||
      after.redo.some((state, i) => state !== before.redo[i]);

    let base = this._transaction?.state ?? null;
    if (this._transaction && base) {
      const decidedBase = decide(base);
      if (decidedBase !== base) {
        base = decidedBase;
        this._transaction = { ...this._transaction, state: decidedBase };
      }
    }
    const mapped = mapHistoryStates(this._history, decide);
    const savedChanged = changedIn(this._history, mapped);
    // A step can stop differing because IT was filled (an undo step from
    // before a law was set) or because the CURRENT state was (a redo step
    // that holds the law the audio turned out to have).
    if (savedChanged || decided !== current) {
      // The gesture's step, as the fill leaves it.
      const top = mapped.undo[mapped.undo.length - 1];
      const kept = dropRepeats(mapped, base ?? decided);
      if (savedChanged || kept !== mapped) this._history = kept;
      if (this._gesture && kept !== mapped) {
        // As in `_writeMixerThrough`: the gesture goes on when the step now
        // on top equals the one it joined (a step below became equal to it,
        // and `dropRepeats` kept the older of the two). When its own step is
        // gone, its next change pushes a new one.
        const newTop = kept.undo[kept.undo.length - 1];
        if (
          !(
            newTop !== undefined &&
            top !== undefined &&
            sameStateByContent(newTop, top, NO_LAW_FREE)
          )
        ) {
          this._gesture = null;
        }
      }
    }
    if (this._gesture) {
      const before = mapHistoryStates(this._gesture.before, decide);
      if (changedIn(this._gesture.before, before)) this._gesture = { ...this._gesture, before };
    }
  }

  /** A load finished or failed by itself (not inside one of this arrangement's methods). */
  private _onSourceSettled(): void {
    const previous = this._switchLoaded();
    if (previous) {
      this._tracksVersion++;
      this._emit({ type: 'load', previous });
    } else {
      // A clip removed from stored states only (#859) may have been the last
      // to name its source: declare again, with nothing to announce.
      this._resyncSourcesQuietly();
    }
  }

  /** `removedTrackIds` of a change that was just made: see `ArrangementChangeInfo`. */
  private _removedTrackIds(change: ArrangementChange): TrackId[] {
    let before: readonly TrackId[] = [];
    if (change.type === 'remove' || change.type === 'update') before = [change.trackId];
    else if (change.type === 'restore' || change.type === 'recompute') {
      before = (change.previous ?? []).map((t) => t.id);
    }
    const now = new Set(this._tracks.map((t) => t.id));
    return before.filter((id) => !now.has(id));
  }

  /**
   * Announce a change. Called after the state has changed. When a listener
   * makes a change of its own, that change waits here until the one being
   * delivered has reached every listener, so all of them see the changes in
   * the order they were made.
   *
   * A listener that throws does not stop the delivery; the first error is
   * thrown to the caller once everyone has been told (the engine's listener
   * throws when its adapter does, and the caller of the engine method has
   * always received that error).
   */
  private _emit(change: ArrangementChange, edit?: ArrangementEdit): void {
    this._announced++;
    // The states may name other sources now, and a clip that came in may name
    // one that is loaded already: it is a loaded clip before anyone is told.
    // A mix-only change brings no clip; the states it let go are declared after delivery.
    const mixOnly =
      change.type === 'mixer' || change.type === 'restoreMix' || change.type === 'recording';
    const switched = mixOnly ? null : this._syncSources();
    // Every change announces itself here, so this is where a new state is
    // frozen (outside production builds) before anyone can read it.
    freezeTracksInDevelopment(this._tracks);
    const at: ArrangementVersions = {
      tracksVersion: this._tracksVersion,
      mixerVersion: this._mixerVersion,
    };
    // An add or an update names one track; the others that gained a clip go with it.
    if (switched && (change.type === 'add' || change.type === 'update')) at.switched = switched;
    // The removals of the passes since the last announcement are this change's.
    const removed = this._removedNow;
    this._removedNow = [];
    const removedTrackIds = Object.freeze(this._removedTrackIds(change));
    this._pending.push({ change, at, removed: Object.freeze(removed), removedTrackIds, edit });
    if (this._delivering) return;

    this._delivering = true;
    let failed = false;
    let firstError: unknown;
    try {
      for (let next = this._pending.shift(); next; next = this._pending.shift()) {
        for (const listener of [...this._listeners]) {
          try {
            listener(next.change, next.at, next.removedTrackIds);
          } catch (error) {
            if (!failed) {
              failed = true;
              firstError = error;
            }
          }
        }
        // The engine has brought its adapter in step; now everyone else,
        // told the kind of change and nothing of the engine's payload (one
        // object for all of them, frozen with its lists and their entries, so
        // that none can change it for the next).
        const info: ArrangementChangeInfo = Object.freeze({
          type: next.change.type,
          ...(next.removed.length > 0 ? { removedClips: next.removed } : {}),
          ...(next.removedTrackIds.length > 0 ? { removedTrackIds: next.removedTrackIds } : {}),
          ...(next.edit ? { edit: next.edit } : {}),
        });
        for (const subscriber of [...this._subscribers]) {
          try {
            subscriber(info);
          } catch (error) {
            console.warn('[waveform-playlist] Error in an arrangement subscriber:', error);
          }
        }
      }
    } finally {
      this._delivering = false;
    }
    // Mix changes can drop redo or gesture history without changing any clip.
    // Deliver the edit before declaring: abort listeners can make edits too.
    if (this._sourceHoldsChanged) {
      this._sourceHoldsChanged = false;
      this._sources.declare(this._heldStates());
    }
    // Last: whoever follows `sources` finds the tracks as they are now, and a
    // change it makes in answer is a call of its own.
    this._sources.finishPass();
    if (failed) throw firstError;
  }
}
